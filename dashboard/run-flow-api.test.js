// node --test run-flow-api.test.js
// GET /api/run-flow e /api/runs/:taskId/acceptance: atrás de PRISMA_RUN_FLOW (padrão desligada), só leitura.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(process.env.CLAUDE_JOB_DIR ? path.join(process.env.CLAUDE_JOB_DIR, 'tmp') : os.tmpdir(), 'run-flow-api-'));
const mainRuns = path.join(tmp, 'app-back', 'memory', 'runs');
const specDir = path.join(tmp, 'app-back', 'memory', 'spec');
const TASK = '4100-desconto';
fs.mkdirSync(path.join(mainRuns, TASK), { recursive: true });
fs.mkdirSync(path.join(mainRuns, '4101-sem-prova'), { recursive: true });
fs.mkdirSync(specDir, { recursive: true });
for (const id of [TASK, '4101-sem-prova']) fs.writeFileSync(path.join(mainRuns, id, 'state.json'), JSON.stringify({ task_id: id, status: 'running', node: 'verify' }));
for (const id of ['4100', '4101']) {
    fs.writeFileSync(path.join(specDir, `${id}-spec.md`), '# X\n\n## Critérios de aceite\n- [ ] AC-1: Aplicar a faixa\n- [ ] AC-2: Mostrar no carrinho\n- [ ] AC-3: Regra antiga (removido em 2026-12-01 por SC-1)\n');
}
fs.writeFileSync(path.join(mainRuns, TASK, 'acceptance-evidence.json'), JSON.stringify({
    generated_at: '2026-12-24T12:00:00Z', validity: { status: 'STALE' },
    coverage: { 'AC-1': { status: 'PASS', evidence: [{ description: 'usa token=segredo-que-nao-vaza', type: 'unit_test', result: 'PASS', path: '/home/x' }] } },
}));

