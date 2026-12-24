#!/usr/bin/env node
// Medida da /espectro:planejar em três desenhos, contra o mesmo pedido sem a skill. Regras em CRITERIO.md.
//   node prova.js ensaio | rodar | resultado
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const { git, uso } = require('./lib/medir');

const KIT = fs.realpathSync(__dirname);
const RAIZ = path.resolve(process.env.PROVA_RAIZ || path.join(KIT, '..', 'prova-f7-5-rodadas-3'));
const ESTADO = path.join(RAIZ, 'estado.json');
const TELAS = ['run', 'decisao', 'gates'];
const BRACOS = ['skill', 'simples'];
// Pedido simples, da primeira medida (24/12): o custo entra na média, junto com as três sessões novas.
const SIMPLES_ANTES = 1.529498 + 1.220766 + 1.170077;
const RODADAS = BRACOS.flatMap(b => TELAS.map(t => `${b}-${t}`));
const partir = id => { const [braco, tela] = id.split('-'); return { braco, tela }; };
// O pedido sem a skill diz as mesmas três coisas que a skill precisa entregar. É o adversário justo.
const PEDIDO = tela => `Escreva em ../ticket/TICKET.md um ticket para levar ao código a tela desenhada em ../ticket/referencia/${tela}.html (a imagem está ao lado, em ${tela}.png). Outra sessão vai implementar só com esse ticket. Ele precisa ter critérios de aceite (- AC-01: …), a imagem de referência e a lista do que o desenho mostra e o Espectro ainda não faz ou não grava. Não mude código.`;
const ler = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const CONFIG = ler(path.join(KIT, 'config.json'));
const LACUNAS = ler(path.join(KIT, 'lacunas.json'));
const casa = p => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);
const conta = CONFIG.conta_claude ? path.resolve(casa(CONFIG.conta_claude)) : null;
const proibidos = [KIT, ...CONFIG.nao_ler.map(casa)];
const morrer = m => { console.error(`✗ ${m}`); process.exit(1); };
const gravar = e => { fs.writeFileSync(`${ESTADO}.tmp`, JSON.stringify(e, null, 2)); fs.renameSync(`${ESTADO}.tmp`, ESTADO); };
const estado = () => (fs.existsSync(ESTADO) ? ler(ESTADO) : { assinatura: null, telas: {}, descartadas: [] });

function assinatura() {
    const h = crypto.createHash('sha256');
    const andar = d => fs.readdirSync(path.join(KIT, d), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(e => (e.isDirectory() ? andar(path.join(d, e.name)) : h.update(path.join(d, e.name)).update(fs.readFileSync(path.join(KIT, d, e.name)))));
    ['plugin', 'desenhos'].forEach(andar);
    for (const f of ['CRITERIO.md', 'config.json', 'lacunas.json', 'base.tar.gz']) h.update(f).update(fs.readFileSync(path.join(KIT, f)));
    return h.digest('hex');
}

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
    git(repo, ['init', '-q', '-b', 'main']); git(repo, ['add', '-A']); git(repo, ['commit', '-q', '-m', 'base']);
    fs.cpSync(path.join(KIT, 'desenhos', tela), path.join(dir, 'ticket', 'referencia'), { recursive: true });
    if (braco === 'skill') fs.cpSync(path.join(KIT, 'plugin'), path.join(dir, 'plugin'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'mcp.json'), '{"mcpServers":{}}');
    return dir;
}
const doTicket = (dir, ...args) => spawnSync(process.execPath, [path.join(KIT, 'plugin/scripts/ticket.js'), ...args], { cwd: path.join(dir, 'repo'), encoding: 'utf8' });

