// node --test scripts/comparar-telas.test.js
// A conta roda sem navegador. O que abre o Chrome é pulado, com o motivo, onde ele ou o Playwright faltam (CI).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { comparar, aplicarExcecoes, erroNasExcecoes } = require('./lib/telas-comparacao');
const { TAREFAS } = require('./lib/telas-exemplo');
const T = require('./comparar-telas');

// Pasta temporária só deste processo: conta o que o dashboard deixa para trás sem ver o de outra rodada.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'telas-suite-'));
process.env.TMPDIR = TMP;
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true }));

const RAIZ = path.resolve(__dirname, '..');
const fixture = nome => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'comparar-telas', nome), 'utf8'));
const pasta = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'telas-teste-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const copiaDasReferencias = t => { const d = pasta(t); fs.cpSync(T.REFERENCIAS, d, { recursive: true }); return d; };
const sobrasDeDashboard = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('comparar-telas-'));

// ---------------------------------------------------------------- comparação
const parte = (extra = {}) => ({ largura: 100, fundo: [10, 10, 10], vazio: 0.1, cores: [{ cor: [200, 200, 200], n: 90 }, { cor: [76, 183, 130], n: 10 }], letras: [{ px: 13, n: 80 }, { px: 11, n: 20 }], ...extra });
const medir = (codigo, canvas = {}, nome = 'lateral') => comparar({ partes: { [nome]: parte(canvas) } }, { partes: codigo ? { [nome]: parte(codigo) } : {} }).map(d => d.medida);

test('AC-02: cada medida vira diferença só depois do limite', () => {
    assert.deepEqual(medir({}), []);
    assert.deepEqual(medir(null), ['presença']);
    assert.deepEqual(medir({ fundo: [18, 10, 10] }), []);
    assert.deepEqual(medir({ fundo: [10, 10, 19] }), ['fundo']);
    assert.deepEqual(medir({ largura: 110 }), []);
    assert.deepEqual(medir({ largura: 89 }), ['largura']);
    assert.deepEqual(medir({ vazio: 0.25 }), []);
    assert.deepEqual(medir({ vazio: 0.26 }), ['espaço vazio']);
    assert.deepEqual(medir({ vazio: 0 }, { vazio: 0.9 }), [], 'menos vazio que o canvas não é diferença');
    assert.deepEqual(medir({ vazio: 0.9 }, {}, 'terminal'), [], 'vazio só conta no miolo e na lateral');
    assert.deepEqual(medir({ letras: [{ px: 13, n: 100 }] }), ['tamanho de letra']);
    assert.deepEqual(medir({ letras: [{ px: 13, n: 100 }] }, { letras: [{ px: 13, n: 96 }, { px: 11, n: 4 }] }), [], 'tamanho com menos de 5% não conta');
});

test('AC-02: cor falta quando não aparece perto ou aparece em menos de 1% do texto', () => {
    const cinza = { cor: [200, 200, 200], n: 990 };
    assert.deepEqual(medir({ cores: [cinza, { cor: [84, 175, 130], n: 10 }] }), []);
    assert.deepEqual(medir({ cores: [cinza, { cor: [85, 183, 130], n: 10 }] }), ['cor de texto']);
    assert.deepEqual(medir({ cores: [cinza, { cor: [76, 183, 130], n: 9 }] }), ['cor de texto']);
    assert.deepEqual(medir({ cores: [cinza] }, { cores: [cinza, { cor: [76, 183, 130], n: 9 }] }), [], 'cor rara no canvas não conta');
});

test('AC-04: a tela Run do PR 258 é apontada no terminal (verde e âmbar) e no menu (fundo)', () => {
    const d = comparar(fixture('run-canvas.json'), fixture('run-052fe15.json'));
    const cores = d.filter(x => x.parte === 'terminal' && x.medida === 'cor de texto').map(x => x.canvas.split(' em ')[0]);
    assert.ok(cores.includes('rgb(76, 183, 130)'), 'verde');
    assert.ok(cores.includes('rgb(240, 194, 122)'), 'âmbar');
    assert.deepEqual(d.find(x => x.parte === 'menu' && x.medida === 'fundo'), { parte: 'menu', medida: 'fundo', canvas: 'rgb(10, 10, 11)', codigo: 'rgb(16, 19, 27)' });
});

