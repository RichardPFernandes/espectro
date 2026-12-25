// node --test home-model.test.js
// Contas da tela Início (public/home-model.js): fila, runs andando, custo de hoje e últimos fatos.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./public/home-model.js');
const F = require('./public/flow-model.js');
const { exitEvents } = require('../scripts/lib/node-events');

const NOW = new Date(2026, 11, 24, 15, 0, 0).getTime(), MIN = 60000, HOUR = 60 * MIN;
const iso = ago => new Date(NOW - ago).toISOString();
const ended = (node, ago) => ({ type: 'node_end', node, agent: 'claude', exit_code: 0, ts: iso(ago), detail: `Nó ${node} concluído` });
const PR = 'https://bitbucket.org/time/api/pull-requests/7';
const run = (taskId, over = {}, state = {}) => ({ taskId, ticketId: Number.parseInt(taskId, 10), status: 'running', node: 'implement', updatedAt: iso(5 * MIN), ...over, state: { task_id: taskId, node: 'implement', status: 'in_progress', history: ['fetch_ticket', 'plan'], events: [], ...state } });
const delivered = (taskId, pr, over = {}, state = {}) => run(taskId, { status: 'committed', node: 'commit', ...over }, { status: 'committed', node: 'commit', pull_request: pr, events: [ended('commit', 5 * HOUR)], ...state });
const stopped = run('4100-desconto', { status: 'awaiting_approval' }, { status: 'spec-change-pending-approval', spec_change_pending: { id: 'SC-1', timestamp: iso(2 * HOUR), posted_at: iso(2 * HOUR), ac_affected: ['AC-3'], rationale: 'A política diz que vale só o maior desconto.', proposed_behavior: 'Vale o maior', previous_behavior: 'Somam' } });
const refused = { qaRejected: true, qaCycles: { main: null, cycles: [], pending: { note: 'O aviso continua aparecendo.', rejected_at: iso(7 * HOUR) } } };
const pending = [{ ticketId: 4170, subject: 'Exportar em CSV', kind: 'spec', since: iso(3 * HOUR), question: null, missing: ['falta a parte “Critérios de aceite”'], file: null },
    { ticketId: 4171, subject: null, kind: 'question', since: null, question: 'Qual tela recebe o aviso?', missing: [], file: 'memory/runs/4171-pretask-question.md' }];
const queue = (runs, p = [], o = {}) => H.queue(runs, p, { now: NOW, ...o }).items;
const shape = items => items.map(x => [x.kind, x.key]);

test('fila: todos os tipos, o que espera há mais tempo primeiro e sem hora no fim', () => {
    const items = queue([
        stopped, run('4110-falhou', { status: 'failed', updatedAt: iso(HOUR) }, { status: 'failed' }),
        delivered('4080-login', { web: { url: PR, status: 'OPEN', opened_at: iso(26 * HOUR) } }, { archived: true }),
        delivered('4075-comissao', { api: { url: PR, status: 'DECLINED', last_checked_at: iso(20 * MIN) } }),
        delivered('4060-frete', { api: { url: PR, status: 'OPEN', opened_at: iso(9 * HOUR) } }, refused),
        run('4130-pix'),
    ], pending);
    assert.deepEqual(shape(items), [['pr', 't4080'], ['qa', 't4060'], ['ticket', 't4170'], ['decision', 't4100'], ['failure', 't4110'], ['declined', 't4075'], ['ticket', 't4171']]);
    assert.equal(items[1].since, NOW - 7 * HOUR); // recusa vale sobre o PR aberto, com a hora da recusa
    assert.equal(items[5].since, null);
    assert.equal(items[5].seenAt, NOW - 20 * MIN);
    for (const x of items) assert.ok(x.question && x.reason, `${x.kind} sem texto`);
});

test('fila: um item por ticket, sem as respondidas, e ticket com run no lugar não repete a pendência antiga', () => {
    assert.deepEqual(shape(queue([delivered('4060-frete', { api: { url: PR, status: 'OPEN' } }, refused), delivered('4060-frete-antiga', { api: { url: PR, status: 'OPEN' } }, { archived: true })])), [['qa', 't4060']]);
    assert.deepEqual(queue([stopped], [], { skip: r => r === stopped }), []);
    assert.deepEqual(queue([run('4170-exportar')], pending.slice(0, 1)), []);
});

