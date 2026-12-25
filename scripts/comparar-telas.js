#!/usr/bin/env node
'use strict';
/* global document, getComputedStyle, NodeFilter, innerWidth, innerHeight */ // só dentro das funções que rodam na página
// Compara uma tela do código com o desenho aprovado no canvas (referência em dashboard/telas-referencia/):
//   node scripts/comparar-telas.js <inicio|runs|busca|run|decisao|gates|todas>
// Sobe um dashboard próprio, só leitura, com runs de exemplo numa pasta temporária, mede as partes das duas
// páginas e grava .prisma/telas/<tela>.png (canvas à esquerda, código à direita) e <tela>.json.
// Exit: 0 sem diferença fora das exceções · 1 com diferença · 2 não deu para comparar.
//
// Tela nova: a referência com data-parte (e a versão em origem.json), uma linha em TELAS e a run dela em
// scripts/lib/telas-exemplo.js.
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { comparar, aplicarExcecoes, erroNasExcecoes } = require('./lib/telas-comparacao');
const exemplo = require('./lib/telas-exemplo');
const stateWriter = require('./state-writer');

const RAIZ = path.resolve(__dirname, '..');
const REFERENCIAS = path.join(RAIZ, 'dashboard', 'telas-referencia');
const SAIDA = path.join(RAIZ, '.prisma', 'telas');
const LARGURA = 1440;
const HOST_REFERENCIA = 'http://referencia.localhost';
// O que o dashboard espera no REPO_PATH. Sem isso, o menu mostra "Erros de Configuração", que não é da tela.
const ARQUIVOS_DO_REPO = ['.claude/spec-hash-config.json', '.claude/config-contract.json', '.claude/commands', '.graph/graph.yaml', '.graph/schemas', '.env.example', 'scripts/fixtures/ticket-example.json'];

// Onde cada parte está na tela do código. `tecla` leva à tela a partir da run; `pronta` diz que ela carregou.
// `endereco`: tela que não é de uma run.
const COMUNS = { menu: '.app-nav', cabecalho: '.fl-head', trilha: '.fl-trail', miolo: '#detail', rodape: '#appStatus' };
const TELAS = {
    // No desenho, "abas" é a fila. A frota não entrou na tela (o Espectro não tem agente com nome) e saiu da referência.
    inicio: { endereco: 'inicio', pronta: '.hm-item', partes: { menu: '.app-nav', cabecalho: '.fl-head', numeros: '#hm-numbers', abas: '#hm-queue', rodando: '#hm-running', atividade: '#hm-feed', rodape: '#appStatus' } },
    // Os números e as abas do desenho não entraram: a contagem está nos filtros. Saíram da referência.
    runs: { endereco: 'runs', pronta: '#rn-list tbody tr', partes: { menu: '.app-nav', cabecalho: '#runsScreen .fl-head', dia: '#rn-day', lista: '#rn-list', rodape: '#appStatus' } },
    // A janela abre por cima do Início; o fundo do desenho é antigo e não entra.
    busca: { endereco: 'inicio', tecla: 'Control+k', pronta: '#bs-list .bs-item', partes: { menu: '.app-nav', janela: '.bs', previa: '#bs-preview', rodape: '#appStatus' } },
    run: { pronta: '#fl-term .t-cmd', partes: { ...COMUNS, faixa: '.fl-strip', terminal: '.fl-console', lateral: '.fl-side', equipe: '.fl-crew' } },
    decisao: { tecla: 'd', pronta: '.fl-opts', partes: { ...COMUNS, trilha: '.fl-mini', pergunta: '#fl-q', opcoes: '.fl-opts' } },
    // Gates é tela própria, fora de #detail, e abre em Configurar.
    gates: { tecla: 'g', pronta: '#view .fl-editor', partes: { ...COMUNS, cabecalho: '#view .fl-head', trilha: '#view .fl-trail', miolo: '#view', editor: '#view .fl-editor' } },
};

// Não deu para comparar: a mensagem diz o que fazer.
class NaoComparou extends Error {}

const SEM_MOVIMENTO = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}';

