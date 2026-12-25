// node --test busca-model.test.js — contas da Busca (public/busca-model.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('./public/busca-model.js');
const H = require('./public/home-model.js');
const R = require('./public/runs-screen-model.js');

const NOW = Date.parse('2026-12-24T15:00:00Z'), MIN = 60000;
const iso = ago => new Date(NOW - ago).toISOString();
const titleOf = r => ({ num: r.ticketId ? `#${r.ticketId}` : '', text: r.title });
const run = (id, title, o = {}) => ({ taskId: `${id}-x`, ticketId: id, title, status: 'running', node: 'test', updatedAt: iso(5 * MIN), ...o, state: { status: 'running', node: 'test', node_started_at: iso(6 * MIN), history: ['plan'], events: [], ...o.state } });
const asks = run(4100, 'Desconto progressivo', { status: 'needs_human_review', node: 'implement', state: { status: 'blocked', node: 'implement', events: [{ type: 'escalation', node: 'implement', ts: iso(4 * MIN) }] } });
const pr = run(4090, 'Emissão de nota', { status: 'committed', kind: 'completed', node: 'commit', state: { status: 'committed', node: 'commit', pull_request: { app: { url: 'https://bitbucket.org/x/app/pull-requests/241', id: 241, status: 'OPEN', opened_at: iso(60 * MIN) } } } });
const live = run(4130, 'Checkout com Pix');
const GRAPH = [
    { ticket_id: 4130, title: 'Checkout com Pix', prs: [] },
    { ticket_id: 4020, title: 'Ação de verão', redmine_url: 'http://red.test/issues/4020', prs: [{ number: 7, repo: 'app', status: 'declined', url: 'https://b.test/7' }, { number: 8, repo: 'app', status: 'merged', url: 'https://b.test/8' }] },
    { ticket_id: 4010, title: null, redmine_url: 'http://red.test/issues/4010', prs: [] },
    { ticket_id: 4005, title: 'Sem endereço', prs: [{ number: 3, status: 'declined', url: 'javascript:alert(1)' }] },
];
function all(runs = [asks, pr, live], pending = [], graph = GRAPH) {
    const queue = H.queue(runs, pending, { now: NOW });
    return [...B.runItems(R.rows(runs, queue, { now: NOW, titleOf }).rows, { now: NOW, usd: v => `US$ ${v}` }), ...B.deliveredItems(graph, runs), ...B.decisionItems(queue, { now: NOW, titleOf }),
        B.item({ key: 'screen:runs', kind: 'screen', title: 'Runs', sub: 'todas' }), ...Array.from({ length: 7 }, (_, i) => B.item({ key: `action:${i}`, kind: 'action', title: `Fazer ${i}` }))];
}
const keys = f => f.groups.map(g => [g.key, g.items.map(x => x.key)]);

test('sem texto: o que precisa de você na ordem do Início, recentes sem repetir nem sumido, e três ações', () => {
    const items = all();
    const f = B.search(items, { recent: [{ t: 'run', n: '4130' }, { t: 'run', n: '9999' }, { t: 'screen', n: 'runs' }, { t: 'run', n: '4020' }] });
    assert.deepEqual(keys(f), [['need', ['decision:t4090', 'decision:t4100']], ['recent', ['run:4130-x', 'screen:runs', 'ticket:4020']], ['action', ['action:0', 'action:1', 'action:2']]]);
    assert.deepEqual(B.search(all([live])).groups.map(g => g.key), ['action']);
});

test('busca: todas as palavras em qualquer ordem, sem acento, em número, título, etapa e tipo', () => {
    const items = all(), hit = text => B.search(items, { text }).groups.flatMap(g => g.items.map(x => x.key));
    assert.deepEqual(hit('VERAO acao'), ['ticket:4020']);
    assert.deepEqual(hit('testes checkout'), ['run:4130-x']);
    assert.deepEqual(hit('decisao desconto'), ['decision:t4100']);
    assert.deepEqual(hit('decisao implementacao'), ['decision:t4100']);
    assert.deepEqual(hit('verao pix'), []);
    // Tempo e avisos da linha não entram na busca.
    for (const text of ['min', 'há 5', 'outra aba', 'esperando']) assert.deepEqual(hit(text), [], text);
});

test('número exato vem primeiro, e o ticket com run e no grafo aparece uma vez, como run', () => {
    const runs = [run(41300, 'Outra'), live];
    assert.equal(B.search(all(runs), { text: '4130' }).groups[0].items[0].key, 'run:4130-x');
    assert.equal(all().filter(x => x.number === '4130').length, 1);
    // Ticket parado antes da run: só existe como decisão, que sobe.
    const f = B.search(all([run(41700, 'Longe')], [{ ticketId: 4170, kind: 'spec', since: iso(MIN), missing: [] }]), { text: '4170' });
    assert.deepEqual(f.groups.map(g => g.key), ['decision', 'run']);
});