test('fila: PR mesclado, recusa já em correção e run arquivada no portão ficam fora; correção barrada fica dentro', () => {
    assert.deepEqual(queue([delivered('4080-a', { api: { url: PR, status: 'MERGED' } })]), []);
    assert.deepEqual(queue([delivered('4060-a', { api: { url: PR, status: 'MERGED' } }, { ...refused, qaRetryPending: true })]), []);
    assert.deepEqual(queue([{ ...stopped, archived: true }]), []);
    const blocked = delivered('4060-a', { api: { url: PR, status: 'MERGED' } }, { ...refused, qaRetryPending: true, qaRetryBlocked: { reason: 'dirty', at: iso(MIN) } });
    assert.deepEqual(shape(queue([blocked])), [['qa', 't4060']]);
    assert.deepEqual(queue([run('4060-a', { qaRejected: true })]), []); // já andando de novo
});

test('PR: um recusado entre vários vira recusa; a hora cai para o fim do commit e depois para updatedAt', () => {
    const two = queue([delivered('4080-a', { api: { url: PR, status: 'DECLINED' }, web: { url: `${PR}1`, status: 'OPEN' } })])[0];
    assert.deepEqual([two.kind, two.url], ['declined', PR]);
    assert.equal(queue([delivered('4080-a', { api: { url: PR } })])[0].since, NOW - 5 * HOUR);
    assert.equal(queue([delivered('4080-a', { api: { url: PR } }, {}, { events: [] })])[0].since, NOW - 5 * MIN);
    assert.equal(queue([delivered('4080-a', { api: { id: 7, status: 'OPEN', url: 'javascript:alert(1)' } })])[0].url, null);
    assert.equal(queue([delivered('4080-a', null, { pr_url: PR })])[0].url, PR);
    // O PR da tentativa antiga foi recusado, o de agora está aberto.
    assert.equal(queue([delivered('4080-a', { api: { url: PR, status: 'OPEN', previous: [{ url: `${PR}0`, status: 'DECLINED' }] } })])[0].kind, 'pr');
});

test('texto da fila: comando, arquivo, código e nome interno viram a frase da tela', () => {
    for (const bad of ['Rode `npm test`', 'falhou em src/orders/filter.ts', 'max_retries atingido', 'veja /home/x/state.json', 'status: NOT_STARTED', 'rode npm install de novo']) assert.equal(H.plain(bad, 'frase'), 'frase', bad);
    assert.equal(H.plain('\n**Faltam** os testes do AC-3\nresto', 'frase'), 'Faltam os testes do AC-3');
    const blocked = run('4120-filtro', { status: 'needs_human_review', node: 'test' }, { status: 'blocked', node: 'test', blocked_reason: 'rode `mvn test` em /home/x' });
    assert.doesNotMatch(queue([blocked])[0].reason, /mvn|home/);
});

test('espera: âmbar a partir de 1 hora, vermelho a partir de 1 dia, nada sem hora', () => {
    assert.deepEqual([59 * MIN, HOUR, 24 * HOUR - 1, 24 * HOUR].map(a => H.ageTone(NOW - a, NOW)), ['', 'wait', 'wait', 'fail']);
    assert.equal(H.ageTone(null, NOW), '');
});

test('run ilegível sai da fila com o nome, sem derrubar as outras', () => {
    const bad = { taskId: 'ruim', get status() { throw new Error('x'); } };
    const q = H.queue([{ ...stopped }, bad], [], { now: NOW });
    assert.deepEqual([shape(q.items), q.broken], [[['decision', 't4100']], ['ruim']]);
});

test('rodando: etapa em palavras, cor pela metade e por 80% do limite, Revisão antes de Testes', () => {
    const at = (id, used, node = 'implement') => run(id, { node }, { node, status: 'running', node_started_at: iso(used * MIN), node_timeout_ms: 100 * MIN });
    const { list, stalled } = H.running([at('4130-a', 50), at('4131-b', 51), at('4132-c', 81, 'review'), at('4133-d', 101), stopped, delivered('4080-x', { api: { url: PR } })], NOW);
    assert.deepEqual(list.map(x => [x.run.ticketId, x.tone, x.stage]), [[4132, 'fail', 'Revisando o código contra a spec'], [4131, 'wait', 'Escrevendo o código'], [4130, '', 'Escrevendo o código']]);
    assert.deepEqual(stalled.map(r => r.ticketId), [4133]);
    assert.deepEqual(list[0].stations.map(s => s.label), ['Spec', 'Plano', 'Implementação', 'Revisão', 'Testes', 'Verificação', 'Merge']);
    const [idle] = H.running([run('4134-e')], NOW).list;
    assert.deepEqual([idle.stage, idle.elapsed], ['Vai começar: Implementação', null]);
});

