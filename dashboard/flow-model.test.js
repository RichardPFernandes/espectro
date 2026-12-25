// node --test flow-model.test.js
// Contas das telas Run, Decisão e Gates (public/flow-model.js): espera por portão, trilha, critérios
// e a pergunta de cada parada. O que não foi gravado volta null, nunca zero.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./public/flow-model.js');
const Clock = require('./public/node-clock.js');
const { NODES } = require('./server');

const NOW = Date.parse('2026-12-24T12:00:00Z');
const MIN = 60000;
const at = min => new Date(NOW - min * MIN).toISOString();
const run = (state = {}, over = {}) => ({ taskId: '4100-x', status: 'running', kind: 'active', node: 'implement', updatedAt: at(1), ...over, state: { history: ['fetch_ticket', 'plan'], events: [], ...state } });
const wait = (status, state = {}, over = {}) => run({ status, ...state }, { status: 'needs_human_review', ...over });

test('estações seguem a ordem do grafo do dashboard', () => {
    assert.deepEqual(M.STATIONS.map(s => s.node), NODES);
    assert.ok(Clock); // flow.js usa o mesmo relógio do detalhe
});

test('waits: abre no evento da parada e fecha na resposta; parada em aberto conta até agora', () => {
    const r = wait('spec-change-pending-approval', { spec_change_pending: { timestamp: at(4) }, events: [
        { ts: at(60), type: 'plan_escalation' }, { ts: at(48), type: 'node_start', node: 'implement' }, { ts: at(4), type: 'spec_change_proposed' }] });
    assert.deepEqual(M.waits(r, NOW).map(w => [w.gate, w.to == null, w.ms / MIN]), [['plan', false, 12], ['spec-change', true, 4]]);
    assert.equal(M.waitingNow(r, NOW).ms, 4 * MIN);
});

test('waits: parada sem fim gravado fica sem medição e não entra na soma', () => {
    const r = run({ status: 'running', events: [{ ts: at(30), type: 'churn_escalation' }] });
    const [w] = M.waits(r, NOW);
    assert.equal(w.ms, null);
    assert.equal(w.unknownEnd, true);
    assert.equal(M.waitingNow(r, NOW), null);
    const t = M.yourTime([r], NOW);
    assert.equal(t.total, null);
    assert.equal(t.stops, 1);
});

test('waits: rejeitar a mudança de spec fecha a parada e abre outra', () => {
    const r = wait('spec-change-rejected', { spec_change_rejected: { rejected_at: at(5) }, events: [{ ts: at(20), type: 'spec_change_proposed' }, { ts: at(5), type: 'spec_change_rejected' }] });
    assert.deepEqual(M.waits(r, NOW).map(w => [w.to == null, w.ms / MIN]), [[false, 15], [true, 5]]);
});

test('yourTime: soma só a parte dentro dos 7 dias; mediana só das paradas respondidas', () => {
    const day = 24 * 60;
    const a = run({ events: [{ ts: at(8 * day), type: 'plan_escalation' }, { ts: at(6.5 * day), type: 'node_start' }] });
    const b = run({ events: [{ ts: at(100), type: 'plan_escalation' }, { ts: at(90), type: 'node_start' }] });
    const t = M.yourTime([a, b], NOW);
    const plan = t.rows.find(x => x.gate.id === 'plan');
    assert.equal(plan.total, (0.5 * day + 10) * MIN);
    assert.equal(plan.median, 10 * MIN); // a que começou antes da janela não entra
    assert.equal(t.rows.find(x => x.gate.id === 'sql').median, null);
    assert.equal(t.slowest.gate.id, 'plan');
});

test('queue: quem espera há mais tempo vem primeiro; run em andamento fica fora', () => {
    const old = wait('blocked', { light: { question: { asked_at: at(90) } } }, { taskId: 'old' });
    const recent = wait('blocked', { light: { question: { asked_at: at(3) } } }, { taskId: 'recent' });
    assert.deepEqual(M.queue([recent, run(), old], NOW).map(x => x.run.taskId), ['old', 'recent']);
});

