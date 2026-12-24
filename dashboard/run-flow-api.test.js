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