test('AC-05: mais linhas com as mesmas cores e tamanhos não geram diferença', () => {
    const canvas = fixture('run-canvas.json'), codigo = structuredClone(canvas);
    for (const p of Object.values(codigo.partes)) for (const x of [...p.cores, ...p.letras]) x.n *= 7;
    assert.deepEqual(comparar(canvas, codigo), []);
    assert.deepEqual(comparar(canvas, canvas), []);
});

// ---------------------------------------------------------------- exceções
const EXCECAO = { tela: 'run', parte: 'menu', medida: 'fundo', motivo: 'de propósito' };

test('AC-06: exceção separa a diferença com o motivo e avisa quando não serve mais', () => {
    const d = [{ parte: 'menu', medida: 'fundo', canvas: 'rgb(1, 1, 1)', codigo: 'rgb(90, 1, 1)' }, { parte: 'menu', medida: 'largura', canvas: '1 px', codigo: '2 px' }];
    const r = aplicarExcecoes('run', d, [EXCECAO, { ...EXCECAO, parte: 'rodape' }, { ...EXCECAO, tela: 'gates' }]);
    assert.deepEqual(r.abertas, [d[1]]);
    assert.deepEqual(r.deFora, [{ ...d[0], motivo: 'de propósito' }]);
    assert.deepEqual(r.sobrando.map(e => e.parte), ['rodape'], 'exceção de outra tela não entra no aviso');
    assert.equal(aplicarExcecoes('run', d, [{ ...EXCECAO, canvas: 'rgb(1, 1, 1)' }]).abertas.length, 1);
    assert.equal(aplicarExcecoes('run', d, [{ ...EXCECAO, canvas: 'rgb(2, 2, 2)' }]).abertas.length, 2, 'com valor, só cobre aquele valor');
});

test('AC-06: exceção sem motivo ou com medida desconhecida é erro', () => {
    assert.equal(erroNasExcecoes([EXCECAO], Object.keys(T.TELAS)), null);
    assert.match(erroNasExcecoes([{ ...EXCECAO, motivo: ' ' }], Object.keys(T.TELAS)), /falta motivo/);
    assert.match(erroNasExcecoes([{ ...EXCECAO, medida: 'cor' }], Object.keys(T.TELAS)), /não existe/);
    assert.match(erroNasExcecoes([{ ...EXCECAO, tela: 'rum' }], Object.keys(T.TELAS)), /tela "rum" não existe/);
    assert.match(erroNasExcecoes({}, Object.keys(T.TELAS)), /lista/);
});

test('AC-06: a lista do repo é válida e não tem exceção para o terminal nem para o menu', () => {
    const lista = JSON.parse(fs.readFileSync(path.join(T.REFERENCIAS, 'excecoes.json'), 'utf8'));
    assert.equal(erroNasExcecoes(lista, Object.keys(T.TELAS)), null);
    assert.deepEqual(lista.filter(e => ['terminal', 'menu'].includes(e.parte)), []);
});

// ---------------------------------------------------------------- não deu para comparar
const naoAbre = async () => assert.fail('não devia ter aberto');
async function rodar(t, args, opcoes = {}) {
    const saida = opcoes.saida || pasta(t), linhas = [];
    for (const f of ['run.png', 'run.json']) if (!opcoes.saida) fs.writeFileSync(path.join(saida, f), 'rodada anterior');
    const codigo = await T.main(args, { navegador: naoAbre, dashboard: naoAbre, ...opcoes, saida, diz: l => linhas.push(l) });
    return { codigo, texto: linhas.join('\n'), arquivos: fs.readdirSync(saida).sort(), saida };
}

test('AC-07: tela desconhecida, ou nenhuma, sai 2 e diz as que existem', async t => {
    for (const args of [['inexistente'], [], ['run', 'gates'], ['toString']]) {
        const r = await rodar(t, args);
        assert.equal(r.codigo, 2);
        assert.match(r.texto, /tela desconhecida.*run, decisao, gates ou todas.*Nenhuma imagem/);
    }
});

test('AC-07: referência ausente, origem sem versão e exceção sem motivo saem 2 sem a imagem velha', async t => {
    const casos = [
        [d => fs.rmSync(path.join(d, 'run.html')), /não tem referência/],
        [d => fs.rmSync(path.join(d, 'origem.json')), /origem\.json.*Exporte/],
        [d => fs.writeFileSync(path.join(d, 'origem.json'), JSON.stringify({ telas: { run: 'x' } })), /não diz a versão/],
        [d => fs.writeFileSync(path.join(d, 'excecoes.json'), JSON.stringify([{ ...EXCECAO, motivo: '' }])), /falta motivo/],
    ];
    for (const [estraga, mensagem] of casos) {
        const referencias = copiaDasReferencias(t);
        estraga(referencias);
        const r = await rodar(t, ['run'], { referencias });
        assert.equal(r.codigo, 2);
        assert.match(r.texto, mensagem);
        assert.deepEqual(r.arquivos, []);
    }
});

