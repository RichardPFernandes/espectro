// node --test home-ui.test.js
// Tela Início (public/home.js) com os globais do script principal simulados: estados, um só número para
// rodapé e aba, passos do ticket, foco na repintura e o caminho dos botões.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MIN = 60000, HOUR = 60 * MIN;
const iso = ago => new Date(Date.now() - ago).toISOString();
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };
const PR = 'https://bitbucket.org/time/api/pull-requests/7';
const running = { taskId: '4130-pix', ticketId: 4130, status: 'running', node: 'implement', updatedAt: iso(MIN), state: { status: 'running', node: 'implement', node_started_at: iso(6 * MIN), node_timeout_ms: 10 * MIN, history: ['fetch_ticket', 'plan'], events: [{ type: 'node_start', node: 'implement', ts: iso(6 * MIN) }] } };
const delivered = { taskId: '4080-login', ticketId: 4080, title: '<b>Login</b>', status: 'committed', node: 'commit', archived: true, updatedAt: iso(HOUR), state: { status: 'committed', pull_request: { api: { url: PR, status: 'OPEN', opened_at: iso(26 * HOUR) } }, events: [] } };
const refused = { ...delivered, taskId: '4060-frete', ticketId: 4060, qaRejected: true, qaCycles: { cycles: [], pending: { note: 'Continua aparecendo.', rejected_at: iso(2 * HOUR) } } };
const ticket = { ticketId: 4170, subject: 'Exportar em CSV', kind: 'spec', since: iso(3 * HOUR), question: null, missing: ['falta a parte “Critérios de aceite”'], file: null };