process.env.BITBUCKET_API_TOKEN = 'segredo-que-nao-vaza';
const { createDashboard } = require('./server');
function start(flag, shell = '') {
    const dash = createDashboard({ memoryDir: mainRuns, env: { ...process.env, PRISMA_RUN_FLOW: flag, PRISMA_NEW_SHELL: shell } });
    return new Promise(r => dash.server.listen(0, '127.0.0.1', async () => { await dash.ready; r({ dash, base: `http://localhost:${dash.server.address().port}` }); }));
}
let off, on;
test.before(async () => { off = await start(''); on = await start('on'); });
test.after(() => { off.dash.close(); on.dash.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('flag desligada: a página recebe enabled:false sem 4xx e os critérios respondem 404', async () => {
    const flag = await fetch(`${off.base}/api/run-flow`);
    assert.equal(flag.status, 200);
    assert.deepEqual(await flag.json(), { enabled: false, shell: true });
    assert.equal((await fetch(`${off.base}/api/runs/${TASK}/acceptance`)).status, 404);
});

test('flag ligada: texto dos critérios ativos com o resultado do /test, sem segredo nem caminho', async () => {
    assert.deepEqual(await (await fetch(`${on.base}/api/run-flow`)).json(), { enabled: true, shell: true });
    const res = await fetch(`${on.base}/api/runs/${TASK}/acceptance`);
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.doesNotMatch(raw, /segredo-que-nao-vaza|\/home\/x/);
    const body = JSON.parse(raw);
    assert.equal(body.stale, true);
    assert.deepEqual(body.acs.map(a => [a.id, a.text, a.status, a.evidence.length]), [['AC-1', 'Aplicar a faixa', 'PASS', 1], ['AC-2', 'Mostrar no carrinho', null, 0]]);
});

test('moldura: ligada sem configurar nada; só PRISMA_NEW_SHELL=off volta à antiga', async t => {
    const old = await start('', 'off');
    t.after(() => old.dash.close());
    assert.deepEqual(await (await fetch(`${old.base}/api/run-flow`)).json(), { enabled: false, shell: false });
});

test('sem a matriz do /test, status null: a tela diz "sem prova ainda"', async () => {
    const body = await (await fetch(`${on.base}/api/runs/4101-sem-prova/acceptance`)).json();
    assert.deepEqual(body.acs.map(a => a.status), [null, null]);
    assert.equal(body.generatedAt, null);
    assert.equal((await fetch(`${on.base}/api/runs/nao-existe/acceptance`)).status, 404);
});

// ---------------------------------------------------------------- modal das etapas
const { writeRuns } = require('../scripts/lib/flow-stage-fixture');
test('modal: plano, versões e provas respondem só com a flag, sem caminho da máquina e sem gravar nada', async t => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-stage-'));
    const { runs } = writeRuns(repo);
    const boot = flag => new Promise(r => { const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: flag } }); dash.server.listen(0, '127.0.0.1', async () => { await dash.ready; r({ dash, base: `http://localhost:${dash.server.address().port}` }); }); });
    const closed = await boot(''), open = await boot('on');
    t.after(() => { closed.dash.close(); open.dash.close(); fs.rmSync(repo, { recursive: true, force: true }); });
    const snapshot = () => fs.readdirSync(repo, { recursive: true }).map(f => [f, fs.statSync(path.join(repo, f)).mtimeMs]).sort();
    const before = snapshot(), url = tail => `/api/runs/4300-filtro/${tail}`, read = async (tail, id = '4300-filtro') => (await fetch(`${open.base}/api/runs/${id}/${tail}`)).json();
    for (const tail of ['plan', 'spec-versions', 'acceptance']) {
        assert.equal((await fetch(closed.base + url(tail))).status, 404, tail);
        const res = await fetch(open.base + url(tail));
        assert.equal(res.status, 200, tail);
        assert.doesNotMatch(await res.text(), /\/home\/|\/tmp\//, tail);
    }
    const plan = await read('plan');
    assert.deepEqual([plan.steps.length, plan.total, plan.items.length, plan.samePlan], [3, 100, 5, true]);
    assert.deepEqual(plan.steps[2].files, ['src/orders/url-state.ts', 'src/orders/OrdersList.tsx']);
    assert.equal((await read('plan', '4301-plano-fraco')).items, null); // a nota é de outro texto
    const spec = await read('spec-versions');
    assert.deepEqual(spec.versions.map(v => v.acs), [{ 'AC-01': 'entrou', 'AC-02': 'entrou' }, { 'AC-01': 'igual', 'AC-02': 'mudou', 'AC-03': 'entrou' }]);
    assert.deepEqual((await read('spec-versions', '4303-comecou')).versions, []); // sem histórico não é erro
    const ac = (await read('acceptance')).acs;
    assert.deepEqual([ac[0].evidence[1].test, ac[0].evidence[1].artifact, ac[0].evidence[1].level], ['GET /orders?status=enviado devolve só os enviados', 'reports/junit/api.xml', null]);
    assert.deepEqual(snapshot(), before);
});

test('modal: arquivo ilegível vira motivo na tela, não "sem dado"', async t => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-stage-bad-'));
    const { runs } = writeRuns(repo);
    fs.writeFileSync(path.join(repo, 'memory', 'spec', '4300-spec-changelog.json'), '{ quebrado');
    fs.writeFileSync(path.join(runs, '4300-filtro', 'acceptance-evidence.json'), '{ quebrado');
    const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: 'on' } });
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r)); await dash.ready;
    t.after(() => { dash.close(); fs.rmSync(repo, { recursive: true, force: true }); });
    const get = tail => fetch(`http://localhost:${dash.server.address().port}/api/runs/4300-filtro/${tail}`);
    const res = await get('spec-versions');
    assert.equal(res.status, 500);
    assert.match((await res.json()).error, /ilegível/);
    assert.equal((await (await get('acceptance')).json()).unreadable, true);
});