test('grupo mostra até seis, diz quantos ficaram de fora e abre todos', () => {
    const items = all(), g = B.search(items, { text: 'fazer' }).groups[0];
    assert.deepEqual([g.items.length, g.left, g.total], [6, 1, 7]);
    assert.deepEqual([B.search(items, { text: 'fazer', open: new Set(['action']) }).groups[0].left, B.search(items, { text: 'fazer' }).total], [0, 7]);
});

test('">" só ações e "#" só runs, por cima do filtro; trocar de filtro tira só o sinal', () => {
    assert.deepEqual(B.parse('> tema', 'run'), { filter: 'action', words: ['tema'], prefixed: true });
    assert.deepEqual(B.parse('#4130'), { filter: 'run', words: ['4130'], prefixed: true });
    assert.deepEqual(B.parse('Ação #41', 'decision'), { filter: 'decision', words: ['acao', '41'], prefixed: false });
    assert.equal(B.withoutPrefix('> tema'), 'tema');
    assert.deepEqual(B.search(all(), { filter: 'screen' }).groups.map(g => g.key), ['screen']);
});

test('entregue: abre o PR mesclado, ou o Redmine sem PR, e nunca um endereço que não é da web', () => {
    const [done, bare, lost] = B.deliveredItems(GRAPH, [live]);
    assert.deepEqual([done.go.url, done.button, done.state, done.out], ['https://b.test/8', 'Abrir o PR', 'Entregue', true]);
    assert.deepEqual([bare.go.url, bare.button, bare.title], ['http://red.test/issues/4010', 'Abrir no Redmine', 'Ticket sem título gravado']);
    assert.deepEqual(bare.facts, []);
    assert.deepEqual([bare.state, bare.tone], ['Fora da lista', 'idle']);
    assert.deepEqual([lost.state, lost.out, lost.go], ['Fora da lista', false, { to: 'screen', view: 'grafo' }]);
    assert.deepEqual(B.deliveredItems(undefined, []), []);
});

test('entregue só com PR mesclado e nenhum à espera; rascunho tem nome próprio', () => {
    const of = (...status) => B.deliveredItems([{ ticket_id: 1, title: 'x', prs: status.map((s, i) => ({ number: i + 1, status: s, url: `https://b.test/${i}` })) }], [])[0];
    assert.deepEqual([['merged'], ['merged', 'declined'], ['open'], ['draft', 'draft'], ['merged', 'open'], [null], []].map(x => of(...x).state), ['Entregue', 'Entregue', ...Array(5).fill('Fora da lista')]);
    assert.match(of('draft').sub, /^PR em rascunho na última leitura/);
    assert.equal(B.search([of('open')], { text: 'entregue' }).total, 0);
});

test('recentes: o ticket que já está em "Precisa de você" não se repete', () => {
    const f = B.search(all(), { recent: [{ t: 'run', n: '4100' }, { t: 'run', n: '4130' }] });
    assert.deepEqual(f.groups.find(g => g.key === 'recent').items.map(x => x.key), ['run:4130-x']);
});

test('prévia: só o que foi gravado, até quatro dados', () => {
    const [need, , going] = B.runItems(R.rows([asks, pr, live], H.queue([asks, pr, live], [], { now: NOW }), { now: NOW, titleOf }).rows, { now: NOW });
    assert.deepEqual(going.facts.map(f => f[0]), ['Etapa', 'Mudou']); // sem custo e sem PR gravados
    assert.ok(need.facts.length <= 4 && !need.sub.includes('esperando'));
    const open = all().find(x => x.key === 'run:4090-x');
    assert.deepEqual(open.facts.at(-1), ['PR', 'nº 241, aberto']);
    const merge = all().find(x => x.key === 'decision:t4090');
    assert.deepEqual([merge.button, merge.out, merge.facts.map(f => f[0])], ['Abrir PR', true, ['Pergunta', 'Esperando', 'Motivo']]);
});

test('recentes: os cinco últimos, sem repetir, só tipo e número', () => {
    let list;
    for (const n of ['1', '2', '3', '2', '4', '5', '6']) list = B.remember(list, { t: 'run', n });
    assert.deepEqual(list, ['6', '5', '4', '2', '3'].map(n => ({ t: 'run', n })));
    assert.deepEqual(B.refOf(all()[0]), { t: 'run', n: '4090' });
    assert.equal(B.refOf(all().at(-1)), null);
    assert.deepEqual(B.remember('quebrado', null), []);
});