test('AC-07: sem navegador ou sem dashboard sai 2, diz o que fazer e não deixa a imagem velha', async t => {
    const semPlaywright = await rodar(t, ['run'], { navegador: async () => T.carregarNavegador(pasta(t)) });
    assert.equal(semPlaywright.codigo, 2);
    assert.match(semPlaywright.texto, /npm ci --ignore-scripts/);
    assert.deepEqual(semPlaywright.arquivos, []);

    const semChrome = await rodar(t, ['run'], { navegador: () => T.abrirNavegador({ launch: async () => { throw new Error('Chromium distribution not found'); } }) });
    assert.equal(semChrome.codigo, 2);
    assert.match(semChrome.texto, /Instale o Google Chrome/);

    let fechou = 0;
    const semDashboard = await rodar(t, ['run'], {
        navegador: async () => ({ close: async () => { fechou++; } }), dashboard: () => T.subirDashboard({ esperaMs: 0 }),
    });
    assert.equal(semDashboard.codigo, 2);
    assert.match(semDashboard.texto, /o dashboard não subiu.*npm ci/);
    assert.deepEqual(semDashboard.arquivos, []);
    assert.equal(fechou, 1);
    assert.deepEqual(sobrasDeDashboard(), []);
});

// ---------------------------------------------------------------- dados e dashboard
test('AC-03: o dashboard sobe em porta livre com as runs de exemplo, só leitura, e some no fim', async () => {
    const d = await T.subirDashboard(), outro = await T.subirDashboard();
    try {
        assert.notEqual(d.url, outro.url);
        assert.equal(sobrasDeDashboard().length, 2);
        const lista = await (await fetch(`${d.url}/api/runs`)).json();
        const runs = Object.fromEntries((lista.runs || lista).map(r => [r.taskId, r]));
        const run = runs[TAREFAS.run];
        assert.equal(run.node, 'test');
        assert.deepEqual(['fetch_ticket', 'plan', 'implement', 'review', 'test'].map(n => run.nodes[n] === 'done'), [true, true, true, true, false]);
        assert.equal(run.state.status, 'blocked');
        assert.equal(runs[TAREFAS.decisao].state.status, 'spec-change-pending-approval');
        const { acs } = await (await fetch(`${d.url}/api/runs/${TAREFAS.run}/acceptance`)).json();
        assert.deepEqual(acs.map(a => a.id), ['AC-1', 'AC-2', 'AC-3']);
        const doc = await (await fetch(`${d.url}/api/runs/${TAREFAS.run}/transcript/test-1`)).json();
        const texto = JSON.stringify(doc);
        for (const trecho of ['pnpm vitest run', 'src/orders/filter.spec.ts', '✓ AC-1', '⚠ Coverage parcial']) assert.ok(texto.includes(trecho), trecho);
        const escrita = await fetch(`${d.url}/api/runs/${TAREFAS.run}/message`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"message":"x"}' });
        assert.ok(escrita.status >= 400, 'só leitura');
    } finally { await d.fechar(); await outro.fechar(); }
    await assert.rejects(fetch(`${d.url}/api/runs`));
    assert.deepEqual(sobrasDeDashboard(), []);
});