test('trail: parada entre etapas não marca a etapa seguinte; Run Leve pula Plano e Revisão', () => {
    const plan = M.trail(wait('plan-escalation', {}, { node: 'plan' }));
    assert.equal(plan.stopped.id, 'plan');
    assert.deepEqual(plan.stations.map(s => s.state), ['done', 'done', 'next', 'next', 'next', 'next', 'next']);
    const light = M.trail(run({ light: { started_at: at(9) } }));
    assert.deepEqual(light.stations.map(s => s.state), ['done', 'skipped', 'now', 'skipped', 'next', 'next', 'next']);
    assert.equal(light.gates.find(g => g.id === 'plan').state, 'skipped');
});

test('trail: G-Merge só passa com o PR mesclado e para com o PR aberto', () => {
    const merge = r => M.trail(r).gates.find(g => g.id === 'merge').state;
    const done = (state, over) => run(state, { status: 'committed', node: 'commit', ...over });
    assert.equal(merge(done({}, { pr_url: 'https://x/1' })), 'stopped');
    assert.equal(merge(done({ status: 'fully_merged' })), 'passed');
    assert.equal(merge(done({ status: 'handed_back_qa' })), 'skipped');
    assert.equal(merge(done({})), 'armed');
    assert.equal(merge(done({ pull_request: { app: { url: 'https://x/1', status: 'DECLINED' } } })), 'declined');
});

test('gateValue: usa o valor gravado na run e diz quando é o padrão', () => {
    assert.deepEqual(M.gateValue(M.gateById('plan'), run({ planScore: 81.6, planScoreThreshold: 70 })), { text: 'mínimo 70 de 100', now: 'esta run tirou 82' });
    assert.match(M.gateValue(M.gateById('plan'), run()).text, /60 de 100 \(padrão\)/);
});

test('criteria: sem a matriz do /test nada é "medido"', () => {
    assert.deepEqual(M.criteria({ acs: [{ id: 'AC-1', status: null, evidence: [] }] }), { total: 1, proved: 0, failed: 0, measured: false, stale: false, tests: 0, testsPassed: 0 });
    const c = M.criteria({ acs: [{ status: 'PASS', evidence: [{ type: 'unit_test', result: 'PASS' }] }, { status: 'FAIL', evidence: [{ type: 'unit_test', result: 'FAIL' }] }] });
    assert.deepEqual([c.proved, c.failed, c.tests, c.testsPassed], [1, 1, 2, 1]);
});

test('decision: mudança de spec oferece aprovar ou manter, sem opção recomendada', () => {
    const d = M.decision(wait('spec-change-pending-approval', { spec_change_pending: { ac_affected: ['AC-3'], posted_at: at(1), proposed_behavior: 'Vale o maior', previous_behavior: 'Somam' } }));
    assert.equal(d.question, 'A regra do AC-3 muda ou fica como está?');
    assert.deepEqual(d.options.map(o => [o.action, o.text]), [['approve', 'Vale o maior'], ['reject', 'Somam']]);
    assert.doesNotMatch(JSON.stringify(d), /recomend/i);
    assert.equal(M.decision(wait('spec-change-pending-approval', { spec_change_pending: {} })).published, false);
});

test('decision: pergunta da Run Leve vira cartões; depois de respondida, resposta livre', () => {
    const light = { question: { text: 'Quanto vale?', options: ['15 minutos', 'x'.repeat(90)], asked_at: at(9) } };
    const d = M.decision(wait('blocked', { light }));
    assert.equal(d.question, 'Quanto vale?');
    assert.deepEqual(d.options.map(o => [o.title, o.text.length]), [['15 minutos', 0], ['Opção 2', 90]]);
    assert.equal(M.messageFor(d.options[0], ' no fuso local '), '15 minutos\n\nno fuso local');
    assert.equal(M.decision(wait('blocked', { light, unblocked: { at: at(2) } })).mode, 'write');
});

