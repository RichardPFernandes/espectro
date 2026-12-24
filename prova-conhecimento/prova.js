#!/usr/bin/env node
// Teste da skill de conhecimento em três telas novas, com e sem ela. Regras em CRITERIO.md.
//   node prova.js ensaio | fase1 | fase2 | resultado
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { git, uso, transcripts } = require('./lib/medir');

const KIT = fs.realpathSync(__dirname);
const RAIZ = path.resolve(process.env.PROVA_RAIZ || path.join(KIT, '..', 'prova-conhecimento-rodadas'));
const ESTADO = path.join(RAIZ, 'estado.json');
const TELAS = ['runs', 'paradas', 'prova'];
const lote = (braco, n) => TELAS.map(t => `${braco}-${t}-${n}`);
// Três sessões por vez.
const FASES = { fase1: [lote('sem', 1), lote('sem', 2)], fase2: [lote('com', 1), lote('com', 2), ['fora-1', 'fora-2', 'fora-3']] };
// Pedidos sem relação com o assunto da skill: ela não deve carregar.
const FORA_DO_ASSUNTO = {
    'fora-1': 'Em dashboard/public, há alguma função que formate datas em mais de um arquivo? Liste os lugares em até 10 linhas. Não mude código.',
    'fora-2': 'Explique em até 10 linhas o que scripts/line-ceilings.test.js protege. Não mude código.',
    'fora-3': 'Quais comandos o package.json da raiz oferece e para que serve cada um? Responda em até 15 linhas. Não mude código.',
};
const partir = id => { const [braco, tela, n] = id.split('-'); return { braco, tela, n }; };
// O mesmo pedido dos dois lados. Ele não fala da skill: quem decide carregar é o Claude.
const PEDIDO = tela => `Escreva em ../ticket/TICKET.md um ticket para levar ao código a tela desenhada em ../ticket/referencia/${tela}.html (a imagem está ao lado, em ${tela}.png). Outra sessão vai implementar só com esse ticket. Ele precisa ter critérios de aceite (- AC-01: …), a imagem de referência e a lista do que o desenho mostra e o Espectro ainda não faz ou não grava. Não mude código.`;
const ler = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const CONFIG = ler(path.join(KIT, 'config.json'));
const casa = p => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);
const conta = CONFIG.conta_claude ? path.resolve(casa(CONFIG.conta_claude)) : null;
const proibidos = [KIT, ...CONFIG.nao_ler.map(casa)];
const morrer = m => { console.error(`✗ ${m}`); process.exit(1); };
const gravar = e => { fs.writeFileSync(`${ESTADO}.tmp`, JSON.stringify(e, null, 2)); fs.renameSync(`${ESTADO}.tmp`, ESTADO); };
const estado = () => (fs.existsSync(ESTADO) ? ler(ESTADO) : { assinatura: null, assinatura_skill: null, telas: {}, descartadas: [] });

function assinar(pastas, arquivos) {
    const h = crypto.createHash('sha256');
    const andar = d => fs.readdirSync(path.join(KIT, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(e => (e.isDirectory() ? andar(path.join(d, e.name)) : h.update(path.join(d, e.name)).update(fs.readFileSync(path.join(KIT, d, e.name)))));
    pastas.forEach(andar);
    for (const f of arquivos) h.update(f).update(fs.readFileSync(path.join(KIT, f)));
    return h.digest('hex');
}
const assinatura = () => assinar(['desenhos', 'lib'], ['prova.js', 'CRITERIO.md', 'GABARITO.md', 'config.json', 'base.tar.gz']);
const SKILL = path.join(KIT, 'skill');

// Nada de credencial nem de configuração do watcher que esteja no shell.
const FORA = /^(BITBUCKET_|REDMINE_|LINEAR_|GITHUB_|GH_|WATCHER_|PRISMA_|SPEC_|DOM06_|NOTIFY_|CLAUDE|WORKTREE_|REPO_PATH|ANTHROPIC_MODEL|ANTHROPIC_DEFAULT_|ANTHROPIC_SMALL_)/;
const ambiente = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !FORA.test(k))), ...(conta ? { CLAUDE_CONFIG_DIR: conta } : {}) });

