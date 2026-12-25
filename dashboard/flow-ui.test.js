// node --test flow-ui.test.js
// Telas Run, Decisão e Gates (public/flow.js) com os globais do script principal simulados: flag,
// "sem medição", escape do texto da run e a ordem das chamadas ao responder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const tick = () => new Promise(r => setImmediate(r));
const min = m => new Date(Date.now() - m * 60000).toISOString();

async function boot({ enabled = true, list = [], fail = () => null, watcher = 'on', get = () => ({ acs: [] }), firstView = 'runs' } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const streams = [], keys = [], clicks = [], calls = [], listeners = {}, classes = new Set(), went = [], views = [];
    // Itens do menu Opções, como o navegador os devolveria: foco e ordem.
    const focused = { id: null };
    const menuItems = () => [...detail.innerHTML.matchAll(/role="menuitem"[^>]*data-fl="(\w+)"/g)].map(m => (items[m[1]] ||= { dataset: { fl: m[1] }, focus() { ctx.document.activeElement = this; } }));
    const items = {};
    // authNotes: campo da caixa de SQL (authorization.js), com o mesmo id em toda run.
    const authNotes = { id: 'authNotes', value: '', defaultValue: '' }, fields = [authNotes];
    const detail = {
        innerHTML: '', scrollTop: 0, contains: () => false, querySelectorAll: sel => (sel.startsWith('.fl-sql') ? fields : sel === '[role="menuitem"]' ? menuItems() : []),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        querySelector: sel => (sel === '[data-fl="answer"]' ? { disabled: / data-fl="answer" disabled>/.test(detail.innerHTML) } : sel.startsWith('.fl') && detail.innerHTML ? { dataset: { task: (/data-task="([^"]*)"/.exec(detail.innerHTML) || [])[1] } } : null),
    };
    const els = { authNotes, detail, view: { scrollTop: 0 }, sbWatcher: { dataset: { tone: watcher } }, 'fl-menu-btn': { focus() { focused.id = 'fl-menu-btn'; } } };
    const ctx = {
        console, Date, Math, JSON, Map, Set, Promise, encodeURIComponent, setImmediate, queueMicrotask, esc,
        setInterval: () => 0, setTimeout: fn => fn(), requestAnimationFrame: () => 0, navigator: {}, location: { origin: '', pathname: '/' },
        MutationObserver: class { observe() {} }, EventSource: class { constructor() { streams.push(this); } addEventListener() {} close() { this.closed = true; } },
        document: { body: { dataset: { view: 'runs' }, classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } }, activeElement: null, querySelector: () => null, addEventListener: (type, fn) => { if (type === 'keydown') keys.push(fn); if (type === 'click') clicks.push(fn); },
            createElement: () => ({ dataset: {}, innerHTML: '', contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener(type, fn) { this[type] = fn; } }) },
        fetch: async url => ({ ok: true, json: async () => ({ enabled }), text: async () => '', url }),
        $: id => els[id] || null, runs: new Map(list.map(r => [r.taskId, r])), selected: list[0]?.taskId, runOpen: false,
        isHidden: () => false, titleOf: r => ({ num: `#${r.taskId}`, text: r.title || 'Título' }), when: () => '24/12', fmtUsd: v => `US$ ${v}`,
        STATUS: { running: 'Em andamento' }, NODE_LABEL: {}, nearBottom: () => true,
        renderStaleBanner() {}, renderDetail() {}, toast: text => went.push(['toast', text]), backToList: () => went.push(['back']),
        select: (id, { open } = {}) => { ctx.selected = id; if (open) ctx.RunFlow.render(ctx.runs.get(id)); },
        // Como em views.js: trocar de visão fecha a run, e Gates avisa a tela.
        Views: { firstView: () => firstView, addView: (...a) => views.push(a), refresh() {}, setView: v => { ctx.document.body.dataset.view = v; went.push(['view', v]); if (v !== 'runs') ctx.RunFlow.leave(); if (v === 'gates') ctx.RunFlow.enterGates(); } },
        Compare: { open: ids => went.push(['compare', [...ids]]) },
        casBody: (id, extra) => JSON.stringify({ expected_state_version: 7, ...extra }),
        api: async (url, opts) => {
            if (!opts) return get(url);
            calls.push([url.replace(/^.*\/runs\/[^/]+/, ''), JSON.parse(opts.body)]);
            const e = fail(url, calls.length);
            if (e) throw new Error(e);
            return {};
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['run-events.js', 'state-version.js', 'node-clock.js', 'run-list-model.js', 'flow-model.js', 'flow-term.js', 'flow.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx, { filename: f });
    }
    await tick();
    const click = (data, role = null) => { const b = { dataset: data, getAttribute: a => (a === 'role' ? role : null) }; listeners.click({ target: { closest: () => b } }); };
    const gatesView = () => ctx.RunFlow.gatesView.render();
    const gclick = data => { const b = { dataset: data }; gatesView().click({ target: { closest: () => b } }); };
    const clickOutside = () => clicks.forEach(fn => fn({ target: { closest: () => null } }));
    const key = (k, over = {}) => { let stopped = false; keys[0]({ key: k, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...over }); return stopped; };
    return { ctx, F: ctx.RunFlow, ctx, went, views, focused, gclick, clickOutside, gates: () => gatesView().innerHTML, active: () => ctx.document.activeElement?.dataset.fl, authNotes, calls, streams, key, detail, classes, click,
        open: (r, tab) => { ctx.RunFlow.enter(tab); return ctx.RunFlow.render(r); },
        note: value => listeners.input({ target: { id: 'fl-note', value } }),
        answer: async () => { click({ fl: 'answer' }); for (let i = 0; i < 6; i++) await tick(); } };
}

const running = { taskId: '4120', status: 'running', kind: 'active', node: 'implement', updatedAt: min(1), title: '<b>Filtro</b>', state: { status: 'running', history: ['fetch_ticket', 'plan'], events: [] } };
const change = { taskId: '4100', status: 'awaiting_approval', kind: 'active', node: 'implement', updatedAt: min(1), state: { status: 'spec-change-pending-approval', history: ['fetch_ticket', 'plan'], events: [],
    spec_change_pending: { id: 'SC-1', timestamp: min(4), posted_at: min(3), ac_affected: ['AC-3'], proposed_behavior: 'Vale o maior', previous_behavior: 'Somam' } } };

test('flag desligada: render devolve false e o detalhe antigo continua', async () => {
    const t = await boot({ enabled: false, list: [running] });
    assert.equal(t.open(running, 'summary'), false);
    assert.equal(t.detail.innerHTML, '');
    assert.equal(t.classes.has('flow-open'), false);
});

test('Run: sem medição nunca vira zero e o texto da run é escapado', async () => {
    const t = await boot({ list: [running, change] });
    assert.equal(t.open(running, 'summary'), true);
    const html = t.detail.innerHTML;
    assert.match(html, /data-screen="run"/);
    assert.match(html, /Custo até agora<\/span><b class="num none">sem medição/);
    assert.doesNotMatch(html, /US\$ 0\b/);
    assert.doesNotMatch(html, /<b>Filtro/);
    assert.match(html, /Precisa de você<\/small><span class="mono fl-dim">#4100/); // a outra run que espera
});

test('Decisão: nada vem escolhido e o botão só libera com uma opção', async () => {
    const t = await boot({ list: [change] });
    t.open(change, 'chat');
    assert.match(t.detail.innerHTML, /A regra do AC-3 muda ou fica como está\?/);
    assert.doesNotMatch(t.detail.innerHTML, /aria-checked="true"/);
    await t.answer();
    assert.equal(t.calls.length, 0);
    t.click({ fl: 'pick', pick: 'change' });
    assert.match(t.detail.innerHTML, /aria-checked="true"[^>]*data-pick="change"/);
});

test('Responder: a nota vai antes; se a decisão falha, repete só ela com o mesmo operation_id', async () => {
    const t = await boot({ list: [change], fail: (url, n) => (n === 2 ? 'Redmine fora' : null) });
    t.open(change, 'chat');
    t.click({ fl: 'pick', pick: 'change' });
    t.note('avise o time');
    await t.answer();
    assert.match(t.detail.innerHTML, /Não foi enviada: Redmine fora/);
    await t.answer();
    assert.deepEqual(t.calls.map(c => c[0]), ['/message', '/api/redmine/comment', '/api/redmine/comment']);
    assert.deepEqual(t.calls[0][1], { message: 'avise o time' });
    assert.equal(t.calls[1][1].action, 'approve');
    assert.equal(t.calls[1][1].expected_state_version, 7);
    assert.ok(t.calls[1][1].operation_id);
    assert.equal(t.calls[1][1].operation_id, t.calls[2][1].operation_id);
    assert.match(t.detail.innerHTML, /Resposta enviada/);
});

test('Spec por aprovar: não aprova sem abrir a spec', async () => {
    const draft = { ...change, taskId: '4190', node: 'fetch_ticket', state: { status: 'spec-draft', history: [], events: [], spec_draft: { since: min(9), spec_path: 'memory/spec/4190-spec.md' } } };
    const t = await boot({ list: [draft] });
    t.open(draft, 'chat');
    t.click({ fl: 'pick', pick: 'ok' });
    await t.answer();
    assert.equal(t.calls.length, 0);
    assert.match(t.detail.innerHTML, /Abra a spec e leia antes de aprovar/);
});

test('Watcher parado: a tela avisa que a resposta só vale quando ele voltar', async () => {
    const t = await boot({ list: [change], watcher: 'off' });
    t.open(change, 'chat');
    assert.match(t.detail.innerHTML, /O watcher está parado neste dashboard/);
});

const HEAD = html => html.slice(html.indexOf('<header'), html.indexOf('</header>'));

test('AC-01 seletor com dois passos: Gates não é passo do fluxo na Run nem na Decisão', async () => {
    const t = await boot({ list: [running, change] });
    for (const [r, tab] of [[running, 'summary'], [change, 'chat']]) {
        t.open(r, tab);
        const html = t.detail.innerHTML, nav = html.slice(html.indexOf('class="fl-switch"'), html.indexOf('</nav>', html.indexOf('class="fl-switch"')));
        assert.deepEqual([...nav.matchAll(/data-to="(\w+)"/g)].map(m => m[1]), ['run', 'decide']);
        assert.doesNotMatch(html, /data-to="gates"|<\/kbd> gates</);
    }
});

test('AC-02 menu Opções: abre, fecha com clique, Esc e clique fora; anda com as setas', async () => {
    const t = await boot({ list: [running] });
    t.open(running, 'summary');
    const isOpen = () => /aria-expanded="true"/.test(HEAD(t.detail.innerHTML)) && /role="menu"/.test(t.detail.innerHTML);
    assert.match(HEAD(t.detail.innerHTML), /aria-haspopup="menu" aria-expanded="false"/);
    assert.equal(isOpen(), false);
    t.click({ fl: 'menu' });
    assert.equal(isOpen(), true);
    assert.equal(t.active(), 'compare');
    for (const [k, to] of [['ArrowDown', 'link'], ['End', 'gates'], ['ArrowDown', 'compare'], ['ArrowUp', 'gates'], ['Home', 'compare']]) { t.key(k); assert.equal(t.active(), to, k); }
    // Os atalhos da tela esperam o menu fechar.
    assert.equal(t.key('a'), true);
    assert.equal(isOpen(), true);
    assert.equal(t.key('Escape'), true);
    assert.equal(isOpen(), false);
    assert.equal(t.focused.id, 'fl-menu-btn');
    assert.deepEqual(t.went, []); // Esc não voltou à lista
    t.key('Escape');
    assert.deepEqual(t.went, [['back']]);
    t.click({ fl: 'menu' }); t.click({ fl: 'menu' });
    assert.equal(isOpen(), false);
    t.click({ fl: 'menu' }); t.clickOutside();
    assert.equal(isOpen(), false);
    t.click({ fl: 'menu' });
    assert.equal(t.key('Tab'), false); // o Tab segue o caminho normal, com o menu fechado
    assert.equal(isOpen(), false);
});

test('AC-03 cabeçalho só com Opções na Run, e Ver a run na Decisão; o resto fica no menu e age igual', async () => {
    const t = await boot({ list: [running, change] });
    const acts = html => [...HEAD(html).slice(HEAD(html).indexOf('fl-actions')).matchAll(/data-fl="(\w+)"/g)].map(m => m[1]);
    t.open(change, 'chat');
    assert.deepEqual(acts(t.detail.innerHTML), ['go', 'menu']);
    t.open(running, 'summary');
    assert.deepEqual(acts(t.detail.innerHTML), ['menu']);
    t.click({ fl: 'menu' });
    assert.deepEqual(acts(t.detail.innerHTML), ['menu', 'compare', 'link', 'classic', 'gates']);
    assert.match(t.detail.innerHTML, /Esta run<[\s\S]*Ver mais<[\s\S]*Configurar</);
    let copied = '';
    t.ctx.navigator.clipboard = { writeText: async text => { copied = text; } };
    t.click({ fl: 'link' }, 'menuitem');
    await tick();
    assert.equal(copied, '/#run/4120');
    assert.deepEqual(t.went, [['toast', 'Link copiado.']]);
    assert.doesNotMatch(t.detail.innerHTML, /role="menu"/); // escolher fecha
    t.click({ fl: 'menu' }); t.click({ fl: 'classic' }, 'menuitem');
    assert.equal(t.F.render(running), false);
});

test('AC-04 comparar abre com a run atual em A e o B por escolher', async () => {
    const t = await boot({ list: [running] });
    t.open(running, 'summary');
    t.click({ fl: 'compare' }, 'menuitem');
    assert.deepEqual(t.went, [['compare', ['4120', '']]]);
    // O modo Comparar de verdade: o lado vazio não passa à frente, e o par da lista continua em ordem de começo.
    const root = { addEventListener() {}, querySelector: () => null, contains: () => false, innerHTML: '' };
    const ctx = { document: { createElement: () => root, querySelector: () => null, addEventListener() {}, activeElement: null }, esc: String, STATUS: {}, NODES: [], when: () => '', titleOf: r => ({ num: `#${r.taskId}`, text: 'x' }),
        runs: new Map([['novo', { taskId: 'novo', updatedAt: min(1) }], ['velho', { taskId: 'velho', updatedAt: min(9) }]]), api: () => new Promise(() => {}), Views: { current: () => 'comparar', refresh() {}, setView() {} } };
    ctx.window = ctx; vm.createContext(ctx);
    for (const f of ['compare-model.js', 'compare.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx);
    const picked = () => [...ctx.Compare.html().matchAll(/<option value="([^"]*)" selected>/g)].map(m => m[1]);
    ctx.Compare.open(['novo', '']);
    assert.deepEqual(picked(), ['novo', '']);
    assert.match(ctx.Compare.html(), /Escolha o Run B para comparar/);
    ctx.Compare.open(['novo', 'velho']);
    assert.deepEqual(picked(), ['velho', 'novo']);
});

test('AC-05 Ajustar gates e G abrem Gates com a volta e a prévia da run; voltar leva à tela de origem', async () => {
    for (const [r, tab, screen] of [[running, 'summary', 'run'], [change, 'chat', 'decide']]) {
        for (const how of ['menu', 'g', 'menu+g']) {
            const t = await boot({ list: [running, change] });
            t.ctx.selected = r.taskId;
            t.open(r, tab);
            if (how !== 'g') t.click({ fl: 'menu' });
            if (how === 'menu') t.click({ fl: 'gates' }, 'menuitem'); else assert.equal(t.key('g'), true);
            assert.deepEqual(t.went, [['view', 'gates']], how);
            assert.match(t.gates(), new RegExp(`Voltar à run[\\s\\S]*Vindo da <b class="mono">#${r.taskId}<`));
            assert.match(t.gates(), new RegExp(`Prévia com a run de onde você veio</span><b class="mono">#${r.taskId}<`));
            if (how === 'g') t.key('Escape'); else t.gclick({ fl: 'gback' });
            assert.match(t.detail.innerHTML, new RegExp(`data-screen="${screen}" data-task="${r.taskId}"`), `${how} ${screen}`);
            assert.equal(t.ctx.document.body.dataset.view, 'runs');
        }
    }
});

test('AC-06 pelo menu lateral: sem volta, prévia da run mais recente que roda ou espera; sem nenhuma, sem marcas', async () => {
    const done = { ...running, taskId: '4999', status: 'committed', kind: 'completed', node: 'commit', updatedAt: min(0), state: { status: 'fully_merged', history: [], events: [] } };
    const t = await boot({ list: [{ ...running, updatedAt: min(5) }, { ...change, updatedAt: min(2) }, done] });
    assert.deepEqual([t.views[0].slice(0, 3), t.views[0][4].create], [['gates', 'Gates', 'Governança'], true]);
    t.ctx.Views.setView('gates');
    assert.doesNotMatch(t.gates(), /Voltar à run/);
    assert.match(t.gates(), /Prévia com a run mais recente<\/span><b class="mono">#4100</);
    assert.match(t.gates(), /Nesta run: parou aqui/);
    assert.equal(t.key('Escape'), false);
    // Depois de vir de uma run, o menu lateral abre de novo sem a barra.
    t.F.enter('summary'); t.ctx.document.body.dataset.view = 'runs'; t.F.render(running); t.key('g');
    assert.match(t.gates(), /Voltar à run/);
    t.ctx.Views.setView('gates');
    assert.doesNotMatch(t.gates(), /Voltar à run/);
    for (const list of [[], [done]]) {
        const e = await boot({ list });
        e.ctx.Views.setView('gates');
        assert.match(e.gates(), /Nenhuma run rodando ou esperando agora/);
        assert.doesNotMatch(e.gates(), /undefined|Nesta run|<li class="(done|now|waiting)"|class="fl-gate (passed|stopped)"/);
        for (const gate of ['plan', 'build', 'churn', 'merge']) { e.gclick({ fl: 'gate', gate }); assert.doesNotMatch(e.gates(), /undefined|Nesta run/); }
    }
});

test('AC-07 Gates abre em Configurar; Histórico tem os 4 indicadores, o tempo por gate e as paradas, com as contas de M.yourTime', async () => {
    const past = { ...running, taskId: '4500', state: { ...running.state, events: [{ ts: min(60), type: 'plan_escalation' }, { ts: min(48), type: 'node_start' }] } };
    const t = await boot({ list: [running, change, past] });
    t.ctx.Views.setView('gates');
    assert.match(t.gates(), /id="fl-g-config" aria-selected="true"/);
    assert.match(t.gates(), /Quando[\s\S]*Valor[\s\S]*Então[\s\S]*Escopo[\s\S]*Todas as runs deste Espectro/);
    assert.match(t.gates(), /O Espectro ainda não lê gates editados nesta tela/);
    assert.doesNotMatch(t.gates(), /Seu tempo por gate|fl-kpi/);
    t.gclick({ fl: 'gtab', tab: 'history' });
    const html = t.gates(), M = t.ctx.FlowModel, time = M.yourTime([running, change, past]);
    assert.match(html, /id="fl-g-history" aria-selected="true"/);
    assert.equal(html.match(/class="fl-kpi"/g).length, 4);
    assert.match(html, new RegExp(`Runs esperaram você em 7 dias</span><b class="num wait">${M.dur(time.total)}<`));
    assert.equal(M.dur(time.total), '16 min');
    assert.match(html, /Gate mais lento<\/span><b class="num wait">G-Plano<\/b><small>você leva 12 min/);
    assert.match(html, /Parada agora<\/span><b class="num wait">#4100<\/b><small>G-SpecChange há 4 min/);
    assert.match(html, /Seu tempo por gate[\s\S]*data-gate="plan">G-Plano[\s\S]*?12 min<\/td><td class="num">12 min[\s\S]*Últimas paradas[\s\S]*#4100[\s\S]*#4500/);
    assert.doesNotMatch(html, /Todas as runs deste Espectro/);
    t.gclick({ fl: 'open', id: '4500' });
    assert.match(t.detail.innerHTML, /data-screen="run" data-task="4500"/);
});

test('Gates com Run Leve na prévia: o caminho mostra também o gate que ela pula; as setas trocam de aba ao chegar', async () => {
    const light = { ...running, state: { ...running.state, light: { started_at: min(9) } } };
    const t = await boot({ list: [light] });
    t.open(light, 'summary');
    assert.doesNotMatch(t.detail.innerHTML, /data-gate="plan"/);
    t.key('g');
    t.gclick({ fl: 'gate', gate: 'plan' });
    assert.match(t.gates(), /class="fl-gate skipped" data-fl="gate" data-gate="plan" aria-pressed="true"/);
    assert.match(t.gates(), /Nesta run: não roda\./);
    assert.equal(t.key('ArrowRight'), true);
    assert.match(t.gates(), /id="fl-g-history" aria-selected="true"/);
});

test('AC-08 losango na trilha da Run abre Configurar com esse gate escolhido e a volta', async () => {
    const t = await boot({ list: [running, change] });
    t.open(running, 'summary');
    assert.match(t.detail.innerHTML, /data-fl="gate" data-gate="merge"/);
    t.click({ fl: 'gate', gate: 'merge' });
    assert.match(t.gates(), /Voltar à run/);
    assert.match(t.gates(), /id="fl-g-config" aria-selected="true"/);
    assert.match(t.gates(), /data-gate="merge" aria-pressed="true"/);
    assert.equal(t.gates().match(/aria-pressed="true"/g).length, 1);
    assert.match(t.gates(), /id="fl-gate-h"><span class="mono fl-dim">G-Merge</);
});

test('AC-09 desligada, Gates não entra no menu nem abre por link direto ou por ter sido a última tela', async () => {
    const off = await boot({ enabled: false, list: [running], firstView: 'gates' });
    assert.deepEqual([off.views, off.went], [[], []]);
    const direct = await boot({ list: [running], firstView: 'gates' });
    assert.deepEqual(direct.went, [['view', 'gates']]);
});

test('Gates com o PR recusado: o G-Merge diz isso, e não que ainda está armado', async () => {
    const r = { ...running, status: 'committed', kind: 'has_pr', node: 'commit', state: { status: 'committed', history: ['fetch_ticket', 'plan'], events: [], pull_request: { app: { url: 'https://x/pull/7', status: 'DECLINED' } } } };
    const t = await boot({ list: [r] });
    t.open(r, 'summary'); t.key('g');
    assert.match(t.gates(), /id="fl-gate-h"><span class="mono fl-dim">G-Merge</);
    assert.match(t.gates(), /Nesta run: PR recusado\./);
    assert.doesNotMatch(t.gates(), /Nesta run: armado/);
    t.gclick({ fl: 'gtab', tab: 'history' });
    assert.match(t.gates(), /O G-Merge fica de fora/);
});

test('Gates antes de as runs chegarem: avisa que carrega, sem dizer que não há nenhuma', async () => {
    const t = await boot({ list: [] });
    t.ctx.lastRunsHash = '';
    t.ctx.Views.setView('gates');
    for (const tab of ['config', 'history']) { t.gclick({ fl: 'gtab', tab }); assert.match(t.gates(), /Carregando as runs…/); assert.doesNotMatch(t.gates(), /Nenhuma run|nenhuma parada/); }
    t.ctx.lastRunsHash = '[]';
    t.gclick({ fl: 'gtab', tab: 'config' });
    assert.match(t.gates(), /Nenhuma run rodando ou esperando/);
});

test('recarregar em Gates: avisa até o servidor responder; com a flag desligada, volta para Runs', async () => {
    const seen = async enabled => {
        const t = await boot({ enabled, list: [running], firstView: 'gates' });
        t.ctx.document.body.dataset.view = 'runs';
        const wait = t.F.probe();
        const during = [t.ctx.document.body.dataset.view, t.ctx.$('view').innerHTML];
        await wait;
        return [during, t.ctx.document.body.dataset.view];
    };
    const on = await seen(true), off = await seen(false);
    for (const [during] of [on, off]) { assert.equal(during[0], 'gates'); assert.match(during[1], /role="status">Carregando Gates…/); }
    assert.deepEqual([on[1], off[1]], ['gates', 'runs']);
});

test('Detalhe completo: o foco vai para o botão que volta à tela nova', async () => {
    const t = await boot({ list: [running] });
    t.open(running, 'summary');
    const back = { focus() { t.focused.id = 'modern'; }, insertAdjacentHTML() {} }, find = t.detail.querySelector;
    t.detail.querySelector = sel => (sel === '[data-fl="modern"]' ? back : find(sel));
    t.click({ fl: 'classic' });
    await tick();
    assert.equal(t.focused.id, 'modern');
});

test('index.html: as telas novas entram antes do detalhe antigo e fecham com a run', () => {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    const body = html.slice(html.indexOf('function renderDetail()'));
    const hook = body.indexOf('if (window.RunFlow?.render(r)) return;');
    assert.ok(hook > 0 && hook < body.indexOf('const ex = explanation(r)'), 'render das telas novas vem antes do detalhe');
    assert.match(body, /if \(!runOpen \|\| !runs\.get\(selected\)\) window\.RunFlow\?\.leave\(\);/);
    assert.ok(html.indexOf('src="flow-model.js"') > 0 && html.indexOf('src="flow-model.js"') < html.indexOf('src="flow.js"'));
});

test('Resposta enviada some quando a run para de novo no mesmo status', async () => {
    const build = { ...change, taskId: '4300', status: 'failed', preBuild: { status: 'failed', errors: ['x'], at: min(9) }, state: { status: 'pre-build-failed', history: ['fetch_ticket', 'plan'], events: [] } };
    const t = await boot({ list: [build] });
    t.open(build, 'chat');
    t.click({ fl: 'pick', pick: 'retry' });
    await t.answer();
    assert.match(t.detail.innerHTML, /Resposta enviada/);
    t.F.render(build);
    assert.match(t.detail.innerHTML, /Resposta enviada/); // mesma parada: continua
    build.preBuild = { ...build.preBuild, at: min(0) }; // compilou de novo e falhou
    t.F.render(build);
    assert.match(t.detail.innerHTML, /O projeto já não compilava/);
});

test('detalhe completo e volta; sair fecha o terminal ao vivo e limpa a classe do body', async () => {
    const t = await boot({ list: [running] });
    t.open(running, 'summary');
    assert.equal(t.classes.has('flow-open'), true);
    assert.equal(t.streams.length, 1);
    t.click({ fl: 'classic' });
    assert.equal(t.F.render(running), false);
    assert.equal(t.classes.has('flow-open'), false);
    assert.equal(t.streams[0].closed, true);
    t.click({ fl: 'modern' });
    assert.equal(t.F.render(running), true);
    t.F.leave();
    assert.equal(t.classes.has('flow-open'), false);
    assert.deepEqual(t.streams.map(s => s.closed), [true, true]);
});

test('atalhos só agem com a tela aberta: G abre os gates e o detalhe antigo não recebe a tecla', async () => {
    const t = await boot({ list: [running] });
    assert.equal(t.key('g'), false);
    t.open(running, 'summary');
    assert.equal(t.key('g'), true);
    assert.deepEqual(t.went, [['view', 'gates']]);
    assert.equal(t.key('k', { ctrlKey: true }), false); // ⌘K continua com a busca
});

test('caixa de SQL: a nota digitada fica no redesenho da mesma run e não passa para outra', async () => {
    const sql = id => ({ ...change, taskId: id, state: { status: 'authorization-pending', history: ['fetch_ticket', 'plan'], events: [], pending_authorization: { id: `AUTH-${id}`, summary: 'SQL' } } });
    const a = sql('4401'), b = sql('4402');
    const t = await boot({ list: [a, b] });
    t.open(a, 'chat');
    const writes = [];
    Object.defineProperty(t.authNotes, 'value', { get: () => 'nota do 4401', set: v => writes.push(v) });
    a.title = 'mudou';
    t.F.render(a);
    assert.deepEqual(writes, ['nota do 4401']);
    t.open(b, 'chat');
    assert.match(t.detail.innerHTML, /data-task="4402"/);
    assert.deepEqual(writes, ['nota do 4401']); // nada escrito na run 4402
});

test('correção por IA cancelada devolve a pergunta', async () => {
    const build = { ...change, taskId: '4301', status: 'failed', preBuild: { status: 'failed', errors: ['x'], at: min(9) }, state: { status: 'pre-build-failed', history: [], events: [] } };
    const t = await boot({ list: [build] });
    t.open(build, 'chat');
    t.click({ fl: 'pick', pick: 'ai' });
    await t.answer();
    assert.match(t.detail.innerHTML, /A IA está corrigindo/);
    build.preBuild.aiFix = { status: 'cancelled', finishedAt: new Date(Date.now() + 1000).toISOString() };
    t.F.render(build);
    assert.match(t.detail.innerHTML, /1 erro de compilação que não veio desta run/);
});

test('Gates: o gate em que a run parou abre com o estado dele, em toda parada e em run concluída', async () => {
    const waiting = ['spec-invalid', 'spec-draft', 'spec-pending-approval', 'plan-escalation', 'pre-build-failed', 'spec-change-pending-approval', 'spec-change-rejected', 'churn-escalation',
        'spec-drift', 'authorization-pending', 'blocked', 'escalated', 'needs_human_review', 'session_limit', 'interrupted', 'state_corrupted']
        .map(status => ({ ...change, taskId: status, status: 'needs_human_review', state: { status, history: ['fetch_ticket', 'plan'], events: [] } }));
    const done = (id, status, over = {}) => ({ ...running, taskId: id, status: 'committed', kind: 'completed', node: 'commit', ...over, state: { status, history: ['fetch_ticket', 'plan'], events: [] } });
    const finished = [done('pr-aberto', 'committed', { kind: 'has_pr', pr_url: 'https://x/1' }), done('mesclado', 'fully_merged'), done('devolvido', 'handed_back_qa'), done('sem-pr', 'committed')];
    for (const r of [...waiting, ...finished]) {
        const t = await boot({ list: [r] });
        t.open(r, 'summary');
        t.key('g'); // tela Gates sem gate escolhido
        for (const gate of [null, 'spec', 'plan', 'build', 'spec-change', 'churn', 'drift', 'sql', 'agent', 'session', 'merge']) {
            if (gate) t.gclick({ fl: 'gate', gate });
            const html = t.gates();
            assert.doesNotMatch(html, /undefined/, `${r.taskId} · ${gate || 'ao abrir'}`);
            if (!gate && (waiting.includes(r) || r.taskId === 'pr-aberto')) assert.match(html, /Nesta run: parou aqui/, r.taskId);
        }
    }
});

test('Terminal: run terminada abre na última etapa gravada; escolher etapa troca a transcrição', async () => {
    const seen = [], at = m => ({ startedAt: min(m + 2), finishedAt: min(m), status: 'success' });
    const done = { ...running, status: 'committed', kind: 'completed', node: 'commit', state: { status: 'committed', history: ['fetch_ticket', 'plan'], events: [],
        transcripts: [{ nodeId: 'verify', attempt: 1, ...at(5) }, { nodeId: 'test', attempt: 1, ...at(30) }, { nodeId: 'test', attempt: 2, ...at(20) }] } };
    const t = await boot({ list: [done], get: url => {
        if (!url.includes('/transcript/')) return { acs: [] };
        const id = url.split('/').pop(); seen.push(id);
        return { metadata: at(5), conversation: [{ role: 'assistant', source: 'main', content: `[tool_use Bash] {"command":"rodar ${id} <b>"}` }] };
    } });
    t.open(done, 'summary');
    for (let i = 0; i < 4; i++) await tick();
    assert.match(t.detail.innerHTML, /Terminal · Verificação/);
    assert.match(t.detail.innerHTML, /rodar verify-1 &lt;b&gt;/);
    t.click({ fl: 'step', step: 'test' });
    for (let i = 0; i < 4; i++) await tick();
    assert.match(t.detail.innerHTML, /rodar test-2/);
    assert.match(t.detail.innerHTML, /<select id="fl-att"/);
    t.click({ fl: 'step', step: 'verify' });
    assert.deepEqual(seen, ['verify-1', 'test-2']); // transcrição gravada não muda: uma leitura só
});

test('tempo e custo: só com medição; a curva some quando a soma não bate com o total', () => {
    const M = require('./public/flow-model.js'), tr = (m, usd) => ({ nodeId: 'plan', attempt: 1, finishedAt: min(m), tokenUsage: { cost_usd: usd } });
    const run = { status: 'committed', kind: 'completed', updatedAt: min(0), state: { status: 'committed', started_at: min(100), events: [], cost_tracking: { totals: { duration_ms: 40 * 60000 } }, transcripts: [tr(1, 1), tr(9, 2), tr(5, 3)] } };
    const t = M.timeSplit(run);
    assert.equal(Math.round(t.work / 60000), 40);
    assert.equal(t.work + t.you + t.rest, t.total);
    assert.equal(M.timeSplit({ ...run, state: { ...run.state, started_at: null } }), null);
    assert.equal(M.timeSplit({ ...run, state: { ...run.state, cost_tracking: null } }).work, null);
    assert.equal(M.timeSplit({ ...run, state: { ...run.state, cost_tracking: { totals: { duration_ms: 0 } } } }).work, null);
    // Parada sem fim gravado: a espera não vira 0%.
    const lost = M.timeSplit({ ...run, state: { ...run.state, events: [{ ts: min(50), type: 'churn_escalation' }] } });
    assert.equal(lost.you, null);
    assert.equal(lost.work + lost.rest, lost.total);
    assert.deepEqual(M.costCurve(run, 6).map(p => p.usd), [2, 5, 6]);
    assert.equal(M.costCurve(run, 9), null);
});

test('moldura: já nasce ligada, desliga e volta; desligada, o menu fica como era', () => {
    const src = fs.readFileSync(path.join(__dirname, 'public', 'flow-shell.js'), 'utf8'), classes = new Set(), els = {}, attrs = new Map();
    const mark = { get outerHTML() { return this.html; }, set outerHTML(v) { this.html = v; }, html: '<svg lente>' };
    els.appStatus = els.tabs = { addEventListener() {} };
    els.sbWatcher = { addEventListener() {}, setAttribute: (k, v) => attrs.set(k, v), removeAttribute: k => attrs.delete(k),
        insertAdjacentHTML: () => { els.flStatus = { dataset: {}, innerHTML: '', remove() { delete els.flStatus; } }; } };
    const health = els.whb = { at: 'navFoot' };
    for (const id of ['wctl', 'wctlFacts']) els[id] = { after: el => { el.at = id; } };
    const ctx = { $: id => els[id] || null, runs: new Map([[running.taskId, running]]), isHidden: () => false, titleOf: r => ({ num: '#4120', text: r.title }), esc: v => String(v).replace(/</g, '&lt;'),
        fmtUsd: v => `US$ ${v}`, needsYou: r => r.status === 'failed', setInterval: () => 0, Date, Map, RunListModel: { kpis: () => ({ cost7: null }) },
        document: { hidden: false, body: { classList: { toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)) } }, querySelector: sel => (sel === '.app-brand svg' ? mark : null) } };
    ctx.window = ctx; ctx.FlowModel = require('./public/flow-model.js');
    vm.runInNewContext(src, ctx);
    assert.deepEqual([ctx.FlowShell.isOn(), mark.html], [true, '<svg lente>']);
    assert.ok(classes.has('flow-on'));
    assert.match(ctx.FlowShell.navHtml(), /data-fl-run="4120"[\s\S]*&lt;b>Filtro/);
    assert.match(els.flStatus.innerHTML, /1 rodando · 0 esperando você[\s\S]*sem medição/);
    // A saúde do watcher sai do menu e entra no painel dele.
    assert.equal(health.at, 'wctlFacts');
    // "Esperando você": sem as telas novas, a conta da lista de runs; com elas, a do "Decidir".
    const odd = { ...running, taskId: '4210', status: 'planned', state: { ...running.state, status: 'state_corrupted' } };
    assert.ok(ctx.FlowModel.isWaiting(odd));
    ctx.runs.set('4210', odd);
    assert.equal(ctx.FlowShell.waiting(), 0);
    ctx.RunFlow = { isOn: () => true };
    assert.equal(ctx.FlowShell.waiting(), 1);
    ctx.FlowShell.set(false);
    assert.equal(ctx.FlowShell.navHtml(), '');
    assert.match(mark.html, /viewBox="0 0 28 28"/);
    assert.deepEqual([classes.size, els.flStatus, attrs.size, health.at], [0, undefined, 0, 'wctl']);
    ctx.FlowShell.set(true);
    assert.equal(mark.html, '<svg lente>');
});

test('Terminal: etapa concluída não aparece como falha; saída aberta continua aberta no redesenho', async () => {
    const meta = { startedAt: min(9), finishedAt: min(4), status: 'failed' };
    const done = { ...running, status: 'committed', kind: 'completed', node: 'commit', nodes: { commit: 'done' }, state: { status: 'committed', history: [], events: [], transcripts: [{ nodeId: 'commit', attempt: 1, messages: 40, ...meta }] } };
    const t = await boot({ list: [done], get: url => (url.includes('/transcript/') ? { metadata: meta, conversation: [
        { role: 'assistant', source: 'main', content: '[tool_use Bash] {"command":"git push","description":"Envia"}' }, { role: 'tool', source: 'main', content: '[tool_result] saída do push' }] } : { acs: [] }) });
    t.open(done, 'summary');
    for (let i = 0; i < 4; i++) await tick();
    assert.match(t.detail.innerHTML, /Merge terminou em 5 min[\s\S]*a etapa foi concluída/);
    assert.doesNotMatch(t.detail.innerHTML, /terminou com falha/);
    assert.doesNotMatch(t.detail.innerHTML, /saída do push/);
    t.click({ fl: 'out', id: '1' });
    assert.match(t.detail.innerHTML, /saída do push/);
    done.nodes = { commit: 'pending' };
    t.F.render(done);
    assert.match(t.detail.innerHTML, /terminou com falha/);
    assert.match(t.detail.innerHTML, /saída do push/);
    t.click({ fl: 'out', id: '1' });
    assert.doesNotMatch(t.detail.innerHTML, /saída do push/);
});

test('link direto: a run do link vence a última vista, mesmo com as runs chegando antes do ux.js', () => {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8'), line = /^try \{ prefs\.selected = .*$/m.exec(html)[0];
    const pick = hash => { const ctx = { prefs: { selected: 'antiga' }, location: { hash } }; vm.runInNewContext(line, ctx); return ctx.prefs.selected; };
    assert.deepEqual([pick('#run/43-x%20y'), pick(''), pick('#prs'), pick('#run/%E0%A4%A')], ['43-x y', 'antiga', 'antiga', 'antiga']);
});

// ---------------------------------------------------------------- recusa do QA
const rejected = { taskId: '4060', status: 'committed', node: 'commit', archived: true, updatedAt: min(300), qaRejected: true, qaCycles: { main: null, cycles: [], pending: { note: 'O aviso <b>continua</b> aparecendo.', rejected_at: min(120) } },
    state: { status: 'committed', node: 'commit', history: ['fetch_ticket', 'plan', 'implement', 'review', 'test', 'verify', 'commit'], events: [], pull_request: { api: { url: 'https://bitbucket.org/a/b/pull-requests/1', status: 'OPEN' } } } };
test('recusa do QA: a Decisão mostra o comentário, avisa do Redmine e manda corrigir pela rota que já existe', async () => {
    const t = await boot({ list: [rejected] });
    t.open(rejected, 'chat');
    assert.match(t.detail.innerHTML, /<blockquote[^>]*>O aviso &lt;b&gt;continua&lt;\/b&gt; aparecendo\./);
    assert.match(t.detail.innerHTML, /O ticket muda na hora no Redmine/);
    assert.deepEqual(t.calls, []);
    t.click({ fl: 'pick', pick: 'fix' });
    assert.match(t.detail.innerHTML, /data-fl="answer"[^>]*>[\s\S]*?Mandar corrigir/);
    await t.answer();
    assert.equal(t.calls.length, 1);
    assert.equal(t.calls[0][0], '/retry-qa-rejection');
    assert.equal(t.calls[0][1].expected_state_version, 7);
    assert.ok(t.calls[0][1].operation_id);
    assert.equal(t.F.isAnswered(rejected), true);
});
test('recusa do QA: se a rota falhar, a pergunta continua aberta e repetir usa a mesma operação', async () => {
    let fails = 1;
    const t = await boot({ list: [rejected], fail: () => (fails-- > 0 ? 'o Redmine não respondeu' : null) });
    t.open(rejected, 'chat'); t.click({ fl: 'pick', pick: 'fix' });
    await t.answer();
    assert.equal(t.F.isAnswered(rejected), false);
    assert.match(t.detail.innerHTML, /o Redmine não respondeu/);
    await t.answer();
    assert.equal(t.calls[0][1].operation_id, t.calls[1][1].operation_id);
    assert.equal(t.F.isAnswered(rejected), true);
});

test('Run com PR fechado sem merge: topo, resumo e trilha dizem a mesma coisa', async () => {
    const r = { ...running, status: 'committed', kind: 'has_pr', node: 'commit', pr_url: 'https://x/pull/7', state: { status: 'committed', history: ['fetch_ticket', 'plan'], events: [], pull_request: { app: { url: 'https://x/pull/7', status: 'DECLINED' } } } };
    const t = await boot({ list: [r] });
    t.open(r, 'summary');
    const html = t.detail.innerHTML;
    assert.match(html, /<span class="fl-chip wait"><i aria-hidden="true"><\/i>PR recusado/);
    assert.match(html, /nenhum<\/b><small>o PR foi fechado sem merge/);
    assert.match(html, /O PR foi fechado sem merge e a run está parada/);
    assert.doesNotMatch(html, /o caminho terminou|PR esperando você|espera o seu merge/);
});

test('recusa do QA com o watcher parado: diz que o ticket muda na hora, sem falar em resposta guardada', async () => {
    const t = await boot({ list: [rejected], watcher: 'off' });
    t.open(rejected, 'chat'); t.click({ fl: 'pick', pick: 'fix' });
    assert.match(t.detail.innerHTML, /O ticket muda no Redmine na hora, mas a correção só começa quando ele voltar/);
    assert.doesNotMatch(t.detail.innerHTML, /fica guardada/);
    await t.answer();
    assert.match(t.detail.innerHTML, /A correção só começa quando ele voltar/);
    assert.doesNotMatch(t.detail.innerHTML, /fica guardada/);
});

test('Esc: run aberta pelo Início volta ao Início; pela lista, volta às runs', async () => {
    const t = await boot({ list: [rejected] }), went = [];
    t.ctx.Home = { back: () => went.push('início'), changed() {} }; t.ctx.backToList = () => went.push('runs');
    t.open(rejected, 'chat'); t.F.cameFromHome();
    assert.match(t.detail.innerHTML, /voltar ao Início/);
    t.key('Escape');
    t.F.leave(); t.open(rejected, 'chat');
    assert.match(t.detail.innerHTML, /voltar às runs/);
    t.key('Escape');
    assert.deepEqual(went, ['início', 'runs']);
});