async function boot({ list = [], pending = { tickets: [], unreadable: [] }, watcher = 'ok', loaded = true, answered = [] } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const went = [], focused = [], parts = {}, doc = { hidden: false, activeElement: null }, api = { pending };
    // Uma parte da tela: guarda o HTML e acha os botões por data-key, como o navegador.
    const part = id => (parts[id] ||= {
        html: '', writes: 0, get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; this.writes++; },
        contains: el => !!el && el.part === id,
        querySelectorAll() { return [...this.html.matchAll(/data-key="([^"]*)"/g)].map(m => ({ part: id, dataset: { key: m[1] }, focus: () => focused.push(m[1]) })); },
        focus: () => focused.push(id),
    });
    let onClick = null;
    const els = { sbWatcher: { dataset: { tone: watcher }, click: () => went.push('controle do watcher') }, live: { className: 'live on' }, liveText: { textContent: 'Ao vivo' } };
    const ctx = {
        console, Date, Math, JSON, Map, Set, Promise, esc, setInterval: () => 0, MutationObserver: class { observe() {} },
        document: Object.assign(doc, { createElement: () => ({ querySelector: s => part(s.slice(1)), addEventListener: (t, fn) => { onClick = fn; } }), querySelector: () => null, addEventListener() {} }),
        $: id => els[id] || null, runs: new Map(list.map(r => [r.taskId, r])), isHidden: r => !!r.hidden, titleOf: r => ({ num: `#${r.ticketId}`, text: r.title || 'Título' }), fmtUsd: v => `US$ ${v}`,
        api: async () => { if (api.pending instanceof Error) throw api.pending; return api.pending; }, refreshRuns: () => went.push('recarregar'), updateTitle: () => { ctx.title = ctx.Home?.count(); }, openRunDetail: tab => went.push(`aba ${tab || 'da run'}`),
        Views: { current: () => 'inicio', setHome: () => went.push('Início no menu'), setView: v => went.push(v), openRun: id => went.push(id), refresh() {} }, FlowShell: { paintStatus: () => { ctx.footer = ctx.Home?.count(); } }, RunFlow: { isAnswered: r => answered.includes(r.taskId) },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['run-events.js', 'node-clock.js', 'run-list-model.js', 'flow-model.js', 'home-model.js', 'home.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx, { filename: f });
    if (!loaded) ctx.runs.clear();
    ctx.Home.start();
    await tick();
    if (loaded) { ctx.Home.loaded(); await tick(); }
    return { ctx, went, focused, parts, doc, els, api, answered, html: p => parts[`hm-${p}`].html, click: data => onClick({ stopPropagation() {}, target: { closest: () => ({ dataset: data }) } }) };
}

test('fila cheia: cada item com tipo, pergunta, motivo, espera e um botão; o texto da run é escapado', async () => {
    const t = await boot({ list: [running, delivered, refused], pending: { tickets: [ticket], unreadable: [] } }), html = t.html('queue');
    assert.equal(html.match(/<li class="hm-item/g).length, 3);
    assert.equal(html.match(/class="fl-pbtn"/g).length, 3);
    assert.ok(html.indexOf('#4080') < html.indexOf('#4170') && html.indexOf('#4170') < html.indexOf('#4060'));
    assert.match(html, new RegExp(`<a class="fl-pbtn" href="${PR}" target="_blank" rel="noopener noreferrer"`));
    assert.match(html, /&lt;b&gt;Login/);
    assert.doesNotMatch(html, /<b>Login/);
    assert.match(html, /hm-age num fail">há 26 h/);
});

test('número do alto, rodapé e título da aba dão o mesmo valor; run removida da lista fica fora', async () => {
    const t = await boot({ list: [running, delivered, refused, { ...delivered, taskId: '4081-x', ticketId: 4081, hidden: true }], pending: { tickets: [ticket], unreadable: [] } });
    assert.match(t.html('numbers'), /Esperando você<\/span><b class="num fail">3 tickets/);
    assert.deepEqual([t.ctx.footer, t.ctx.title, t.ctx.Home.count()], [3, 3, 3]);
    assert.equal(t.ctx.Home.running(), 1);
});

test('responder tira o item da fila sem recarregar a página', async () => {
    const t = await boot({ list: [refused, delivered] });
    t.answered.push('4060-frete');
    t.ctx.Home.changed();
    assert.doesNotMatch(t.html('queue'), /#4060/);
    assert.deepEqual([t.ctx.footer, t.ctx.title], [1, 1]);
});

test('botões: decidir abre a Decisão, os outros abrem a run, Runs e Tickets', async () => {
    const t = await boot({ list: [running, refused] });
    t.went.length = 0;
    t.click({ hm: 'decide', id: '4060-frete' }); t.click({ hm: 'run', id: '4130-pix' }); t.click({ hm: 'runs' }); t.click({ hm: 'tickets' }); t.click({ hm: 'watcher' }); t.click({ hm: 'run', id: 'sumiu' });
    assert.deepEqual(t.went, ['4060-frete', 'aba chat', '4130-pix', 'aba da run', 'runs', 'redmine', 'controle do watcher']);
});

test('ticket parado antes da run: os passos abrem no item e o foco volta ao botão; ilegível aparece à parte', async () => {
    const t = await boot({ pending: { tickets: [ticket], unreadable: [4172] } });
    assert.match(t.html('queue'), /aria-expanded="false"/);
    assert.match(t.html('queue'), /O aviso de um ticket está ilegível: #4172/);
    t.doc.activeElement = { part: 'hm-queue', dataset: { key: 't4170' } };
    t.click({ hm: 'steps', key: 't4170' });
    assert.match(t.html('queue'), /aria-expanded="true"/);
    assert.match(t.html('queue'), /O que falta<\/h4><ul><li>falta a parte “Critérios de aceite”/);
    assert.match(t.html('queue'), /comente “aceito” no ticket/);
    assert.deepEqual(t.focused, ['t4170']);
});

test('estados vazios: nada esperando, nada rodando, watcher parado e nada terminou hoje', async () => {
    const t = await boot({ watcher: 'off' });
    assert.match(t.html('queue'), /Nada espera você agora/);
    assert.match(t.html('running'), /Nenhuma run rodando\. Nada anda até o watcher ligar/);
    assert.match(t.html('off'), /O watcher está parado/);
    assert.match(t.html('numbers'), /nada terminou hoje/);
    t.els.sbWatcher.dataset.tone = 'ok'; t.ctx.Home.changed();
    assert.equal(t.html('off'), '');
});

test('falha de uma parte não esconde as outras, e carregando não vira "nada"', async () => {
    const t = await boot({ loaded: false, pending: { tickets: [ticket], unreadable: [] } });
    assert.match(t.html('running'), /Carregando/);
    assert.doesNotMatch(t.html('queue'), /Nada espera/);
    t.ctx.Home.failed('HTTP 500');
    assert.match(t.html('queue'), /Não deu para carregar as runs\.[\s\S]*Tentar de novo[\s\S]*#4170/);
    assert.match(t.html('running'), /Tentar de novo/);
    t.went.length = 0; t.click({ hm: 'retry' });
    assert.deepEqual(t.went, ['recarregar']);
    const p = await boot({ list: [delivered], pending: new Error('HTTP 500') });
    assert.match(p.html('queue'), /Não deu para ler os tickets parados antes da run\.[\s\S]*#4080/);
});

test('atualização sem mudança não redesenha a parte, para não perder rolagem nem foco', async () => {
    const t = await boot({ list: [delivered] }), before = t.parts['hm-queue'].writes;
    t.ctx.Home.changed(); t.ctx.Home.loaded(); await tick();
    assert.equal(t.parts['hm-queue'].writes, before);
});

test('o que aconteceu: cinco fatos por vez, com botão para ver mais', async () => {
    const events = Array.from({ length: 8 }, (_, i) => ({ type: 'node_start', node: i % 2 ? 'implement' : 'plan', ts: iso((i + 1) * MIN) }));
    const t = await boot({ list: [{ ...running, state: { ...running.state, events: [...events, { type: 'interno_novo', ts: iso(1) }] } }] });
    assert.equal(t.html('feed').match(/<time/g).length, 5);
    assert.doesNotMatch(t.html('feed'), /interno_novo/);
    t.click({ hm: 'more' });
    assert.equal(t.html('feed').match(/<time/g).length, 8);
    assert.doesNotMatch(t.html('feed'), /Ver mais/);
});

test('fila vazia sem leitura completa não diz "nada espera você"', async () => {
    for (const o of [{ pending: new Error('HTTP 500') }, { pending: { tickets: [], unreadable: [4172] } }, { list: [{ taskId: '4133-x', status: 'pending', state: null, stateUnreadable: true }] }]) {
        const t = await boot(o);
        assert.doesNotMatch(t.html('queue') + t.html('numbers'), /Nada espera você|nenhuma run nem ticket parado/);
        assert.match(t.html('numbers'), /leitura incompleta/);
    }
    const t = await boot({ pending: new Promise(() => {}) });
    assert.match(t.html('queue'), /Carregando/);
    assert.doesNotMatch(t.html('queue'), /Nada espera/);
});

test('run que espera despacho não aparece como dentro do tempo da etapa', async () => {
    const t = await boot({ watcher: 'off', list: [{ ...running, state: { ...running.state, status: 'in_progress', node_started_at: null } }] });
    assert.match(t.html('numbers'), /espera a próxima etapa começar/);
    assert.doesNotMatch(t.html('numbers'), /dentro do tempo/);
});

test('Redmine fora do ar: a fila avisa de quando é a leitura, e vazia não diz "nada espera você"', async () => {
    const old = new Date(2026, 10, 26, 14, 2).toISOString();
    const t = await boot({ list: [delivered], pending: { tickets: [], unreadable: [], unchecked: { tickets: 12, oldest: old } } });
    assert.match(t.html('queue'), /O Redmine não respondeu sobre 12 tickets\.[^<]*26\/11 14:02[^<]*a fila pode estar desatualizada[\s\S]*Tentar de novo[\s\S]*#4080/);
    const empty = await boot({ pending: { tickets: [], unreadable: [], unchecked: { tickets: 1, oldest: null } } });
    assert.doesNotMatch(empty.html('queue'), /Nada espera você/);
    assert.match(empty.html('numbers'), /leitura incompleta/);
});