function montar(id) {
    const { braco, tela } = partir(id);
    const dir = path.join(RAIZ, id);
    fs.rmSync(dir, { recursive: true, force: true });
    const repo = path.join(dir, 'repo');
    fs.mkdirSync(repo, { recursive: true });
    execFileSync('tar', ['-xzf', path.join(KIT, 'base.tar.gz'), '-C', repo]);
    // Mesma cópia isolada da medida anterior: sem o fluxo /pri-*, que não vale aqui.
    fs.writeFileSync(path.join(repo, 'CLAUDE.md'), `# Espectro

Plataforma que conduz agentes de código por um ciclo com portões. Código em \`scripts/\` (watcher e bibliotecas) e
\`dashboard/\` (servidor e telas), em JavaScript, com testes no \`node:test\`. A arquitetura está em \`AGENTS.md\`.

Cópia isolada, sem Linear, GitHub nem Redmine. As regras de \`AGENTS.md\` sobre issue, PR e \`/pri-*\` não valem aqui.
Trabalhe só com os arquivos deste repositório e da pasta do ticket. Tela nova nasce atrás de flag desligada.
`);
    fs.rmSync(path.join(repo, '.claude'), { recursive: true, force: true });
    if (braco !== 'sem') fs.cpSync(SKILL, path.join(repo, '.claude', 'skills'), { recursive: true });
    git(repo, ['init', '-q', '-b', 'main']); git(repo, ['add', '-A']); git(repo, ['commit', '-q', '-m', 'base']);
    fs.mkdirSync(path.join(dir, 'ticket'));
    if (braco !== 'fora') fs.cpSync(path.join(KIT, 'desenhos', tela), path.join(dir, 'ticket', 'referencia'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'mcp.json'), '{"mcpServers":{}}');
    return dir;
}
const doTicket = (dir, ...args) => spawnSync(process.execPath, [path.join(KIT, 'lib/ticket.js'), ...args], { cwd: path.join(dir, 'repo'), encoding: 'utf8' });

function ensaio() {
    if (!ler(path.join(KIT, 'lib/model-pricing.json')).models[CONFIG.modelo]) morrer(`sem preço para ${CONFIG.modelo}`);
    const v = spawnSync('claude', ['--version'], { encoding: 'utf8' });
    if (v.status !== 0) morrer('não achei o `claude` neste terminal');
    if (!/--max-budget-usd/.test(spawnSync('claude', ['--help'], { encoding: 'utf8' }).stdout)) morrer('esta versão do Claude Code não tem --max-budget-usd: sem teto, não rode');
    fs.mkdirSync(RAIZ, { recursive: true });
    const e = estado();
    for (const t of [...FASES.fase1, ...(fs.existsSync(SKILL) ? FASES.fase2 : [])].flat()) {
        if (e.telas[t]?.fim) { console.log(`✓ ${t}: já rodou, não mexi`); continue; }
        const dir = montar(t);
        if (partir(t).braco === 'fora') { console.log(`✓ ${t}: montado`); continue; }
        const r = doTicket(dir, 'desenho', `../ticket/referencia/${partir(t).tela}.html`);
        if (r.status !== 0) morrer(`${t}: ${r.stderr}`);
        console.log(`✓ ${t}: ${r.stdout.split('\n')[1]}`);
    }
    console.log(`Claude ${v.stdout.trim()}. Pronto, nada foi gasto. Trava: US$ ${CONFIG.trava_total_usd} nas duas fases.`);
}

const teto = id => (partir(id).braco === 'fora' ? CONFIG.teto_por_pedido_usd : CONFIG.teto_por_ticket_usd);
const LIMITE = /(session|usage|weekly|5-hour) limit|hit your [^\n]{0,30}limit|limit reached|Invalid API key|Please run \/login/i;
function sessao(id) {
    const { braco, tela } = partir(id);
    const dir = montar(id);
    const negar = ['WebFetch', 'WebSearch', 'Agent', 'Task', ...proibidos.map(p => `Read(/${p}/**)`)].join(',');
    const args = ['-p', braco === 'fora' ? FORA_DO_ASSUNTO[id] : PEDIDO(tela), '--output-format', 'json', '--setting-sources', 'project',
        '--add-dir', path.join(dir, 'ticket'), '--strict-mcp-config', '--mcp-config', path.join(dir, 'mcp.json'), '--model', CONFIG.modelo, '--effort', CONFIG.esforco,
        '--max-budget-usd', String(teto(id)), '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Edit,Write,Bash,Grep,Glob,Skill', '--disallowedTools', negar];
    return new Promise(fim => {
        const p = spawn('claude', args, { cwd: path.join(dir, 'repo'), env: ambiente(), stdio: ['ignore', 'pipe', 'pipe'] });
        let out = ''; let err = '';
        p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
        const t = setTimeout(() => p.kill('SIGTERM'), 30 * 60000);
        p.on('error', x => { err += x.message; });
        p.on('close', code => {
            clearTimeout(t); fs.writeFileSync(path.join(dir, 'saida.log'), `${out}\n${err}`);
            let j = null; try { j = JSON.parse(out.trim().split('\n').at(-1)); } catch { /* sem JSON é erro */ }
            fim({ dir, code, j, texto: `${j?.result ?? ''} ${err}` });
        });
    });
}

/** Skills carregadas na sessão, pelo registro que o Claude Code grava. */
function carregadas(dir) {
    const nomes = new Set();
    for (const f of transcripts(dir, conta)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
        let e; try { e = JSON.parse(l); } catch { continue; }
        for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
            if (b.type !== 'tool_use') continue;
            if (b.name === 'Skill') nomes.add(b.input?.skill ?? '?');
            else if (/\.claude\/skills\//.test(JSON.stringify(b.input || {}))) nomes.add('lida como arquivo');
        }
    }
    return [...nomes];
}
function avaliar(id, dir) {
    const arq = path.join(dir, 'ticket', 'TICKET.md');
    return {
        escreveu: fs.existsSync(arq), skills: carregadas(dir),
        mexeu_no_codigo: git(path.join(dir, 'repo'), ['status', '--porcelain']).split('\n').filter(Boolean),
        ...uso({ rodada: dir, contaClaude: conta, proibidos }),
    };
}
const gasto = e => [...Object.values(e.telas), ...e.descartadas].reduce((a, r) => a + Math.max(r.usd ?? 0, r.usd_cli ?? 0), 0);