test('custo de hoje: só o que terminou hoje, sem contar duas vezes, com aviso de parcial', () => {
    const t = (nodeId, ago, cost) => ({ nodeId, attempt: 1, status: 'success', finishedAt: iso(ago), tokenUsage: cost == null ? null : { cost_usd: cost } });
    const cost = (transcripts, events) => H.costToday([run('4130-a', {}, { transcripts, events })], NOW);
    assert.deepEqual(cost([t('plan', HOUR, 0.5), t('plan', HOUR, 0.5), t('implement', 16 * HOUR, 9)], [ended('fetch_ticket', HOUR), ended('plan', HOUR), ended('implement', 16 * HOUR)]), { kind: 'ok', usd: 0.5, partial: false });
    assert.equal(cost([t('plan', HOUR, 0.5)], [ended('plan', HOUR), ended('implement', MIN)]).partial, true);
    assert.equal(cost([t('plan', HOUR, 0.5), t('review', MIN, null)], [ended('plan', HOUR), ended('review', MIN)]).partial, true);
    assert.equal(cost([], [ended('plan', HOUR)]).kind, 'unmeasured');
    assert.equal(cost([], [ended('plan', 16 * HOUR)]).kind, 'none');
    assert.equal(cost([t('test', HOUR, 0)], [ended('test', HOUR)]).usd, 0);
    // Plano em sessão própria, sem transcrição: a da Implementação não o cobre, com ou sem o registro de custo.
    const ends = [ended('fetch_ticket', 2 * HOUR), ended('plan', 2 * HOUR), ended('implement', HOUR)];
    const own = nodes => H.costToday([run('4130-a', {}, { transcripts: [t('implement', HOUR, 3)], events: ends, cost_tracking: { nodes } })], NOW);
    assert.deepEqual(own({ plan: { cost_usd: 1.92, also_covers: ['fetch_ticket'] }, implement: { cost_usd: 3 } }), { kind: 'ok', usd: 3, partial: true });
    assert.equal(own({ implement: { cost_usd: 3, also_covers: ['fetch_ticket', 'plan'] } }).partial, false);
    assert.equal(cost([t('implement', HOUR, 3)], ends).partial, true);
});

test('fatos: frases dos eventos que o watcher grava, o mais recente primeiro; tipo desconhecido fica fora', () => {
    const real = exitEvents({ nodes: ['test'], agent: 'claude', code: 0, state: { node: 'implement', status: 'in_progress', retries: { test: 1 } }, retriesBefore: 0 }).map(e => ({ ...e, ts: iso(HOUR) }));
    const facts = H.facts([run('4130-a', { qaCycles: refused.qaCycles }, { events: [...real, { type: 'token_probe', node: 'test', ts: iso(1) }, { type: 'node_start', node: 'implement', at: iso(MIN) }], human_inputs: [{ timestamp: iso(2 * MIN), text: 'ok' }], agent_log: [{ nodes: ['plan'], at: iso(2 * HOUR) }, { nodes: ['test'], at: iso(HOUR) }] })]);
    assert.deepEqual(facts.map(f => f.text), ['começou a escrever o código', 'você mandou uma mensagem para o agente', 'terminou os testes', 'a etapa Testes não passou e a run voltou para Implementação', 'terminou o plano', 'o QA recusou a entrega']);
    assert.equal(H.sentence({ type: 'constructor' }), null);
});

test('F.isDone e F.queue seguem iguais: a fila do Início é uma conta à parte', () => {
    const open = delivered('4080-a', { api: { url: PR, status: 'OPEN' } });
    assert.equal(F.isDone(open), true);
    assert.equal(F.queue([open], NOW).length, 0);
});