test('decision: toda parada que o dashboard não responde diz onde responder', () => {
    for (const status of ['plan-escalation', 'spec-invalid', 'spec-drift', 'interrupted', 'needs_human_review']) {
        const d = M.decision(wait(status));
        assert.equal(d.mode, 'outside', status);
        assert.ok(d.steps.length, status);
        assert.equal(d.options.length, 0, status);
    }
    assert.equal(M.decision(run()), null);
});

test('dur: minutos, horas e dias', () => {
    assert.deepEqual([null, 20000, 5 * MIN, 95 * MIN, 120 * MIN, 50 * 60 * MIN].map(M.dur), [null, 'menos de 1 min', '5 min', '1 h 35 min', '2 h', '2 d 2 h']);
});

test('paradas de sessão: contam como espera, mesmo com PR ou com o resumo dizendo "pending"', () => {
    const limit = run({ status: 'session_limit', interrupted_at: at(8), resume_count: 1 }, { status: 'needs_human_review', kind: 'has_pr' });
    assert.equal(M.isWaiting(limit), true);
    assert.deepEqual(M.waits(limit, NOW).map(w => [w.gate, w.ms / MIN]), [['session', 8]]);
    assert.equal(M.trail(limit).stopped.id, 'session');
    assert.equal(M.decision(limit).options[0].action, 'resume');
    const resumed = run({ status: 'running', interrupted_at: at(30), resumed_at: at(20) });
    assert.deepEqual(M.waits(resumed, NOW).map(w => w.ms / MIN), [10]);
    const corrupted = run({ status: 'state_corrupted' }, { status: 'pending' });
    assert.equal(M.isWaiting(corrupted), true);
    assert.match(M.decision(corrupted).steps.join(' '), /state_error/);
});

test('decision: sem botão que sempre falha (3 retomadas usadas, ticket barrado antes da run)', () => {
    const limit = M.decision(wait('session_limit', { resume_count: 3 }));
    assert.deepEqual([limit.mode, limit.options.length], ['outside', 0]);
    const pre = M.decision(wait('blocked', { routing_admission_blocked: { cause: 'MODELO_INVALIDO', detail: 'sem rota' } }, { pretask: true, node: 'fetch_ticket' }));
    assert.equal(pre.mode, 'outside');
    assert.equal(pre.why, 'MODELO_INVALIDO: sem rota');
    assert.match(M.decision(wait('plan-escalation')).steps.join(' '), /plan\.md/);
});

test('yourTime: portão que não grava a abertura fica sem medição, não com zero paradas', () => {
    const t = M.yourTime([run()], NOW);
    assert.equal(t.rows.find(x => x.gate.id === 'spec').stops, null);
    assert.equal(t.rows.find(x => x.gate.id === 'plan').stops, 0);
});

test('waits: PRs irmãos divergentes em run entregue não são parada', () => {
    const r = run({ status: 'committed', events: [{ ts: at(9), type: 'escalation', node: 'commit', detail: 'PR inconsistência cross-repo: a MERGED mas b DECLINED' }] }, { status: 'committed' });
    assert.deepEqual(M.waits(r, NOW), []);
});

test('previewRun: a mais recente que roda ou espera; trail(null) é o caminho sem marcas', () => {
    const run = (taskId, status, at, state = {}, kind = 'active') => ({ taskId, status, kind, updatedAt: `2026-12-24T${at}:00Z`, state: { status, ...state } });
    const list = [run('a', 'running', '10:00'), run('b', 'needs_human_review', '11:00', { status: 'blocked' }), run('c', 'committed', '12:00', {}, 'completed'), run('d', 'pending', '13:00')];
    assert.equal(M.previewRun(list).taskId, 'b');
    assert.equal(M.previewRun([list[2], list[3]]), null);
    assert.equal(M.previewRun([]), null);
    const t = M.trail(null);
    assert.deepEqual([t.stations.length, t.gates.length, t.stopped], [7, M.GATES.length, null]);
    assert.ok(t.stations.every(s => s.state === 'next') && t.gates.every(g => g.state === 'armed'));
});