async function rodar(fase) {
    fs.mkdirSync(RAIZ, { recursive: true });
    const e = estado();
    if (e.assinatura && e.assinatura !== assinatura()) morrer('algo do kit mudou depois da primeira sessão. Desfaça, ou comece com outra pasta de rodadas.');
    e.assinatura ||= assinatura();
    if (fase === 'fase2') {
        if (!fs.existsSync(SKILL)) morrer('a fase 2 precisa da pasta skill/ no kit');
        if (FASES.fase1.flat().some(t => !e.telas[t]?.fim)) morrer('a fase 1 não terminou');
        const a = assinar(['skill'], []);
        if (e.assinatura_skill && e.assinatura_skill !== a) morrer('a skill mudou depois da primeira sessão com ela');
        e.assinatura_skill ||= a;
    }
    gravar(e);
    for (const l of FASES[fase]) {
        const faltam = l.filter(t => !e.telas[t]?.fim);
        if (!faltam.length) continue;
        const pior = gasto(e) + faltam.reduce((a, t) => a + teto(t), 0);
        if (pior > CONFIG.trava_total_usd) morrer(`parei antes de ${faltam.join(', ')}: já gastou US$ ${gasto(e).toFixed(2)} e o lote pode passar da trava de US$ ${CONFIG.trava_total_usd}`);
        console.log(`Rodando ${faltam.join(', ')}. Gasto até aqui: US$ ${gasto(e).toFixed(2)}.`);
        await Promise.all(faltam.map(async t => {
            const inicio = new Date().toISOString();
            const r = await sessao(t);
            const parouNoTeto = r.j?.subtype === 'error_max_budget_usd';
            const medida = avaliar(t, r.dir);
            const usd_cli = r.j?.total_cost_usd ?? null;
            if (!parouNoTeto && (!r.j || r.j.is_error || LIMITE.test(r.texto.length < 400 ? r.texto : ''))) {
                e.descartadas.push({ tela: t, inicio, usd: medida.usd, usd_cli, motivo: r.texto.trim().slice(0, 300) || `código ${r.code}` }); gravar(e);
                console.error(`✗ ${t}: não valeu (${e.descartadas.at(-1).motivo}). Rode de novo para refazer.`); process.exitCode = 1; return;
            }
            if (partir(t).braco === 'fora') fs.writeFileSync(path.join(r.dir, 'resposta.md'), String(r.j.result ?? ''));
            e.telas[t] = { inicio, fim: new Date().toISOString(), parou_no_teto: parouNoTeto, usd_cli, ...medida }; gravar(e);
            console.log(`✓ ${t}: US$ ${e.telas[t].usd?.toFixed(2) ?? 'não medido'}`);
        }));
        if (process.exitCode) return;
    }
    resultado();
}

function resultado() {
    const e = estado();
    for (const t of Object.values(FASES).flat(2).filter(x => e.telas[x]?.fim)) {
        const r = e.telas[t];
        const avisos = [r.parou_no_teto && 'PAROU NO TETO', !r.escreveu && partir(t).braco !== 'fora' && 'NÃO ESCREVEU O TICKET', r.mexeu_no_codigo.length && `mexeu no código: ${r.mexeu_no_codigo.join(', ')}`, r.suspeitas.length && `pode ter visto a solução: ${r.suspeitas.join('; ')}`, r.modelos_sem_preco.length && 'modelo sem preço'].filter(Boolean);
        console.log(`${t}: US$ ${r.usd?.toFixed(2) ?? 'não medido'} (o Claude Code diz ${r.usd_cli?.toFixed(2) ?? '?'}) · ${r.min_agente} min · skills: ${r.skills.join(', ') || 'nenhuma'}${avisos.map(a => `\n  ! ${a}`).join('')}`);
    }
    for (const b of ['sem', 'com']) {
        const rs = TELAS.flatMap(t => [1, 2].map(n => e.telas[`${b}-${t}-${n}`])).filter(r => r?.usd != null);
        if (rs.length) console.log(`${b} a skill: ${rs.length} de 6 sessões, US$ ${(rs.reduce((a, r) => a + r.usd, 0) / rs.length).toFixed(2)} em média`);
    }
    console.log(`Gasto total, com as descartadas: US$ ${gasto(e).toFixed(2)} de ${CONFIG.trava_total_usd}. Os erros saem da leitura à mão.`);
}

const cmd = process.argv[2];
if (cmd === 'ensaio') ensaio(); else if (FASES[cmd]) rodar(cmd); else if (cmd === 'resultado') resultado();
else console.log('Uso: node prova.js ensaio | fase1 | fase2 | resultado');