// Roda na página. `seletores` null = referência, com data-parte. Cor sai já misturada com o fundo e a opacidade.
/* c8 ignore start */
function medirNaPagina(seletores) {
    const tela = document.createElement('canvas');
    tela.width = tela.height = 1;
    const ctx = tela.getContext('2d', { willReadFrequently: true });
    const pilha = el => { const out = []; for (let e = el; e; e = e.parentElement) out.unshift(getComputedStyle(e)); return out; };
    const pinta = (cor, alfa = 1) => { ctx.globalAlpha = alfa; ctx.fillStyle = cor; ctx.fillRect(0, 0, 1, 1); };
    const lida = () => [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    const pintaFundo = estilos => { pinta('#fff'); let alfa = 1; for (const s of estilos) { alfa *= Number(s.opacity); pinta(s.backgroundColor, alfa); } return alfa; };
    const fundoDe = el => { pintaFundo(pilha(el)); return lida(); };
    const corDe = el => { const estilos = pilha(el), alfa = pintaFundo(estilos); pinta(estilos.at(-1).color, alfa); return lida(); };
    const visivel = el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const textos = function* (raiz) {
        const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT), faixa = document.createRange();
        while (w.nextNode()) {
            const n = w.currentNode.data.replace(/\s/g, '').length, el = w.currentNode.parentElement;
            if (!n || !visivel(el) || el.closest('style,script')) continue;
            faixa.selectNodeContents(w.currentNode);
            const r = faixa.getBoundingClientRect(), caixa = el.getBoundingClientRect();
            // Texto só para leitor de tela (caixa de 1 px) não aparece.
            if (r.width && r.height && !(getComputedStyle(el).position === 'absolute' && caixa.width <= 1)) yield { el, n, r };
        }
    };
    // Fim da linha: a parte mais baixa entre ela e as vizinhas ao lado dela.
    function fimDaLinha(el, caixa) {
        const aoLado = [...(el.parentElement?.children || [])].map(e => e.getBoundingClientRect())
            .filter(r => r.height && r.top < caixa.bottom && r.bottom > caixa.top && (r.left >= caixa.right - 1 || r.right <= caixa.left + 1));
        return Math.max(caixa.bottom, ...aoLado.map(r => r.bottom));
    }
    function vazioDe(el, caixa) {
        let ultimo = caixa.top;
        const olha = r => { if (r.width && r.height) ultimo = Math.max(ultimo, Math.min(r.bottom, caixa.bottom)); };
        for (const t of textos(el)) olha(t.r);
        const fundo = fundoDe(el).join();
        for (const e of el.querySelectorAll('*')) {
            if (!visivel(e)) continue;
            const s = getComputedStyle(e), r = e.getBoundingClientRect();
            const borda = ['Top', 'Right', 'Bottom', 'Left'].every(l => parseFloat(s[`border${l}Width`]) > 0 && s[`border${l}Style`] !== 'none');
            if (borda || e.matches('svg,img,canvas,input,textarea') || fundoDe(e).join() !== fundo) olha(r);
        }
        const fim = fimDaLinha(el, caixa);
        return Math.max(0, fim - ultimo) / (fim - caixa.top);
    }
    const soma = (mapa, chave, n) => mapa.set(chave, (mapa.get(chave) || 0) + n);
    const partes = {};
    const lista = seletores ? Object.entries(seletores).map(([p, s]) => [p, [...document.querySelectorAll(s)].find(visivel)]) : [...document.querySelectorAll('[data-parte]')].map(e => [e.dataset.parte, e]);
    for (const [parte, el] of lista) {
        const caixa = el?.getBoundingClientRect();
        if (!el || !caixa.width || !caixa.height || !visivel(el)) continue;
        const cores = new Map(), letras = new Map();
        for (const t of textos(el)) { soma(cores, corDe(t.el).join(), t.n); soma(letras, parseFloat(getComputedStyle(t.el).fontSize), t.n); }
        const maior = (a, b) => b.n - a.n;
        partes[parte] = {
            largura: Math.round(caixa.width * 100) / 100, fundo: fundoDe(el), vazio: Math.round(vazioDe(el, caixa) * 1e4) / 1e4,
            cores: [...cores].map(([c, n]) => ({ cor: c.split(',').map(Number), n })).sort(maior),
            letras: [...letras].map(([px, n]) => ({ px, n })).sort(maior),
        };
    }
    return { partes };
}
/* c8 ignore stop */

function carregarNavegador(raiz = RAIZ) {
    const dir = path.join(raiz, 'tools', 'playwright-mcp');
    try { return require(require.resolve('playwright-core', { paths: [path.join(dir, 'node_modules')] })).chromium; } catch {
        throw new NaoComparou('o Playwright não está instalado. Rode: (cd tools/playwright-mcp && npm ci --ignore-scripts)');
    }
}
async function abrirNavegador(chromium) {
    try { return await chromium.launch({ channel: 'chrome', headless: true }); } catch (e) {
        throw new NaoComparou(`o Chrome não abriu (${String(e.message).split('\n')[0]}). Instale o Google Chrome e rode de novo.`);
    }
}