// ---------------------------------------------------------------- referências e regra
test('AC-08: toda tela da tabela tem referência com as mesmas partes, versão do canvas e run de exemplo', () => {
    const origem = JSON.parse(fs.readFileSync(path.join(T.REFERENCIAS, 'origem.json'), 'utf8'));
    assert.match(origem.versao, /\S/);
    for (const [tela, { partes }] of Object.entries(T.TELAS)) {
        assert.ok(origem.telas[tela], `${tela} sem versão em origem.json`);
        const html = fs.readFileSync(path.join(T.REFERENCIAS, `${tela}.html`), 'utf8');
        assert.deepEqual([...html.matchAll(/data-parte="([^"]+)"/g)].map(m => m[1]).sort(), Object.keys(partes).sort(), tela);
        assert.doesNotMatch(html, /<script|(?:src|href)="https?:/i, `${tela} tem script ou endereço externo`);
        assert.ok(TAREFAS[tela], `${tela} sem run de exemplo`);
    }
});

test('AC-09: o CLAUDE.md manda rodar o script antes da entrega, tratar cada diferença e entregar a imagem', () => {
    const regra = fs.readFileSync(path.join(RAIZ, 'CLAUDE.md'), 'utf8').split('\n').find(l => l.includes('scripts/comparar-telas.js')) || '';
    for (const trecho of [/antes da entrega/, /corrija ou justifique cada diferença/i, /lado a lado/]) assert.match(regra, trecho);
});

// ---------------------------------------------------------------- com navegador
let navegador = null, motivo = '';
test.before(async () => { try { navegador = await T.abrirNavegador(T.carregarNavegador()); } catch (e) { motivo = e.message; } });
test.after(() => navegador?.close());
const comNavegador = (nome, fn) => test(nome, async t => (navegador ? fn(t) : t.skip(`sem navegador: ${motivo}`)));
const emprestado = async () => ({ newContext: o => navegador.newContext(o), close: async () => {} });

comNavegador('AC-05: cada referência contra ela mesma, e com todos os textos trocados, dá zero', async t => {
    const trocadas = copiaDasReferencias(t);
    for (const tela of Object.keys(T.TELAS)) {
        const arq = path.join(trocadas, `${tela}.html`), html = fs.readFileSync(arq, 'utf8');
        const corpo = html.indexOf('<body');
        const trocar = s => s.replace(/&[^;]+;|[a-z]|\d/g, c => (c.length > 1 ? c : /\d/.test(c) ? String(9 - c) : c === 'z' ? 'a' : String.fromCharCode(c.charCodeAt(0) + 1)));
        fs.writeFileSync(arq, html.slice(0, corpo) + html.slice(corpo).replace(/>([^<]+)</g, (_, s) => `>${trocar(s)}<`));
    }
    const a = await T.prepararContexto(navegador, null, T.REFERENCIAS), b = await T.prepararContexto(navegador, null, trocadas);
    try {
        for (const tela of Object.keys(T.TELAS)) {
            const canvas = await T.abrirReferencia(a, tela);
            assert.deepEqual(Object.keys(canvas.medidas.partes).sort(), Object.keys(T.TELAS[tela].partes).sort());
            assert.deepEqual(comparar(canvas.medidas, (await T.abrirReferencia(a, tela)).medidas), []);
            assert.deepEqual(comparar(canvas.medidas, (await T.abrirReferencia(b, tela)).medidas), [], `${tela} com textos trocados`);
        }
    } finally { await a.close(); await b.close(); }
});

comNavegador('AC-01: "todas" grava a imagem e as medidas de cada tela; AC-02 e AC-06: sai 1 com diferença e 0 só com exceções', async t => {
    const r = await rodar(t, ['todas'], { navegador: emprestado, dashboard: undefined });
    assert.deepEqual(r.arquivos, ['busca.json', 'busca.png', 'decisao.json', 'decisao.png', 'gates.json', 'gates.png', 'inicio.json', 'inicio.png', 'run.json', 'run.png', 'runs.json', 'runs.png']);
    assert.match(r.texto, /versão \d+-\w+/);
    const excecoes = [];
    for (const tela of Object.keys(T.TELAS)) {
        const j = JSON.parse(fs.readFileSync(path.join(r.saida, `${tela}.json`), 'utf8')), png = fs.readFileSync(path.join(r.saida, `${tela}.png`));
        assert.equal(j.janela.canvas[0], 1440);
        assert.deepEqual(j.janela.codigo, j.janela.canvas, 'as duas na mesma janela');
        assert.equal(png.readUInt32BE(16), 1440 * 2 + 24, 'duas telas lado a lado');
        assert.ok(png.readUInt32BE(20) > j.janela.canvas[1], 'imagem com a altura da referência e o título');
        assert.deepEqual(Object.keys(j.codigo.partes).sort(), Object.keys(T.TELAS[tela].partes).sort(), `${tela}: parte não achada no código`);
        assert.equal(r.texto.split('\n').filter(l => l.startsWith(`${tela} · `)).length, j.diferencas.length + j.deForaDeProposito.length);
        excecoes.push(...[...j.diferencas, ...j.deForaDeProposito].map(d => ({ tela, parte: d.parte, medida: d.medida, canvas: d.canvas, motivo: 'teste' })));
    }
    assert.deepEqual(sobrasDeDashboard(), []);

    // Sem nenhuma exceção, com diferença certa (o canvas tem um fundo que o código não tem).
    const referencias = copiaDasReferencias(t), arq = path.join(referencias, 'run.html');
    fs.writeFileSync(arq, fs.readFileSync(arq, 'utf8').replace('</head>', '<style>[data-parte=menu],[data-parte=menu] *{background:#246!important}</style></head>'));
    const com = await rodar(t, ['run'], { navegador: emprestado, dashboard: undefined, referencias });
    assert.equal(com.codigo, 1);
    assert.match(com.texto, /^run · menu · fundo · canvas: rgb\(34, 68, 102\) · código: rgb\(\d+, \d+, \d+\)$/m);

    // O menu pintado só na referência aparece no lado esquerdo da imagem, e não no direito.
    const pagina = await navegador.newPage();
    try {
        const cor = await pagina.evaluate(async b64 => {
            const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode();
            const c = document.createElement('canvas'); c.width = i.width; c.height = i.height;
            const g = c.getContext('2d'); g.drawImage(i, 0, 0);
            return [3, 1440 + 24 + 3].map(x => [...g.getImageData(x, 1000, 1, 1).data].slice(0, 3));
        }, fs.readFileSync(path.join(com.saida, 'run.png')).toString('base64'));
        assert.deepEqual(cor[0], [34, 68, 102]);
        assert.notDeepEqual(cor[1], [34, 68, 102]);
    } finally { await pagina.close(); }

    const quietas = copiaDasReferencias(t);
    fs.writeFileSync(path.join(quietas, 'excecoes.json'), JSON.stringify([...excecoes, { tela: 'run', parte: 'menu', medida: 'presença', motivo: 'velha' }]));
    const sem = await rodar(t, ['todas'], { navegador: emprestado, dashboard: undefined, referencias: quietas });
    assert.equal(sem.codigo, 0, sem.texto);
    if (excecoes.length) assert.match(sem.texto, /de fora de propósito: teste/);
    assert.match(sem.texto, /aviso: a exceção run · menu · presença não corresponde/);
});

test('AC-03: se a comparação falha com o dashboard no ar, ele é encerrado e a saída é 2', async t => {
    let url = '';
    const r = await rodar(t, ['run'], {
        navegador: async () => ({ newContext: async () => { throw new Error('quebrou no meio'); }, close: async () => {} }),
        dashboard: async () => { const d = await T.subirDashboard(); url = d.url; return d; },
    });
    assert.equal(r.codigo, 2);
    assert.match(r.texto, /quebrou no meio/);
    assert.deepEqual(r.arquivos, []);
    await assert.rejects(fetch(`${url}/api/runs`));
    assert.deepEqual(sobrasDeDashboard(), []);
});

test('AC-03: interrompido no meio, o script não deixa dashboard nem pasta para trás', async () => {
    const filho = spawn(process.execPath, ['-e', `const T = require(${JSON.stringify(path.join(__dirname, 'comparar-telas.js'))});
        process.on('SIGTERM', () => process.exit(143));
        T.subirDashboard().then(d => { console.log(d.url); setInterval(() => {}, 1000); });`], { stdio: ['ignore', 'pipe', 'inherit'] });
    const url = String(await new Promise(r => { filho.stdout.once('data', r); })).trim();
    assert.equal(sobrasDeDashboard().length, 1);
    const fim = new Promise(r => { filho.once('exit', r); });
    filho.kill('SIGTERM');
    assert.equal(await fim, 143);
    await assert.rejects(fetch(url));
    assert.deepEqual(sobrasDeDashboard(), []);
});

comNavegador('AC-02: referência sem alguma das partes sai 2, e não 0', async t => {
    for (const estraga of [h => h.replace(/data-parte="[^"]+"/g, ''), h => h.replace('data-parte="terminal"', '')]) {
        const referencias = copiaDasReferencias(t), arq = path.join(referencias, 'run.html');
        fs.writeFileSync(arq, estraga(fs.readFileSync(arq, 'utf8')));
        const r = await rodar(t, ['run'], { navegador: emprestado, dashboard: undefined, referencias });
        assert.equal(r.codigo, 2);
        assert.match(r.texto, /a referência de run não tem .*terminal/);
        assert.deepEqual(r.arquivos, []);
    }
});

test('AC-07: pela linha de comando, tela desconhecida sai 2', () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'comparar-telas.js'), 'inexistente'], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stdout, /tela desconhecida/);
});
