// node --test runs-screen-model.test.js
// Contas da tela Runs (public/runs-screen-model.js): filtros que somam, a mesma fila do Início, ordem com valores
// sem medição e as barras do dia com registro no formato real (transcrição sem começo, run antiga, espera sem fim).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./public/runs-screen-model.js');
const H = require('./public/home-model.js');

const MIN = 60000;
const NOW = new Date(2026, 11, 22, 11, 30).getTime(); // 11h30 no fuso da máquina
const iso = min => new Date(NOW - min * MIN).toISOString(), clock = t => new Date(t).toTimeString().slice(0, 5);
const PR = 'https://bitbucket.org/time/api/pull-requests/7';
const ev = (type, node, min, extra) => ({ type, node, ts: iso(min), ...extra });
const sat = (nodeId, attempt, min, status = 'success') => ({ nodeId, attempt, status, finishedAt: iso(min), tokenUsage: { cost_usd: 1 } });
const run = (num, state, extra = {}) => ({ taskId: `${num}-x`, ticketId: num, title: `Título ${num}`, status: 'pending', node: 'implement', updatedAt: iso(5), state: { status: 'in_progress', node: 'implement', history: ['fetch_ticket', 'plan'], started_at: iso(120), events: [], transcripts: [], agent_log: [], ...state }, ...extra });
const titleOf = r => ({ num: `#${r.ticketId}`, text: r.title });
const rows = (runs, pending = [], opts = {}) => M.rows(runs, H.queue(runs, pending, { now: NOW, skip: opts.answered }), { now: NOW, titleOf, ...opts });
const day = (...runs) => M.day(rows(runs).rows, NOW);
const parts = d => d.rows[0].parts.map(p => [p.kind, clock(p.from), clock(p.to)]);

const waiting = run(4100, { status: 'blocked', events: [ev('escalation', 'implement', 60)] }, { status: 'needs_human_review', updatedAt: iso(60) });
const live = run(4130, { status: 'running', node_started_at: iso(10), node_timeout_ms: 60 * MIN, retries: { implement: 1 } }, { status: 'running' });
const stalled = run(4131, { status: 'running', node_started_at: iso(200), node_timeout_ms: 60 * MIN }, { status: 'running' });
const open = run(4110, { status: 'committed', node: 'commit', pull_request: { api: { url: PR, status: 'OPEN', opened_at: iso(30) } } }, { status: 'committed', node: 'commit', updatedAt: iso(30) });
const merged = run(4111, { status: 'fully_merged', node: 'commit' }, { status: 'committed', kind: 'completed', node: 'commit' });
const refused = run(4112, { status: 'committed', node: 'commit' }, { status: 'committed', node: 'commit', qaRejected: true, qaCycles: { cycles: [], pending: { rejected_at: iso(20), note: 'x' } } });
const fresh = run(4140, { status: 'pending', history: [], started_at: null }, { node: null });
const broken = { taskId: '4141-x', ticketId: 4141, title: 'Quebrada', status: 'pending', node: null, updatedAt: iso(9), state: null, stateUnreadable: true };
const ALL = [waiting, live, stalled, open, merged, refused, fresh, broken];

test('AC-04: cada run entra em um filtro só, a soma bate e "Esperando você" traz as runs da fila do Início', () => {
    const ticket = { ticketId: 4170, kind: 'spec', since: iso(9), missing: [] }, got = rows(ALL, [ticket]), n = M.count(got.rows);
    assert.deepEqual(n, { all: 8, wait: 3, run: 1, idle: 3, done: 1 });
    assert.equal(n.wait + n.run + n.idle + n.done, n.all);
    const queue = H.queue(ALL, [ticket], { now: NOW }).items;
    assert.deepEqual(M.view(got.rows, { filter: 'wait' }).map(x => x.id).sort(), queue.filter(x => x.run).map(x => x.run.taskId).sort());
    assert.equal(got.tickets, 1); // o ticket sem run conta só no Início
    assert.equal(n.wait + got.tickets, queue.length);
});

test('textos: etapa, tentativa e situação em palavras, sem nome interno', () => {
    const text = Object.fromEntries(rows(ALL).rows.map(x => [x.num, x.text]));
    assert.deepEqual(text, { '#4100': 'Implementação, esperando você', '#4130': 'Implementação, 2ª tentativa', '#4131': 'Implementação, parou no meio', '#4110': 'PR para mesclar', '#4111': 'PR mesclado', '#4112': 'Recusa do QA', '#4140': 'Ainda não começou', '#4141': 'O arquivo da run não pôde ser lido' });
    const sent = rows([waiting], [], { answered: () => true }).rows[0];
    assert.deepEqual([sent.bucket, sent.text], ['idle', 'Implementação, resposta enviada']);
});