function portaLivre() {
    return new Promise((resolve, reject) => {
        const s = net.createServer();
        s.on('error', reject);
        s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    });
}

// Dashboard próprio: runs de exemplo, ambiente sem credencial, só leitura e rede só no computador.
// `raiz` é o checkout que serve a tela. Devolve { url, fechar }.
async function subirDashboard({ raiz = RAIZ, esperaMs = 30000 } = {}) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'comparar-telas-'));
    const repo = path.join(tmp, 'app-exemplo'), casa = path.join(tmp, 'casa');
    let filho = null, saiu = null, erros = '';
    // Interrompido no meio, também não sobra processo nem pasta.
    const encerrar = () => { if (filho && !saiu) filho.kill('SIGKILL'); fs.rmSync(tmp, { recursive: true, force: true }); };
    const fechar = async () => {
        process.off('exit', encerrar);
        if (filho && !saiu) {
            const fim = new Promise(r => { filho.once('exit', r); });
            filho.kill('SIGTERM');
            const forca = setTimeout(() => filho.kill('SIGKILL'), 5000);
            await fim; clearTimeout(forca);
        }
        fs.rmSync(tmp, { recursive: true, force: true });
    };
    process.on('exit', encerrar);
    try {
        fs.mkdirSync(casa);
        for (const rel of ARQUIVOS_DO_REPO) {
            fs.cpSync(path.join(raiz, rel), path.join(repo, rel), { recursive: true });
        }
        exemplo.gravar(repo, stateWriter.init);
        // Sem pasta git e sem ticket configurado, o dashboard abre "Preparar este computador".
        execFileSync('git', ['init', '-q', repo], { env: { PATH: process.env.PATH, HOME: casa }, stdio: 'ignore' });
        const porta = await portaLivre(), url = `http://127.0.0.1:${porta}`;
        filho = spawn(process.execPath, ['server.js'], {
            cwd: path.join(raiz, 'dashboard'), stdio: ['ignore', 'ignore', 'pipe'],
            env: {
                PATH: process.env.PATH, HOME: casa, TMPDIR: tmp, LANG: process.env.LANG || 'C',
                NODE_OPTIONS: `--require=${JSON.stringify(path.join(RAIZ, 'harness', 'loopback-only.cjs'))}`,
                PORT: String(porta), HOST: '127.0.0.1', REPO_PATH: repo, PRISMA_ROOT: raiz,
                PRISMA_DASHBOARD_READONLY: '1', PRISMA_RUN_FLOW: 'on',
                // Endereço que não responde: nenhum ticket é lido.
                REDMINE_URL: 'http://127.0.0.1:9', REDMINE_API_KEY: 'chave-de-mentira',
            },
        });
        filho.stderr.on('data', d => { erros = (erros + d).slice(-2000); });
        filho.on('error', e => { saiu = true; erros = e.message; });
        filho.on('exit', () => { saiu = true; });
        for (const fim = Date.now() + esperaMs; ;) {
            if (saiu) throw new Error(erros.trim().split('\n').pop() || 'o processo saiu');
            if (await fetch(`${url}/api/run-flow`).then(r => r.ok, () => false)) return { url, fechar };
            if (Date.now() > fim) throw new Error(`sem resposta em ${esperaMs / 1000} s`);
            await new Promise(r => { setTimeout(r, 150); });
        }
    } catch (e) {
        await fechar();
        throw new NaoComparou(`o dashboard não subiu (${e.message}). Confira se o git está instalado, rode "npm ci" em dashboard/ e tente "node dashboard/server.js".`);
    }
}

