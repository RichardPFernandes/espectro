// node --test test-level.test.js
// Nível do teste (PRISMA_TEST_LEVEL): do arquivo do /test à pirâmide do modal, por finalize e rota de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const S = require('./public/flow-stage-model.js');
const { createDashboard } = require('./server');

test('os três níveis chegam à pirâmide com a contagem certa', async t => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'test-level-')), runsDir = path.join(repo, 'memory', 'runs');
    const id = '4390-niveis', dir = path.join(runsDir, id), spec = path.join(repo, 'memory', 'spec', '4390-spec.md');
    t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(path.dirname(spec), { recursive: true });
    fs.writeFileSync(spec, '# X\n\n## Critérios de Aceite\n- AC-01: Filtra o resumo\n- AC-02: Mantém o filtro\n');
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ task_id: id, status: 'in_progress', node: 'verify', spec_path: 'memory/spec/4390-spec.md', ac_ids: ['AC-01', 'AC-02'] }));
    const e = (name, over) => ({ description: `T#${name}`, type: 'automated-test', result: 'PASS', artifact: 'r.xml', ...over });
    fs.writeFileSync(path.join(dir, 'acceptance-evidence.json'), JSON.stringify({ coverage: {
        'AC-01': { status: 'PASS', evidence: [e('soma', { level: 'unit' }), e('filtra', { level: 'unit' }), e('rota', { type: 'integration-test', level: 'integration' }), e('duvida')] },
        'AC-02': { status: 'PASS', evidence: [e('soma', { level: 'unit' }), e('tela', { type: 'regression-test', level: 'e2e' }), e('errado', { level: 'banana' })] },
    } }));
    execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'lib', 'acceptance-evidence.js'), 'finalize', dir], { env: { ...process.env, PRISMA_TEST_LEVEL: 'on' }, stdio: 'ignore' });
    const dash = createDashboard({ memoryDir: runsDir, env: { ...process.env, PRISMA_RUN_FLOW: 'on' } });
    t.after(() => dash.close());
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r));
    await dash.ready;
    const res = await fetch(`http://localhost:${dash.server.address().port}/api/runs/${id}/acceptance`);
    assert.equal(res.status, 200);
    const p = S.pyramid(S.tests(await res.json())), by = Object.fromEntries(p.levels.map(l => [l.id, l.total]));
    assert.deepEqual([by, p.none.total, p.total], [{ e2e: 1, integration: 1, unit: 2 }, 2, 6]);
});