test('AC-05: busca sem acento nem maiúscula, por número, título e etapa; ordem do começo; sem medição no fim nas duas ordens', () => {
    const all = rows(ALL).rows, ids = o => M.view(all, o).map(x => x.num);
    assert.deepEqual(ids({ q: 'implementacao' }), ['#4100', '#4130', '#4131']);
    assert.deepEqual([ids({ q: '4110' }), ids({ q: 'TÍTULO 4111' }), ids({ q: 'nada disso' })], [['#4110'], ['#4111'], []]);
    assert.deepEqual(ids({}).slice(0, 4), ['#4100', '#4110', '#4112', '#4130']); // espera mais antiga primeiro, depois a que roda
    const usd = (num, v) => run(num, v == null ? {} : { cost_tracking: { nodes: { plan: { cost_usd: v } }, totals: { cost_usd: v } } }, { ticketId: num });
    const costs = rows([usd(1, 2), usd(2, null), usd(3, 5), run(4, { cost_tracking: { nodes: {}, totals: { cost_usd: 0 } } })]).rows;
    const by = dir => M.view(costs, { sort: { key: 'cost', dir } }).map(x => x.cost);
    assert.deepEqual([by(-1), by(1)], [[5, 2, null, null], [2, 5, null, null]]); // zero sem etapa medida também é sem medição
    const first = M.nextSort(null, 'cost');
    assert.deepEqual([first.dir, M.nextSort(first, 'cost').dir, M.nextSort(first, 'stage').key], [-1, 1, 'stage']);
});

test('AC-02: trabalho, tentativa que falhou e o que está rodando saem dos horários gravados', () => {
    const r = run(4130, { status: 'running', node: 'test', node_started_at: iso(10), node_timeout_ms: 60 * MIN,
        events: [ev('node_start', 'plan', 90), ev('node_end', 'plan', 80), ev('node_start', 'implement', 80), ev('node_end', 'implement', 60), ev('node_start', 'test', 60), ev('node_error', 'test', 50), ev('node_start', 'test', 10)],
        transcripts: [sat('plan', 1, 80), sat('implement', 1, 60), sat('test', 1, 50, 'failed')] }, { status: 'running', node: 'test' });
    const d = day(r);
    assert.deepEqual(parts(d), [['work', '10:00', '10:10'], ['work', '10:10', '10:30'], ['fail', '10:30', '10:40'], ['run', '11:20', '11:30']]);
    assert.match(d.rows[0].parts[2].text, /^Testes, não passou/);
    assert.equal(clock(d.from), '10:00');
    assert.ok(d.to > NOW);
});

test('AC-02: sem transcrição valem os eventos; tentativa sem começo gravado vira marca no fim dela', () => {
    const d = day(run(1, { events: [ev('node_start', 'plan', 70), ev('node_end', 'plan', 60), ev('node_start', 'implement', 60), ev('node_error', 'implement', 40)] }));
    assert.deepEqual(parts(d), [['work', '10:20', '10:30'], ['fail', '10:30', '10:50']]);
    const [mark] = day(run(2, { transcripts: [sat('implement', 1, 40, 'failed')] })).rows[0].parts;
    assert.deepEqual([mark.kind, mark.mark, clock(mark.to)], ['fail', true, '10:50']);
    assert.match(mark.text, /começo não gravado/);
});

test('AC-03: run antiga sem hora de cada etapa fica com o trecho sem divisão, e espera sem fim gravado fica em cinza', () => {
    const old = run(1, { started_at: iso(90), agent_log: [{ nodes: ['fetch_ticket', 'plan'], at: iso(60), note: 'ok' }] });
    const d = day(old);
    assert.deepEqual(parts(d), [['rough', '10:00', '10:30']]);
    assert.match(d.rows[0].parts[0].text, /^Spec e Plano, começo não gravado/);
    const lost = day(run(2, { events: [ev('node_start', 'plan', 90), ev('node_end', 'plan', 80), ev('escalation', 'plan', 70)] }, { status: 'pending' }));
    assert.deepEqual(parts(lost).map(p => p[0]), ['work', 'gap']);
    assert.match(lost.rows[0].parts[1].text, /fim da espera não gravado/);
});