// Nada sai do computador: só passa o dashboard, a referência (servida daqui) e as fontes do repo.
async function prepararContexto(navegador, urlDashboard, referencias) {
    const ctx = await navegador.newContext({ viewport: { width: LARGURA, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'reduce', locale: 'pt-BR' });
    await ctx.route('**/*', rota => {
        const u = new URL(rota.request().url());
        if (urlDashboard && u.origin === urlDashboard) return rota.continue();
        if (u.origin !== HOST_REFERENCIA) return rota.abort();
        const arquivo = path.basename(u.pathname);
        if (u.pathname.startsWith('/fonts/')) return rota.fulfill({ path: path.join(RAIZ, 'dashboard', 'public', 'fonts', arquivo) });
        const html = fs.readFileSync(path.join(referencias, arquivo), 'utf8').replace(/<\/head>/i, '<link rel="stylesheet" href="/fonts/fonts.css"></head>');
        return rota.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    });
    return ctx;
}
async function assentar(page) {
    await page.addStyleTag({ content: SEM_MOVIMENTO });
    // Espera a página parar de mudar: os dados chegam depois da primeira pintura.
    await page.evaluate(async () => {
        await document.fonts.ready;
        let antes = '', iguais = 0;
        for (let i = 0; i < 50 && iguais < 4; i++) {
            const agora = document.body.innerHTML.length + document.body.innerText;
            iguais = agora === antes ? iguais + 1 : 0; antes = agora;
            await new Promise(r => { setTimeout(r, 150); });
        }
    });
}
const retrato = async (page, seletores) => ({ janela: await page.evaluate(() => [innerWidth, innerHeight]), medidas: await page.evaluate(medirNaPagina, seletores), png: await page.screenshot() });

async function abrirReferencia(ctx, tela) {
    const page = await ctx.newPage();
    try {
        await page.goto(`${HOST_REFERENCIA}/${tela}.html`);
        const altura = await page.evaluate(() => document.documentElement.scrollHeight);
        await page.setViewportSize({ width: LARGURA, height: altura });
        await assentar(page);
        const r = await retrato(page, null), faltam = Object.keys(TELAS[tela].partes).filter(p => !r.medidas.partes[p]);
        // Parte que a referência não tem não seria comparada, e a tela passaria sem ninguém olhar.
        if (faltam.length) throw new NaoComparou(`a referência de ${tela} não tem ${faltam.join(', ')}. Exporte a tela do canvas de novo, com data-parte em cada parte.`);
        return { ...r, altura };
    } finally { await page.close(); }
}
async function abrirCodigo(ctx, url, tela, altura) {
    const page = await ctx.newPage(), { endereco, tecla, pronta, partes } = TELAS[tela];
    try {
        await page.setViewportSize({ width: LARGURA, height: altura });
        await page.goto(`${url}/#${endereco || `run/${exemplo.TAREFAS[tela]}`}`);
        await page.waitForSelector('.fl:visible', { timeout: 15000 });
        if (tecla) await page.keyboard.press(tecla);
        await page.waitForSelector(pronta, { timeout: 15000 });
        await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
        await page.mouse.move(0, 0);
        await assentar(page);
        return await retrato(page, partes);
    } catch (e) {
        throw new NaoComparou(`a tela ${tela} do código não abriu (${String(e.message).split('\n')[0]}). Abra o dashboard com PRISMA_RUN_FLOW=on e confira a tela.`);
    } finally { await page.close(); }
}
async function ladoALado(ctx, arquivo, versao, canvas, codigo) {
    const page = await ctx.newPage();
    try {
        const img = png => `<img src="data:image/png;base64,${png.toString('base64')}">`;
        await page.setViewportSize({ width: LARGURA * 2 + 24, height: 200 });
        await page.setContent(`<style>body{margin:0;background:#26262b;color:#fff;font:600 20px system-ui,sans-serif;display:grid;grid-template-columns:${LARGURA}px ${LARGURA}px;gap:0 24px}p{margin:0;padding:10px 16px}img{display:block}</style><p>Canvas, versão ${versao}</p><p>Código, com runs de exemplo</p>${img(canvas)}${img(codigo)}`);
        await page.screenshot({ path: arquivo, fullPage: true });
    } finally { await page.close(); }
}

function lerJson(arquivo, oQueFazer) {
    try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); } catch (e) { throw new NaoComparou(`não deu para ler ${path.relative(RAIZ, arquivo)} (${e.code || e.message}). ${oQueFazer}`); }
}
// Referência e versão de cada tela pedida, antes de abrir qualquer coisa.
function lerOrigem(telas, referencias) {
    const origem = lerJson(path.join(referencias, 'origem.json'), 'Exporte a referência do canvas de novo.');
    for (const t of telas) {
        if (!fs.existsSync(path.join(referencias, `${t}.html`)) || !origem.telas?.[t]) throw new NaoComparou(`a tela ${t} não tem referência. Exporte a tela do canvas para dashboard/telas-referencia/${t}.html e ponha o nome dela em origem.json.`);
    }
    if (typeof origem.versao !== 'string' || !origem.versao.trim()) throw new NaoComparou('origem.json não diz a versão do canvas. Exporte a referência de novo, com a versão.');
    return origem;
}