function ensaio() {
    if (!ler(path.join(KIT, 'lib/model-pricing.json')).models[CONFIG.modelo]) morrer(`sem preço para ${CONFIG.modelo}`);
    const v = spawnSync('claude', ['--version'], { encoding: 'utf8' });
    if (v.status !== 0) morrer('não achei o `claude` neste terminal');
    if (!/--max-budget-usd/.test(spawnSync('claude', ['--help'], { encoding: 'utf8' }).stdout)) morrer('esta versão do Claude Code não tem --max-budget-usd: sem teto, não rode');
    fs.mkdirSync(RAIZ, { recursive: true });
    const e = estado();
    for (const t of RODADAS) {
        if (e.telas[t]?.fim) { console.log(`✓ ${t}: já rodou, não mexi`); continue; }
        const r = doTicket(montar(t), 'desenho', `../ticket/referencia/${partir(t).tela}.html`);
        if (r.status !== 0) morrer(`${t}: ${r.stderr}`);
        console.log(`✓ ${t}: ${r.stdout.split('\n')[1]}`);
    }
    console.log(`Claude ${v.stdout.trim()}. Pronto, nada foi gasto. Teto: US$ ${CONFIG.teto_por_sessao_usd * RODADAS.length}.`);
}

const LIMITE = /(session|usage|weekly|5-hour) limit|hit your [^\n]{0,30}limit|limit reached|Invalid API key|Please run \/login/i;
function sessao(id) {
    const { braco, tela } = partir(id);
    const dir = montar(id);
    const negar = ['WebFetch', 'WebSearch', 'Agent', 'Task', ...proibidos.map(p => `Read(/${p}/**)`)].join(',');
    const args = ['-p', braco === 'skill' ? `/espectro:planejar ../ticket/referencia/${tela}.html` : PEDIDO(tela), '--output-format', 'json', ...(braco === 'skill' ? ['--plugin-dir', path.join(dir, 'plugin')] : []),
        '--add-dir', path.join(dir, 'ticket'), '--strict-mcp-config', '--mcp-config', path.join(dir, 'mcp.json'), '--model', CONFIG.modelo, '--effort', CONFIG.esforco,
        '--max-budget-usd', String(CONFIG.teto_por_sessao_usd), '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Edit,Write,Bash,Grep,Glob', '--disallowedTools', negar];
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

/** Linhas em que o ticket diz que algo falta: pela própria linha, ou pelo título da seção. Igual nos dois lados. */
const AUSENCIA = /não (é|são|foi|está|há|existe|tem|grava|faz|guarda|mede|registra|vem|entra|inclui)|ainda não|ninguém|nenhum|\bfora\b|falta|sem (medição|dado|fonte|suporte|registro)|inexist|lacuna/i;
function trechosDeFalta(texto) {
    let secao = false;
    return texto.split('\n').filter(l => { if (/^#+\s/.test(l)) { secao = AUSENCIA.test(l); return false; } return secao || AUSENCIA.test(l); }).join('\n');
}
function avaliar(id, dir) {
    const { tela } = partir(id);
    const arq = path.join(dir, 'ticket', 'TICKET.md');
    const texto = fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
    const onde = trechosDeFalta(texto);
    const forma = texto ? doTicket(dir, 'conferir', arq) : { status: 1, stderr: 'não escreveu o ticket' };
    return {
        forma: forma.status === 0, motivo: forma.status === 0 ? '' : forma.stderr.trim(),
        achou: Object.fromEntries(Object.entries(LACUNAS[tela]).map(([nome, re]) => [nome, new RegExp(re, 'i').test(onde)])),
        mexeu_no_codigo: git(path.join(dir, 'repo'), ['status', '--porcelain']).split('\n').filter(Boolean),
        ...uso({ rodada: dir, contaClaude: conta, proibidos }),
    };
}

async function rodar() {
    fs.mkdirSync(RAIZ, { recursive: true });
    const e = estado();
    if (e.assinatura && e.assinatura !== assinatura()) morrer('algo do kit mudou depois da primeira rodada. Desfaça, ou comece com outra pasta de rodadas.');
    e.assinatura ||= assinatura(); gravar(e);
    const faltam = RODADAS.filter(t => !e.telas[t]?.fim);
    console.log(`Rodando ${faltam.join(', ') || 'nada: já terminou'}. Teto: US$ ${faltam.length * CONFIG.teto_por_sessao_usd}.`);
    // Três por vez: as da skill e, depois, as do pedido simples.
    for (const braco of BRACOS) await Promise.all(faltam.filter(id => partir(id).braco === braco).map(async t => {
        if (process.exitCode) return;
        const inicio = new Date().toISOString();
        const r = await sessao(t);
        const parouNoTeto = r.j?.subtype === 'error_max_budget_usd';
        if (!parouNoTeto && (!r.j || r.j.is_error || LIMITE.test(r.texto.length < 400 ? r.texto : ''))) {
            e.descartadas.push({ tela: t, inicio, motivo: r.texto.trim().slice(0, 300) || `código ${r.code}` }); gravar(e);
            console.error(`✗ ${t}: não valeu (${e.descartadas.at(-1).motivo}). Rode de novo para refazer.`); process.exitCode = 1; return;
        }
        e.telas[t] = { inicio, fim: new Date().toISOString(), parou_no_teto: parouNoTeto, usd_cli: r.j.total_cost_usd ?? null, ...avaliar(t, r.dir) }; gravar(e);
        console.log(`✓ ${t}: US$ ${e.telas[t].usd?.toFixed(2) ?? 'não medido'}`);
    }));
    resultado();
}

function resultado() {
    const e = estado(); const feitas = RODADAS.filter(t => e.telas[t]?.fim);
    for (const t of feitas) {
        const r = e.telas[t];
        console.log(`\n${t}: US$ ${r.usd?.toFixed(2) ?? 'não medido'} (o Claude Code diz ${r.usd_cli?.toFixed(2) ?? '?'}) · ${r.min_agente} min · forma ${r.forma ? 'ok' : `não passa: ${r.motivo.replace(/\s+/g, ' ').slice(0, 200)}`}${r.parou_no_teto ? ' · PAROU NO TETO' : ''}`);
        for (const [n, ok] of Object.entries(r.achou)) console.log(`  ${ok ? 'achou ' : 'FALTOU'} ${n}`);
        if (r.mexeu_no_codigo.length) console.log(`  ! mexeu no código: ${r.mexeu_no_codigo.join(', ')}`);
        if (r.suspeitas.length) console.log(`  ! pode ter visto a solução: ${r.suspeitas.join('; ')}`);
        console.log(`  ${path.join(RAIZ, t, 'ticket', 'TICKET.md')}`);
    }
    if (feitas.length < RODADAS.length) return console.log(`\nINCOMPLETO: ${feitas.length} de ${RODADAS.length}.`);
    const todas = feitas.map(t => e.telas[t]);
    if (todas.some(r => r.usd == null || r.modelos_sem_preco.length)) return console.log('\nINCOMPLETO: há sessão sem custo medido. Confira conta_claude em config.json.');
    const lado = b => { const rs = TELAS.map(t => e.telas[`${b}-${t}`]); return { rs, usd: rs.reduce((a, r) => a + r.usd, 0) / 3, achou: rs.flatMap(r => Object.values(r.achou)).filter(Boolean).length }; };
    const k = lado('skill'); const m = lado('simples'); const novo = m.usd; m.usd = (novo * 3 + SIMPLES_ANTES) / 6; const c = CONFIG.criterio;
    const passa = k.rs.every(r => r.forma && !r.parou_no_teto && !r.mexeu_no_codigo.length) && k.achou >= c.lacunas && k.usd <= c.custo_medio_usd;
    const compensa = k.achou - m.achou >= 2 || (Math.abs(k.achou - m.achou) <= 1 && k.usd <= m.usd);
    console.log(`\nskill:   ${k.achou} de 14 faltas, US$ ${k.usd.toFixed(2)} por ticket (mínimo ${c.lacunas}, até US$ ${c.custo_medio_usd.toFixed(2)}): ${passa ? 'PASSA' : 'NÃO PASSA'}`);
    console.log(`simples: ${m.achou} de 14 faltas, US$ ${m.usd.toFixed(2)} por ticket (média de seis sessões; só as três de agora: US$ ${novo.toFixed(2)})`);
    console.log(`${passa && compensa ? 'COMPENSA' : 'NÃO COMPENSA'}, antes da leitura à mão das faltas e dos erros.`);
}

const cmd = process.argv[2];
if (cmd === 'ensaio') ensaio(); else if (cmd === 'rodar') rodar(); else if (cmd === 'resultado') resultado();
else console.log('Uso: node prova.js ensaio | rodar | resultado');
