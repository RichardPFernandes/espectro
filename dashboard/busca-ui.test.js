// node --test busca-ui.test.js
// Busca (public/busca.js) com os globais do script principal simulados: abrir, fechar, teclado, destinos, entregues.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MIN = 60000;
const iso = ago => new Date(Date.now() - ago).toISOString();
const live = { taskId: '4130-pix', ticketId: 4130, title: '<b>Checkout</b>', status: 'running', node: 'test', updatedAt: iso(MIN), state: { status: 'running', node: 'test', node_started_at: iso(6 * MIN), history: [], events: [] } };
const asks = { taskId: '4100-desconto', ticketId: 4100, title: 'Desconto', status: 'needs_human_review', node: 'implement', updatedAt: iso(4 * MIN), state: { status: 'blocked', node: 'implement', history: [], events: [{ type: 'escalation', node: 'implement', ts: iso(4 * MIN) }] } };
const GRAPH = [{ ticket_id: 4020, title: 'Ação de verão', redmine_url: 'http://red.test/4020', prs: [] }];
const settle = () => new Promise(r => setImmediate(r));

function boot({ graph = async () => ({ tickets: GRAPH }), start = true, list = [live, asks], covered = false } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const went = [], again = [], parts = {}, on = {}, body = { appendChild() {} }, doc = { activeElement: null, body, documentElement: { dataset: {} } };
    const node = (id, dataset = {}) => ({ id, dataset, tagName: 'BUTTON', scrollIntoView() {}, isConnected: true, focus() { doc.activeElement = this; }, blur() { doc.activeElement = null; }, click: () => went.push(`clicou ${id}`), checkVisibility: () => true });
    const buttons = p => [...p.html.matchAll(/<button([^>]*)>/g)].map(m => Object.assign(node(p.id, Object.fromEntries([...m[1].matchAll(/data-([a-z]+)="([^"]*)"/g)].map(a => [a[1], a[2]]))), { part: p.id }));
    const part = id => (parts[id] ||= { ...node(id), html: '', scrollTop: 0, value: '', attrs: {}, on: {}, get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; },
        contains: x => x?.part === id, querySelectorAll() { return buttons(this); }, querySelector: () => ({ scrollIntoView: () => went.push('rolou') }), setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, addEventListener(t, fn) { this.on[t] = fn; } });
    const layer = { hidden: true, on: {}, querySelector: s => part(s.slice(1)), querySelectorAll: () => Object.values(parts).flatMap(buttons), addEventListener(t, fn) { this.on[t] = fn; } };
    const origin = node('cmdk'); origin.setAttribute = () => {}; doc.activeElement = origin;
    const ctx = { console, Date, Math, JSON, Map, Set, esc, CSS: { escape: v => v },
        document: Object.assign(doc, { createElement: () => layer, querySelector: () => null, querySelectorAll: s => (s === 'BUTTON' ? again : s.includes('dialog[open]') && covered ? [node('outra')] : []) }),
        setTimeout: fn => fn(), addEventListener: (t, fn) => { on[t] = fn; }, open: (...a) => went.push(['aba', ...a]), $: id => (['bell', 'theme', 'cmdk'].includes(id) ? (id === 'cmdk' ? origin : node(id)) : null),
        runs: new Map(list.map(r => [r.taskId, r])), prefs: {}, persist: () => went.push('guardou'), runOpen: false, isHidden: () => false, titleOf: r => ({ num: `#${r.ticketId}`, text: r.title }), fmtUsd: v => `US$ ${v}`,
        api: url => { went.push(url); return graph(); }, openRunDetail() {}, backToList: () => went.push('lista'),
        Views: { screens: () => [{ key: 'runs', label: 'Runs', group: 'Execução' }, { key: 'gates', label: 'Gates', group: 'Governança' }], setView: v => went.push(`tela ${v}`), openRun: id => went.push(`run ${id}`) },
        RunFlow: { current: () => null, gates: () => went.push('gates'), isAnswered: () => false }, UX: { openHelp: () => went.push('ajuda') } };
    ctx.window = ctx;
    vm.createContext(ctx);
    const load = f => vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx, { filename: f });
    ['run-events.js', 'node-clock.js', 'run-list-model.js', 'flow-model.js', 'flow-term.js', 'flow-stage-model.js', 'home-model.js', 'runs-screen-model.js', 'busca-model.js'].forEach(load);
    ctx.Home = { status: () => 'ready', queue: () => ctx.HomeModel.queue([...ctx.runs.values()], []), answer: k => went.push(`responder ${k}`) };
    load('busca.js');
    if (start) ctx.Busca.start();
    const key = (k, extra = {}) => { const e = { key: k, stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...extra }; on.keydown(e); return e; };
    const click = attrs => layer.on.click({ stopPropagation() {}, target: { closest: s => (Object.keys(attrs).some(a => s === `[data-${a}]`) || (attrs.key && s === '[role="option"]') ? { dataset: attrs } : null) } });
    const t = { ctx, went, on, again, node, layer, origin, part, key, click, list: () => part('bs-list').html, type: v => { part('bs-q').value = v; part('bs-q').on.input({ target: { value: v } }); },
        chosen: () => t.options()[(part('bs-q').attrs['aria-activedescendant'] || '').split('-').at(-1)], options: () => [...part('bs-list').html.matchAll(/role="option" id="[^"]*" data-key="([^"]*)"/g)].map(m => m[1]) };
    return t;
}

test('flag desligada: ⌘K e a paleta de antes ficam como estão, sem ler o grafo', () => {
    const t = boot({ start: false });
    assert.equal(t.key('k', { metaKey: true }).stopped, false);
    assert.deepEqual([t.ctx.Busca.isOn(), t.ctx.Busca.isOpen(), t.went], [false, false, []]);
    t.ctx.Busca.sawRun(live);
    assert.equal(t.ctx.prefs.recent, undefined);
    const ux = fs.readFileSync(path.join(__dirname, 'public', 'ux.js'), 'utf8');
    assert.match(ux, /if \(window\.Busca\?\.isOn\(\)\) \{ window\.Busca\.open\(\); return; \}/);
});

test('abre por ⌘K e Ctrl K, fecha por Esc e clique fora, e o foco volta', () => {
    const t = boot();
    for (const [mod, shut] of [['metaKey', () => t.key('Escape')], ['ctrlKey', () => t.click({ bs: 'close' })]]) {
        t.key('k', { [mod]: true });
        assert.deepEqual([t.ctx.Busca.isOpen(), t.ctx.document.activeElement.id], [true, 'bs-q']);
        shut();
        assert.deepEqual([t.ctx.Busca.isOpen(), t.ctx.document.activeElement], [false, t.origin]);
    }
});

test('não abre atrás de outra janela', () => {
    const t = boot({ covered: true });
    t.key('k', { metaKey: true });
    assert.equal(t.ctx.Busca.isOpen(), false);
});

test('título escapado, e a seta passa de um grupo ao outro sem sair das pontas', () => {
    const t = boot();
    t.ctx.Busca.open();
    assert.deepEqual(t.options(), ['decision:t4100', 'action:ticket', 'action:compare', 'action:watcher']);
    t.key('ArrowUp');
    assert.equal(t.chosen(), 'decision:t4100');
    t.key('ArrowDown');
    assert.equal(t.chosen(), 'action:ticket');
    assert.equal(t.part('bs-q').attrs['aria-activedescendant'], 'bs-o-1');
    t.type('checkout');
    assert.match(t.list(), /&lt;b&gt;Checkout/);
    assert.doesNotMatch(t.list(), /<b>Checkout/);
});

test('destinos: run, decisão, tela, ação e entregue em outra aba, sem mudar nada', async () => {
    const t = boot(), to = async text => { t.ctx.Busca.open(); await settle(); t.type(text); t.went.length = 0; t.key('Enter'); return t.went.filter(x => x !== 'guardou'); };
    assert.deepEqual(await to('#4130'), ['run 4130-pix']);
    assert.deepEqual(await to('decisao desconto'), ['responder t4100']);
    assert.deepEqual(await to('> ver gates'), ['gates']);
    assert.deepEqual(await to('4020'), [['aba', 'http://red.test/4020', '_blank', 'noopener,noreferrer']]);
    assert.deepEqual(JSON.parse(JSON.stringify(t.ctx.prefs.recent)), [{ t: 'run', n: '4020' }, { t: 'run', n: '4100' }, { t: 'run', n: '4130' }]);
});

test('entregues chegam depois sem trocar o item escolhido nem o texto', async () => {
    let done;
    const t = boot({ graph: () => new Promise(r => { done = r; }) });
    t.ctx.Busca.open(); t.type('40'); // só o entregue tem 40
    assert.match(t.list(), /Ainda procurando nos tickets que saíram da lista/);
    t.type('4'); t.key('ArrowDown');
    const before = t.chosen();
    done({ tickets: GRAPH }); await settle();
    assert.ok(t.options().includes('ticket:4020'));
    assert.deepEqual([t.chosen(), t.part('bs-q').value], [before, '4']);
});

test('grafo com falha: linha própria, e o resto continua; sem resultado sugere o número', async () => {
    const t = boot({ graph: async () => { throw new Error('500'); } });
    t.ctx.Busca.open(); await settle();
    assert.match(t.part('bs-notes').html, /tickets que já saíram da lista não puderam ser lidos/);
    assert.equal(t.options().length, 4);
    t.type('zzz');
    assert.match(t.list(), /Nada encontrado para “zzz”[\s\S]*Tente o número do ticket/);
    t.key('Enter');
    assert.ok(t.ctx.Busca.isOpen());
});

test('filtro mantém o texto e tira só o sinal; tecla solta não chega às telas', () => {
    const t = boot();
    t.ctx.Busca.open(); t.type('>desconto'); t.click({ filter: 'decision' });
    assert.deepEqual([t.part('bs-q').value, t.options()], ['desconto', ['decision:t4100']]);
    t.ctx.document.activeElement = t.part('bs-filters');
    assert.equal(t.key('3').stopped, true);
});

const many = n => Array.from({ length: n }, (_, i) => ({ ...live, taskId: `500${i}-frente`, ticketId: 5000 + i, title: `Frente ${i}`, updatedAt: iso((i + 1) * MIN) }));
test('atualização que empurra o escolhido para depois do sexto não troca o item', () => {
    const t = boot({ list: many(9) });
    t.ctx.Busca.open(); t.type('#frente');
    for (let i = 0; i < 5; i++) t.key('ArrowDown');
    const before = t.chosen(), last = t.ctx.runs.get('5008-frente');
    assert.equal(t.options().indexOf(before), 5);
    last.updatedAt = iso(0); last.state = { ...last.state, node_started_at: iso(0) };
    t.ctx.Busca.changed();
    assert.equal(t.options()[0], 'run:5008-frente');
    assert.equal(t.chosen(), before);
    t.went.length = 0; t.key('Enter');
    assert.ok(t.went.includes(`run ${before.slice(4)}`));
});

test('foco volta ao mesmo botão quando a tela se redesenhou com a busca aberta', () => {
    const t = boot(), old = t.node('', { fl: 'gate', gate: 'G1', tip: 'há 1 min' });
    t.again.push(t.node('', { fl: 'gate', gate: 'G0' }), old);
    old.focus(); t.ctx.Busca.open();
    old.isConnected = false; t.again[1] = t.node('', { fl: 'gate', gate: 'G1', tip: 'há 2 min' });
    t.key('Escape');
    assert.equal(t.ctx.document.activeElement, t.again[1]);
});

test('mouse: clicar em texto não tira o foco do campo, e a lista espera o botão soltar', () => {
    const t = boot(); let kept = false;
    t.ctx.Busca.open(); t.type('#');
    t.layer.on.mousedown({ target: {}, preventDefault: () => { kept = true; } });
    t.ctx.runs.set('4999-nova', { ...live, taskId: '4999-nova', ticketId: 4999 });
    t.ctx.Busca.changed();
    assert.deepEqual([kept, t.options().includes('run:4999-nova')], [true, false]);
    t.on.mouseup();
    assert.ok(t.options().includes('run:4999-nova'));
});
