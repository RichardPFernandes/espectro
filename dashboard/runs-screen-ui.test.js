// node --test runs-screen-ui.test.js
// Tela Runs (public/runs-screen.js) com os globais do script principal simulados: filtros, busca, ordem, marcar,
// abrir e voltar no mesmo lugar, estados vazios e de falha.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MIN = 60000;
const iso = ago => new Date(Date.now() - ago).toISOString();
const live = { taskId: '4130-pix', ticketId: 4130, title: 'Checkout com Pix', status: 'running', node: 'implement', updatedAt: iso(MIN), state: { status: 'running', node: 'implement', node_started_at: iso(6 * MIN), history: ['fetch_ticket', 'plan'], started_at: iso(9 * MIN), events: [] } };
const wait = { taskId: '4100-desconto', ticketId: 4100, title: '<b>Desconto</b>', status: 'needs_human_review', node: 'implement', updatedAt: iso(4 * MIN), state: { status: 'blocked', node: 'implement', history: ['plan'], started_at: iso(30 * MIN), events: [{ type: 'escalation', node: 'implement', ts: iso(4 * MIN) }] } };
const done = { taskId: '4090-cep', ticketId: 4090, title: 'Frete por CEP', status: 'committed', kind: 'completed', node: 'commit', updatedAt: iso(40 * MIN), state: { status: 'fully_merged', node: 'commit', events: [], cost_tracking: { nodes: { plan: { cost_usd: 2 } }, totals: { cost_usd: 2 } } } };