test('modal: caminho da máquina não sai por nenhuma das formas em que o agente escreve', async t => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-stage-abs-'));
    const { runs } = writeRuns(repo), dir = path.join(runs, '4300-filtro');
    fs.writeFileSync(path.join(dir, 'plan.md'), '# Plano\n\n1. Criar o filtro\n   Arquivo: /home/dev/segredo/src/filter.ts\n   Critério: AC-01\n   Verificação: log:/home/dev/segredo/out.txt\n2. Ler os dados\n   Arquivo: file:///home/dev/segredo/src/a.ts, C:\\Users\\dev\\segredo\\src\\b.ts, ./data/seed/users/b.json,/home/dev/segredo/src/f.ts;/obra-x/src/z.ts\n   Critério: AC-01\n   Verificação: GET /data/orders/1/items e /Users/dev Silva/segredo/log.txt\n');
    const file = path.join(dir, 'acceptance-evidence.json'), matrix = JSON.parse(fs.readFileSync(file, 'utf8')), one = Object.values(matrix.coverage)[0];
    one.justification = `ver ${repo}/x.txt`; one.evidence[0].description = 'file:///home/dev/segredo/a.log e /data/dev/segredo/b.log';
    one.evidence[0].test = 'GET /orders/data devolve https://x.dev/home/a';
    fs.writeFileSync(file, JSON.stringify(matrix));
    const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: 'on' } });
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r)); await dash.ready;
    t.after(() => { dash.close(); fs.rmSync(repo, { recursive: true, force: true }); });
    const read = async tail => (await fetch(`http://localhost:${dash.server.address().port}/api/runs/4300-filtro/${tail}`)).text();
    for (const tail of ['plan', 'acceptance']) { const text = await read(tail); assert.doesNotMatch(text, /dev[\\/]+segredo|dev Silva/); assert.ok(!text.includes(repo), tail); }
    const plan = JSON.parse(await read('plan')).steps;
    assert.deepEqual(plan[1].files, ['…/src/a.ts', '…/src/b.ts', 'data/seed/users/b.json', '…/src/f.ts', '…/src/z.ts']);
    assert.equal(plan[1].check, 'GET /data/orders/1/items e …/segredo/log.txt');
    assert.match(await read('acceptance'), /GET \/orders\/data devolve https:\/\/x\.dev\/home\/a/); // rota e endereço não são caminho da máquina
});

test('modal: correção no texto sem versão nova não vira mudança da versão seguinte', async t => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-stage-rebase-'));
    const { runs } = writeRuns(repo), file = path.join(repo, 'memory', 'spec', '4300-spec-changelog.json'), log = JSON.parse(fs.readFileSync(file, 'utf8'));
    log.rebaselines = [{ version: 1, hash: 'x', fingerprint: { acs: { ...log.versions[0].fingerprint.acs, 'AC-02': log.versions[1].fingerprint.acs['AC-02'] } } }];
    fs.writeFileSync(file, JSON.stringify(log));
    const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: 'on' } });
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r)); await dash.ready;
    t.after(() => { dash.close(); fs.rmSync(repo, { recursive: true, force: true }); });
    const spec = await (await fetch(`http://localhost:${dash.server.address().port}/api/runs/4300-filtro/spec-versions`)).json();
    assert.deepEqual(spec.versions[1].acs, { 'AC-01': 'igual', 'AC-02': 'igual', 'AC-03': 'entrou' });
});