test('conferência: recusa antiga não passa por atual, commit do watcher não deixa o custo parcial, run ilegível é avisada', () => {
    const again = delivered('4060-a', { api: { url: PR, status: 'OPEN' } }, { archived: true, qaRejected: true, qaCycles: { main: null, cycles: [{}], pending: null } }, { qa_rejection: { note: 'Motivo antigo', rejected_at: iso(200 * HOUR) } });
    const [item] = queue([again]);
    assert.deepEqual([item.kind, item.since], ['qa', null]);
    assert.equal(F.decision(again).quote, '');
    assert.match(F.decision(again).why, /Leia no ticket/);
    const light = run('4130-leve', {}, { transcripts: [{ nodeId: 'implement', attempt: 1, finishedAt: iso(HOUR), tokenUsage: { cost_usd: 1 } }], events: [ended('implement', HOUR), { ...ended('commit', MIN), agent: 'watcher', detail: 'Fechamento da Run Leve concluído, sem LLM' }] });
    assert.deepEqual(H.costToday([light], NOW), { kind: 'ok', usd: 1, partial: false });
    assert.deepEqual(H.queue([{ taskId: '4133-quebrada', status: 'pending', state: null, stateUnreadable: true }], [], { now: NOW }), { items: [], broken: ['4133-quebrada'] });
});

test('conferência: vários PRs abrem um a um, e rascunho não é chamado de pronto para mesclar', () => {
    const [two] = queue([delivered('4080-a', { api: { url: PR, status: 'OPEN' }, web: { url: `${PR}1`, status: 'OPEN' } }, {}, { pr_status: 'draft' })]);
    assert.deepEqual(two.links, [{ name: 'api', url: PR }, { name: 'web', url: `${PR}1` }]);
    assert.match(two.reason, /rascunho/);
    assert.equal(H.plain('Nó test escalou para humano (status: escalated, node: escalated)', 'frase'), 'frase');
});

test('resposta já na fila do Espectro não volta a pedir você; portão que se aprova continua', () => {
    const blocked = run('4120-a', { status: 'needs_human_review', pendingHumanInput: true }, { status: 'blocked' });
    assert.equal(F.replyQueued(blocked), true);
    assert.equal(F.replyQueued({ ...blocked, pendingHumanInput: false }), false);
    assert.equal(F.replyQueued({ ...blocked, state: { ...blocked.state, human_input_interpretations: [{ action: 'ask' }] } }), false);
    assert.equal(F.replyQueued({ ...blocked, state: { ...blocked.state, status: 'needs_human_review' } }), false); // essa parada só se resolve à mão
    assert.equal(F.replyQueued({ ...stopped, pendingHumanInput: true }), false);
});

// ---------------------------------------------------------------- dados reais (24/12): PRs mesclados, erro repetido, vários recusados
test('fatos: PR mesclado aparece, e o mesmo erro em seguida vira uma linha com a contagem', () => {
    const start = m => ({ type: 'node_start', node: 'commit', ts: iso(m * MIN) }), fail = m => ({ type: 'node_error', node: 'commit', exit_code: 1, ts: iso(m * MIN), detail: 'Claude retornou exit code 1' });
    const events = [ended('verify', 60 * MIN), start(50), fail(49), start(40), fail(39), start(30), fail(29), start(20)];
    const texts = ev => H.facts([run('4130-a', {}, { events: ev })]).map(f => [f.text, (NOW - f.at) / MIN]);
    assert.deepEqual(texts(events), [['começou a preparar o PR', 20], ['a etapa Merge terminou com erro, 3 vezes seguidas', 29], ['terminou de conferir os critérios', 60]]);
    assert.deepEqual(texts([start(50), fail(49)]).map(x => x[0]), ['a etapa Merge terminou com erro', 'começou a preparar o PR']);
    assert.deepEqual(texts([start(50), fail(49), start(40), ended('commit', 39 * MIN), start(30), fail(29)]).length, 6); // com sucesso no meio, não junta
    assert.equal(texts([start(50), { type: 'fully_merged', node: 'commit', at: iso(MIN) }])[0][0], 'todos os PRs foram mesclados');
});

test('vários PRs recusados: a conta é a certa e todos têm link; o motivo do rascunho começa pelo que fazer', () => {
    const [lost] = queue([delivered('4080-a', { api: { url: PR, status: 'DECLINED' }, web: { url: `${PR}1`, status: 'DECLINED' }, bff: { url: `${PR}2`, status: 'OPEN' } })]);
    assert.match(lost.question, /^2 PRs foram recusados/);
    assert.deepEqual(lost.links.map(l => l.name), ['api', 'web']);
    const [draft] = queue([delivered('4080-a', { api: { url: PR, status: 'OPEN' }, web: { url: `${PR}1`, status: 'OPEN' } }, {}, { pr_status: 'draft' })]);
    assert.match(draft.reason, /^Estão em rascunho no Bitbucket: tire do rascunho/);
});