function relatar(tela, { abertas, deFora, sobrando }, diz) {
    const linha = d => `${tela} · ${d.parte} · ${d.medida} · canvas: ${d.canvas} · código: ${d.codigo}`;
    for (const d of abertas) diz(linha(d));
    for (const d of deFora) diz(`${linha(d)} · de fora de propósito: ${d.motivo}`);
    for (const e of sobrando) diz(`aviso: a exceção ${tela} · ${e.parte} · ${e.medida}${e.canvas ? ` · ${e.canvas}` : ''} não corresponde a nenhuma diferença. Tire da lista.`);
}

// `opcoes` serve aos testes: outras pastas, outro navegador, outro dashboard.
async function main(args, opcoes = {}) {
    const { referencias = REFERENCIAS, saida = SAIDA, diz = console.log, navegador: abrir = async () => abrirNavegador(carregarNavegador()), dashboard: subir = subirDashboard } = opcoes;
    let navegador = null, dashboard = null;
    try {
        const pedido = args.length === 1 ? args[0] : '', telas = pedido === 'todas' ? Object.keys(TELAS) : [pedido];
        if (!telas.every(t => Object.hasOwn(TELAS, t))) throw new NaoComparou(`tela desconhecida: "${args.join(' ')}". Use ${Object.keys(TELAS).join(', ')} ou todas. Nenhuma imagem foi gerada.`);
        // A imagem da rodada anterior sai antes de tudo: se esta falhar, não sobra uma velha.
        for (const t of telas) for (const ext of ['png', 'json']) fs.rmSync(path.join(saida, `${t}.${ext}`), { force: true });
        const origem = lerOrigem(telas, referencias);
        const excecoes = lerJson(path.join(referencias, 'excecoes.json'), 'Sem exceção nenhuma, o arquivo é uma lista vazia: [].');
        const erro = erroNasExcecoes(excecoes, Object.keys(TELAS));
        if (erro) throw new NaoComparou(`excecoes.json: ${erro}.`);
        navegador = await abrir();
        dashboard = await subir();
        fs.mkdirSync(saida, { recursive: true });
        diz(`Canvas ${origem.canvas}, versão ${origem.versao}`);
        const ctx = await prepararContexto(navegador, dashboard.url, referencias);
        let abertas = 0;
        for (const tela of telas) {
            const canvas = await abrirReferencia(ctx, tela), codigo = await abrirCodigo(ctx, dashboard.url, tela, canvas.altura);
            const r = aplicarExcecoes(tela, comparar(canvas.medidas, codigo.medidas), excecoes);
            await ladoALado(ctx, path.join(saida, `${tela}.png`), origem.versao, canvas.png, codigo.png);
            fs.writeFileSync(path.join(saida, `${tela}.json`), `${JSON.stringify({ tela, versao: origem.versao, janela: { canvas: canvas.janela, codigo: codigo.janela }, diferencas: r.abertas, deForaDeProposito: r.deFora, canvas: canvas.medidas, codigo: codigo.medidas }, null, 2)}\n`);
            relatar(tela, r, diz);
            diz(`${tela}: ${r.abertas.length} diferença(s), ${r.deFora.length} de fora de propósito. Imagem: ${path.join(saida, `${tela}.png`)}`);
            abertas += r.abertas.length;
        }
        return abertas ? 1 : 0;
    } catch (e) {
        diz(`Não deu para comparar: ${e instanceof NaoComparou ? e.message : `${e.message}. Rode de novo; se repetir, é defeito deste script.`}`);
        return 2;
    } finally {
        await navegador?.close().catch(() => {});
        await dashboard?.fechar();
    }
}

if (require.main === module) {
    // Interrompido no meio: sair pelo caminho normal mata o dashboard (gancho de "exit" em subirDashboard).
    for (const [sinal, codigo] of [['SIGINT', 130], ['SIGTERM', 143]]) process.on(sinal, () => process.exit(codigo));
    // Erro ao encerrar também é "não deu para comparar": sem isto, o Node sairia com 1, que é "com diferença".
    main(process.argv.slice(2)).then(codigo => { process.exitCode = codigo; }, e => { console.log(`Não deu para encerrar a comparação: ${e.message}`); process.exitCode = 2; });
}

module.exports = { main, TELAS, REFERENCIAS, LARGURA, NaoComparou, subirDashboard, carregarNavegador, abrirNavegador, prepararContexto, abrirReferencia, abrirCodigo };
