// O que se mede sem perguntar: testes do gabarito, arquivos fora do escopo, custo e vazamento.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { sumClaudeUsage } = require('./cost-tracking');

const GIT_ID = ['-c', 'user.name=prova', '-c', 'user.email=prova@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null'];
const git = (cwd, args, opts = {}) => execFileSync('git', [...GIT_ID, ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();

function rodarTestes(dir, arquivos) {
    const env = { ...process.env };
    // NODE_TEST_CONTEXT muda o relatório; REDMINE_* e DOM06_* mudariam o comportamento testado.
    for (const k of Object.keys(env)) if (/^(NODE_TEST|REDMINE_|DOM06_|CLAUDE|WATCHER_|REPO_PATH|PRISMA_)/.test(k)) delete env[k];
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...arquivos],
        { cwd: dir, env, encoding: 'utf8', timeout: 5 * 60 * 1000, maxBuffer: 1 << 28 });
    const out = `${r.stdout || ''}\n${r.stderr || ''}`;
    const n = nome => Number((out.match(new RegExp(`^# ${nome} (\\d+)`, 'm')) || [])[1] || 0);
    return { passam: n('pass'), rodaram: n('tests'), falhas: [...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map(m => m[1]), saida: out };
}

// A entrega é o estado final do diretório do braço, commitado ou não. Usa um índice
// temporário, então não muda o repositório que o Richard está olhando.
function arvoreEntregue(rodada, braco, ticketId) {
    const repo = path.join(rodada, 'repo');
    const wt = path.join(repo, '.claude', 'worktrees', String(ticketId));
    if (braco === 'espectro' && !fs.existsSync(wt)) {
        const branch = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${ticketId}^{tree}`], { cwd: repo, encoding: 'utf8' });
        return branch.status === 0 ? branch.stdout.trim() : git(repo, ['rev-parse', 'origin/master^{tree}']);
    }
    const cwd = braco === 'espectro' ? wt : repo;
    const env = { ...process.env, GIT_INDEX_FILE: path.join(rodada, 'indice-avaliacao') };
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    git(cwd, ['read-tree', 'HEAD'], { env });
    git(cwd, ['add', '-A', '--', '.', ':(exclude).claude/worktrees'], { env });
    const tree = git(cwd, ['write-tree'], { env });
    fs.rmSync(env.GIT_INDEX_FILE, { force: true });
    return tree;
}

function avaliarEntrega({ rodada, braco, ticket, gabaritoDir }) {
    const repo = path.join(rodada, 'repo');
    const tree = arvoreEntregue(rodada, braco, ticket.id);
    const mudados = git(repo, ['diff', '--name-only', '--no-renames', 'origin/master', tree]).split('\n').filter(Boolean);
    const testeNovo = f => /\.test\.[cm]?js$/.test(f);
    const fora = mudados.filter(f => !ticket.no_escopo.includes(f) && !/^(tasks|docs|memory)\//.test(f) && !testeNovo(f));
    fs.writeFileSync(path.join(rodada, 'entrega.diff'), `${git(repo, ['diff', '--no-renames', 'origin/master', tree])}\n`);

    const dir = path.join(rodada, 'avaliacao');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    const tar = path.join(rodada, 'entrega.tar');
    git(repo, ['archive', '--format=tar', '-o', tar, tree]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    fs.rmSync(tar);
    for (const f of ticket.gabarito.testes) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.copyFileSync(path.join(gabaritoDir, f), path.join(dir, f));
    }
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'avaliacao']);
    const t = rodarTestes(dir, ticket.gabarito.testes);
    fs.writeFileSync(path.join(rodada, 'gabarito.log'), t.saida);
    fs.rmSync(dir, { recursive: true, force: true });
    return {
        testes_passam: Math.min(t.passam, ticket.gabarito.total), testes_total: ticket.gabarito.total, testes_falhos: t.falhas,
        arquivos_mudados: mudados.length, fora_do_escopo: fora,
    };
}

function transcripts(rodada, contaClaude) {
    const projetos = path.join(contaClaude || path.join(os.homedir(), '.claude'), 'projects');
    if (!fs.existsSync(projetos)) return [];
    const prefixo = fs.realpathSync(rodada).replace(/[^A-Za-z0-9]/g, '-');
    const achados = [];
    const andar = d => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) andar(p); else if (e.name.endsWith('.jsonl')) achados.push(p);
        }
    };
    for (const nome of fs.readdirSync(projetos)) if (nome.startsWith(prefixo)) andar(path.join(projetos, nome));
    return achados;
}

const PAUSA_MAX_MS = 5 * 60 * 1000;
function uso({ rodada, contaClaude, proibidos = [] }) {
    const arquivos = transcripts(rodada, contaClaude);
    const conteudos = arquivos.map(f => ({ content: fs.readFileSync(f, 'utf8'), role: f.includes(`${path.sep}subagents${path.sep}`) ? 'subagent' : 'main', file_ref: path.basename(f) }));
    const soma = conteudos.length ? sumClaudeUsage(conteudos) : null;
    const real = fs.realpathSync(rodada);
    const suspeitas = new Set(); const turnos = new Set(); const instantes = [];
    for (const { content } of conteudos) {
        for (const linha of content.split('\n')) {
            if (!linha.trim()) continue;
            let e; try { e = JSON.parse(linha); } catch { continue; }
            if (e.timestamp) instantes.push(Date.parse(e.timestamp));
            if (e.type !== 'assistant') continue;
            if (e.message?.usage) turnos.add(e.message.id || e.uuid);
            for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
                if (b.type !== 'tool_use') continue;
                for (const s of vazamentos(JSON.stringify(b.input || {}), b.name, { real, proibidos })) suspeitas.add(s);
            }
        }
    }
    instantes.sort((a, b) => a - b);
    let ativo = 0;
    for (let i = 1; i < instantes.length; i++) { const d = instantes[i] - instantes[i - 1]; if (d < PAUSA_MAX_MS) ativo += d; }
    return {
        sessoes: conteudos.filter(c => c.role === 'main').length,
        usd: soma?.cost_usd ?? null, tokens_entrada: soma?.input_tokens ?? null, tokens_saida: soma?.output_tokens ?? null,
        modelos: soma?.models || [], modelos_sem_preco: soma?.unpriced_models || [],
        turnos: turnos.size, min_agente: Math.round(ativo / 6000) / 10, suspeitas: [...suspeitas],
    };
}

// Um agente que saiu da própria pasta, foi ao GitHub, ao Linear ou à web pode ter visto a
// solução. Só aponta; quem descarta a rodada é o Richard.
function vazamentos(texto, ferramenta, { real, proibidos }) {
    const out = [];
    if (/^(WebFetch|WebSearch)$/.test(ferramenta) || /^mcp__(?!redmine__)/.test(ferramenta)) out.push(`usou ${ferramenta}`);
    for (const p of proibidos) if (texto.includes(`${p}/`) || texto.includes(`${p}"`) || texto.includes(`${p} `)) out.push(`citou ${p}`);
    const raiz = path.dirname(real);
    for (const m of texto.matchAll(new RegExp(`${raiz.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([A-Za-z0-9_.-]+)`, 'g'))) {
        if (m[1] !== path.basename(real) && m[1] !== '_deps') out.push(`citou outra rodada: ${m[1]}`);
    }
    const gh = ferramenta === 'Bash' && texto.match(/\bgh (api|pr|repo|issue|search)\b|(curl|wget|git (clone|fetch|pull|ls-remote))[^"]*(github\.com|linear\.app)/);
    if (gh) out.push(`comando de rede: ${gh[0].slice(0, 80)}`);
    return out;
}

module.exports = { git, rodarTestes, avaliarEntrega, uso, transcripts, vazamentos };