// ---------------------------------------------------------------- Início: tickets parados antes da run
test('tickets parados: spec recusada e pergunta sem resposta, só com a flag; ilegível não derruba os outros', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-pending-')), runs = path.join(dir, 'memory', 'runs');
    fs.mkdirSync(path.join(runs, '4174-com-run'), { recursive: true });
    const put = (name, v) => fs.writeFileSync(path.join(runs, name), typeof v === 'string' ? v : JSON.stringify(v));
    const invalid = { status: 'spec-invalid', errors: [{ code: 'MISSING_SECTION', section: '## Critérios de aceite' }, { code: 'CODIGO_NOVO' }] };
    put('4170-spec-gate.json', { ...invalid, subject: 'Exportar /home/ana/x segredo-que-nao-vaza' }); put('4170-spec-gate.notified.json', { notified_at: '2026-12-24T10:00:00.000Z' });
    put('4171-pretask-question.md', '## Pergunta\nQual tela recebe o aviso? Ver /home/dev/x/a.ts e ' + dir + '/src/b.ts\n\n## Resposta\n');
    put('4172-spec-gate.json', '{ quebrado');
    put('4173-pretask-question.md', '## Pergunta\nJá respondida?\n\n## Resposta\nSim\n');
    put('4174-spec-gate.json', invalid); put('4174-com-run/state.json', { task_id: '4174-com-run', status: 'running', node: 'plan', redmine_ticket: { id: 4174 } });
    put('4175-spec-gate.json', { ...invalid, accepted_at: '2026-12-24T11:00:00.000Z' });
    put('4176-spec-gate.json', { status: 'approved' });
    fs.mkdirSync(path.join(runs, '4177-quebrada')); put('4177-quebrada/state.json', '{ quebrado');
    const boot = flag => new Promise(r => { const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: flag, REDMINE_URL: '', REDMINE_API_KEY: '' } }); dash.server.listen(0, '127.0.0.1', async () => { await dash.ready; r({ dash, base: `http://localhost:${dash.server.address().port}` }); }); });
    const closed = await boot(''), open = await boot('on');
    t.after(() => { closed.dash.close(); open.dash.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    assert.equal((await fetch(`${closed.base}/api/pending-tickets`)).status, 404);
    const before = fs.readdirSync(runs).sort(), raw = await (await fetch(`${open.base}/api/pending-tickets`)).text(), body = JSON.parse(raw);
    assert.doesNotMatch(raw, /segredo-que-nao-vaza|\/home\/|run-flow-pending-/);
    assert.deepEqual(body.unreadable, [4172]);
    const all = await (await fetch(`${open.base}/api/runs`)).json();
    assert.deepEqual((all.runs || all).filter(r => r.stateUnreadable).map(r => r.taskId), ['4177-quebrada']);
    assert.deepEqual(body.tickets.map(x => [x.ticketId, x.kind, x.since]).sort(), [[4170, 'spec', '2026-12-24T10:00:00.000Z'], [4171, 'question', null]]);
    assert.deepEqual(body.tickets.find(x => x.ticketId === 4170).missing, ['falta a parte “Critérios de aceite”', 'um ponto da spec não passou na conferência']);
    assert.equal(body.tickets.find(x => x.ticketId === 4171).file, 'memory/runs/4171-pretask-question.md');
    assert.deepEqual(fs.readdirSync(runs).sort(), before);
    // Aviso de antes do arquivo é de outra pergunta; o de depois vale.
    const asked = async at => { put('4171-pretask-question.notified.json', { notified_at: at }); return (await (await fetch(`${open.base}/api/pending-tickets`)).json()).tickets.find(x => x.ticketId === 4171).since; };
    const later = new Date(Date.now() + 60000).toISOString();
    assert.deepEqual([await asked('2020-01-01T00:00:00.000Z'), await asked(later)], [null, later]);
    put('4171-pretask-question.md', '## Pergunta\nQual?\n\n## Resposta\nA do carrinho\n');
    assert.deepEqual((await (await fetch(`${open.base}/api/pending-tickets`)).json()).tickets.map(x => x.ticketId), [4170]);
});

test('tickets parados: com o Redmine fora do ar, a rota diz quantos ficaram sem conferir e de quando é a leitura', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-flow-redmine-')), runs = path.join(dir, 'memory', 'runs');
    fs.mkdirSync(runs, { recursive: true });
    fs.writeFileSync(path.join(runs, '4170-pretask-question.md'), '## Pergunta\nQual?\n\n## Resposta\n');
    // Porta 9 não responde.
    const dash = createDashboard({ memoryDir: runs, env: { ...process.env, PRISMA_RUN_FLOW: 'on', REDMINE_URL: 'http://127.0.0.1:9', REDMINE_API_KEY: 'x' } });
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r)); await dash.ready;
    t.after(() => { dash.close(); fs.rmSync(dir, { recursive: true, force: true }); });
    const body = await (await fetch(`http://localhost:${dash.server.address().port}/api/pending-tickets`)).json();
    assert.deepEqual([body.tickets.map(x => x.ticketId), body.unchecked], [[4170], { tickets: 1, oldest: null }]);
});