test('AC-03: etapa que começou e não tem fim gravado fica em cinza até o próximo fato, sem virar trabalho feito', () => {
    // Merge sem fim gravado e PR aberto depois: como na run real em que a barra ficava vazia.
    const merge = run(3, { status: 'committed', node: 'commit', events: [ev('node_start', 'verify', 80), ev('node_end', 'verify', 70), ev('node_start', 'commit', 60)], pull_request: { api: { url: PR, status: 'OPEN', opened_at: iso(45) } } }, { status: 'committed', node: 'commit' });
    const d = day(merge);
    assert.deepEqual(parts(d), [['work', '10:10', '10:20'], ['gap', '10:30', '10:45'], ['wait', '10:45', '11:30']]);
    assert.equal(d.rows[0].parts[1].text, 'Merge, sem fim gravado');
    // Sem fato nenhum depois, vai só até a última gravação da run, não até agora.
    assert.deepEqual(parts(day(run(4, { events: [ev('node_start', 'plan', 60)] }, { updatedAt: iso(50) }))), [['gap', '10:30', '10:40']]);
    // O que está rodando não ganha trecho cinza por baixo.
    assert.deepEqual(parts(day({ ...live, state: { ...live.state, events: [ev('node_start', 'implement', 10)] } })).map(p => p[0]), ['run']);
});

test('dia: em janela estreita a escala abre espaço para o texto depois do agora', () => {
    const d = day(live), w = M.withRoom(d, NOW, 0.4);
    assert.ok((w.to - NOW) / (w.to - w.from) >= 0.399);
    assert.equal(w.from, d.from);
    assert.equal(M.withRoom(d, NOW, 0.01).to, d.to);
});

test('AC-02: a espera por você fica em âmbar até agora, e a respondida termina na resposta', () => {
    const r = run(1, { status: 'blocked', events: [ev('node_start', 'plan', 90), ev('node_end', 'plan', 80), ev('plan_escalation', 'plan', 80), ev('node_start', 'implement', 50), ev('node_end', 'implement', 40), ev('escalation', 'implement', 40)] }, { status: 'needs_human_review', updatedAt: iso(40) });
    const d = day(r);
    assert.deepEqual(parts(d), [['work', '10:00', '10:10'], ['wait', '10:10', '10:40'], ['work', '10:40', '10:50'], ['wait', '10:50', '11:30']]);
    assert.match(d.rows[0].parts[1].text, /Nota mínima do plano/);
    assert.deepEqual(parts(day(open)).at(-1), ['wait', '11:00', '11:30']); // PR aberto espera o merge
});

test('AC-02 e AC-03: só entra run que andou hoje; a espera de ontem não estica a escala; quem espera vem primeiro', () => {
    const yesterday = run(1, { status: 'blocked', events: [ev('escalation', 'implement', 60 * 20)] }, { status: 'needs_human_review', updatedAt: iso(60 * 20) });
    assert.equal(day(yesterday).rows.length, 0);
    assert.equal(day({ ...yesterday, updatedAt: iso(3) }).rows.length, 0); // mudou o arquivo, mas só esperou
    const answered = run(2, { events: [ev('escalation', 'implement', 60 * 20), ev('node_start', 'implement', 30), ev('node_end', 'implement', 20)] });
    const d = day(answered, live, waiting);
    assert.deepEqual(d.rows.map(x => x.row.num), ['#4100', '#4130', '#2']);
    assert.equal(clock(d.from), '10:00'); // 10h30 é o começo mais cedo de hoje
    assert.ok(d.rows[2].parts[0].began < d.from && d.rows[2].parts[0].from === d.from);
    assert.deepEqual(M.day([], NOW).rows, []);
});

test('AC-09: 200 runs com histórico longo contam em bem menos de um segundo', () => {
    const events = Array.from({ length: 60 }, (_, i) => ev(i % 2 ? 'node_end' : 'node_start', 'implement', 120 - i * 2));
    const many = Array.from({ length: 200 }, (_, i) => run(5000 + i, { events, transcripts: Array.from({ length: 30 }, (_, k) => sat('implement', k + 1, 118 - k * 4)) }));
    const t = performance.now(), got = rows(many);
    M.day(got.rows, NOW); M.view(got.rows, { q: '51' });
    assert.ok(performance.now() - t < 1000);
});