function boot({ list = [live, wait, done], tickets = 0, status = 'ready', unchecked = '', selected = null, hash = '#runs', prefs = {} } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const parts = {}, went = [], on = {}, doc = { hidden: false, activeElement: null }, body = { dataset: { view: 'runs' }, classList: { add: c => went.push(c) }, appendChild() {} };
    const button = (id, attrs) => {
        const dataset = Object.fromEntries([...attrs.matchAll(/data-([a-z]+)="([^"]*)"/g)].map(m => [m[1], m[2]])), b = { part: id, dataset, focus: () => { doc.activeElement = b; }, querySelector: () => null };
        b.closest = s => (s.includes('data-rn') && dataset.rn) || s === `[data-${Object.keys(dataset)[0]}]` ? b : s === 'tr[data-id]' && dataset.id && id === 'rn-list' ? { dataset: { id: dataset.id }, querySelector: () => b } : null;
        return b;
    };
    const part = id => (parts[id] ||= { id, html: '', writes: 0, value: '', get innerHTML() { return this.html; }, set innerHTML(v) { this.html = v; this.writes++; }, contains: el => !!el && el.part === id,
        querySelectorAll() { return [...this.html.matchAll(/<button([^>]*)>/g)].map(m => button(id, m[1])); }, focus() { doc.activeElement = this; }, select() {}, blur() { doc.activeElement = null; } });
    const make = () => ({ scrollTop: 0, querySelector: s => (s.startsWith('#') ? part(s.slice(1)) : null), querySelectorAll: s => Object.values(parts).flatMap(p => p.querySelectorAll()).filter(b => s !== '.rn-name' || b.dataset.key?.startsWith('r-')),
        addEventListener(t, fn) { (this.on ||= {})[t] = fn; }, setAttribute() {}, getBoundingClientRect: () => ({}) });
    let node = null;
    const ctx = {
        console, Date, Math, JSON, Map, Set, esc, setInterval: () => 0, addEventListener() {}, MutationObserver: class { observe() {} }, performance, innerWidth: 1440, innerHeight: 900,
        document: Object.assign(doc, { body, createElement: t => { const el = make(); if (t === 'main') node = el; return el; }, querySelector: s => (s === '.layout' ? { before() {} } : null), addEventListener: (t, fn) => { on[t] = fn; } }),
        location: { hash }, history: { replaceState: (_a, _b, h) => { ctx.location.hash = h; } }, $: () => null, runs: new Map(list.map(r => [r.taskId, r])), picked: new Set(), selected, runOpen: false, prefs: { ...prefs }, persist: () => went.push('guardou'),
        isHidden: r => !!r.hidden, titleOf: r => ({ num: `#${r.ticketId}`, text: r.title }), fmtUsd: v => `US$ ${v}`, ago: () => 'há pouco', when: v => v, updateTitle() {}, renderDetail() {},
        select: id => { ctx.selected = id; ctx.runOpen = true; went.push(`abriu ${id}`); }, openRunDetail() {}, applyHide: () => went.push(`removeu ${[...ctx.picked]}`), applyRestore() {},
        Views: { setView: v => went.push(v), current: () => 'runs' }, Compare: { open: ids => went.push(`comparou ${ids}`) }, Archive: { archive: ids => went.push(`arquivar ${ids}`), paint: () => went.push('arquivadas') },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['run-events.js', 'node-clock.js', 'run-list-model.js', 'flow-model.js', 'flow-term.js', 'flow-stage-model.js', 'home-model.js', 'runs-screen-model.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx, { filename: f });
    const visible = () => [...ctx.runs.values()].filter(r => !r.hidden);
    const pending = Array.from({ length: tickets }, (_, i) => ({ ticketId: 4170 + i, kind: 'spec', since: iso(MIN), missing: [] }));
    ctx.Home = { visible, queue: () => ctx.HomeModel.queue(visible(), pending), status: () => status, unchecked: () => unchecked, retry: () => went.push('tentou de novo'), ui: { icon: () => '', live: () => 'Ao vivo', off: () => '' } };
    vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', 'runs-screen.js'), 'utf8'), ctx, { filename: 'runs-screen.js' });
    ctx.RunsScreen.start();
    const find = q => { const b = Object.values(parts).flatMap(p => p.querySelectorAll()).find(x => Object.entries(q).every(([k, v]) => x.dataset[k] === v)); assert.ok(b, `sem botão ${JSON.stringify(q)}`); return b; };
    return { ctx, went, parts, node: () => node, html: p => part(`rn-${p}`).innerHTML, nums: () => [...part('rn-list').innerHTML.matchAll(/<tr data-id="(\d+)/g)].map(m => m[1]),
        click: (q, e = {}) => { const b = find(q); b.focus(); node.on.click({ target: b, stopPropagation() {}, ...e }); },
        type: v => { const q = part('rn-q'); q.value = v; q.id = 'rn-q'; node.on.input({ target: q }); },
        key: (key, extra = {}) => { const e = { key, stopped: false, preventDefault() {}, stopImmediatePropagation() { this.stopped = true; }, ...extra }; on.keydown(e); return e; } };
}

test('lista: quem espera primeiro, cinco colunas, "sem medição" no lugar de zero e título escapado', () => {
    const t = boot();
    assert.deepEqual(t.nums(), ['4100', '4130', '4090']);
    assert.deepEqual([...t.html('list').matchAll(/<th scope="col" class="rn-(?!c")(\w+)"/g)].map(m => m[1]), ['run', 'stage', 'cost', 'time', 'changed']);
    assert.match(t.html('list'), /sem medição/);
    assert.match(t.html('list'), /&lt;b&gt;Desconto/);
    assert.doesNotMatch(t.html('list'), /<b>Desconto|US\$ 0/);
    assert.match(t.html('foot'), /3 de 3 runs · custo somado US\$ 2, 2 sem medição/);
});

test('filtros: contagem, uma lista por filtro, e o ticket sem run diz que conta só no Início', () => {
    const t = boot({ tickets: 2 });
    assert.deepEqual([...t.html('filters').matchAll(/<span class="num">(\d+)/g)].map(m => +m[1]), [3, 1, 1, 0, 1]);
    assert.equal(t.html('notes'), '');
    t.click({ filter: 'wait' });
    assert.deepEqual(t.nums(), ['4100']);
    assert.match(t.html('notes'), /2 tickets pararam antes de ter run e contam só no Início/);
    t.click({ rn: 'home' });
    assert.ok(t.went.includes('inicio'));
});

test('abrir e voltar: mesmo filtro, busca, ordem e rolagem, com o foco na linha', () => {
    const t = boot();
    t.type('4100'); t.click({ rn: 'sort', col: 'cost' }); t.node().scrollTop = 240;
    t.click({ key: 'r-4100-desconto' });
    assert.ok(t.went.includes('abriu 4100-desconto'));
    t.ctx.runOpen = false; t.ctx.selected = null; t.node().scrollTop = 0;
    t.ctx.RunsScreen.back();
    assert.deepEqual([t.nums(), t.node().scrollTop, t.ctx.location.hash, t.ctx.document.activeElement.dataset.key], [['4100'], 240, '#runs', 'r-4100-desconto']);
    assert.match(t.html('list'), /class="rn-cost" aria-sort="descending"/);
});

test('marcar: as ações só aparecem depois, comparar pede duas, e o filtro desmarca o que saiu da vista', () => {
    const t = boot();
    assert.equal(t.html('actions'), '');
    t.click({ rn: 'pick', id: '4100-desconto' });
    assert.match(t.html('actions'), /1 run marcada[\s\S]*data-key="a-compare" disabled/);
    t.click({ rn: 'pick', id: '4090-cep' }, { shiftKey: true });
    assert.match(t.html('actions'), /3 runs marcadas/);
    t.click({ filter: 'wait' });
    assert.deepEqual([...t.ctx.picked], ['4100-desconto']);
    t.click({ filter: 'all' }); t.click({ rn: 'pick', id: '4090-cep' }); t.click({ rn: 'archive' }); t.click({ rn: 'hide' });
    assert.ok(t.went.includes('arquivar 4100-desconto,4090-cep') && t.went.includes('removeu 4100-desconto,4090-cep'));
    t.click({ rn: 'compare' });
    assert.ok(t.went.includes('comparou 4100-desconto,4090-cep'));
});

test('removidas: ficam fora das contas e têm lista própria', () => {
    const t = boot({ list: [live, { ...done, hidden: true }] });
    assert.deepEqual(t.nums(), ['4130']);
    t.click({ rn: 'hidden' });
    assert.deepEqual(t.nums(), ['4090']);
    assert.match(t.html('list'), /Removida da lista/);
});

test('dia: recolher guarda a escolha, e cada trecho diz etapa, começo e fim', () => {
    const t = boot();
    assert.match(t.html('day'), /class="rn-seg k-run"[^>]*data-tip="Implementação · \d\d:\d\d até agora"/);
    t.click({ rn: 'day' });
    assert.equal(t.ctx.prefs.runsDay, 'closed');
    assert.doesNotMatch(t.html('day'), /rn-seg/);
    assert.doesNotMatch(boot({ prefs: { runsDay: 'closed' } }).html('day'), /rn-seg/);
});

test('sem runs, carregando, falha e busca sem resultado: cada um com a própria frase e o próximo passo', () => {
    assert.match(boot({ list: [] }).html('list'), /Nenhuma run ainda[\s\S]*Começar um ticket/);
    assert.match(boot({ list: [], status: 'loading' }).html('list'), /Carregando as runs/);
    for (const status of ['loading', 'error']) {
        const t = boot({ list: [], status });
        assert.match(t.html('day'), /sem leitura das runs/);
        assert.doesNotMatch(t.html('filters'), /num">0/);
    }
    const down = boot({ list: [], status: 'error' });
    assert.match(down.html('list'), /Não deu para carregar as runs[\s\S]*Tentar de novo/);
    const old = boot({ status: 'error', unchecked: 'O Redmine não respondeu' });
    assert.match(old.html('notes'), /A lista é da última leitura[\s\S]*O Redmine não respondeu/);
    assert.equal(old.nums().length, 3);
    const none = boot();
    none.type('<zzz>');
    assert.match(none.html('list'), /Nada bate com “&lt;zzz&gt;”[\s\S]*Limpar a busca/);
    none.click({ rn: 'clear' });
    assert.equal(none.nums().length, 3);
    none.click({ filter: 'idle' });
    assert.match(none.html('list'), /Nenhuma run neste filtro[\s\S]*Ver todas/);
});

test('atualização automática: não refaz parte igual, e mantém filtro, marcadas e foco', () => {
    const t = boot();
    t.click({ filter: 'wait' }); t.click({ rn: 'pick', id: '4100-desconto' });
    const writes = t.parts['rn-list'].writes;
    t.ctx.RunsScreen.changed();
    assert.equal(t.parts['rn-list'].writes, writes);
    t.ctx.runs.set('4101-x', { ...wait, taskId: '4101-x', ticketId: 4101 });
    t.ctx.RunsScreen.changed();
    assert.deepEqual([t.nums().sort(), [...t.ctx.picked], t.ctx.document.activeElement.dataset.key], [['4100', '4101'], ['4100-desconto'], 'p-4100-desconto']);
});

test('teclas: "/" vai para a busca; as da lista antiga não chegam nela; com a run aberta, nada é tomado', () => {
    const t = boot();
    assert.ok(t.key('/').stopped);
    assert.equal(t.ctx.document.activeElement.id, 'rn-q');
    t.ctx.document.activeElement = null;
    assert.ok(t.key('v').stopped && t.key('j').stopped);
    assert.ok(!t.key('g').stopped && !t.key('/', { metaKey: true }).stopped);
    t.ctx.runOpen = true;
    assert.ok(!t.key('j').stopped);
});

test('ao ligar, a run escolhida na lista antiga é solta, e o link para uma run continua valendo', () => {
    assert.equal(boot({ selected: '4100-desconto' }).ctx.selected, null);
    assert.equal(boot({ list: [], hash: '#run/4100-desconto', prefs: { selected: '4100-desconto' } }).ctx.prefs.selected, '4100-desconto');
});
