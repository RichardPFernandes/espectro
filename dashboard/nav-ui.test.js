// node --test nav-ui.test.js
// Navegação lateral (design Espectro, AppNav) no harness de DOM do dashboard (vm, sem browser):
// grupos recolhíveis, estado em prefs.navClosed, grupo reaberto ao entrar numa visão e soma
// das pendências no grupo recolhido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, 'public', 'views.js'), 'utf8');

function element(id) {
    return {
        id, listeners: {}, dataset: {}, hidden: false, html: '', children: [],
        attributes: {}, classList: { add() {}, remove() {}, toggle() {} },
        setAttribute(n, v) { this.attributes[n] = String(v); }, removeAttribute(n) { delete this.attributes[n]; },
        append() {}, appendChild() {}, replaceChildren() {}, closest() { return null; }, scrollIntoView() {},
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        querySelector() { return null; }, querySelectorAll() { return []; },
        focus() {},
        set innerHTML(v) { this.html = String(v); },
        get innerHTML() { return this.html; },
        set textContent(v) { this.text = String(v); },
        get textContent() { return this.text || ''; },
    };
}

function boot({ prefs = {}, waiting = 0, hash = '' } = {}) {
    const els = new Map();
    const $ = id => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); };
    const location = { hash, pathname: '/' };
    const runs = new Map(Array.from({ length: waiting }, (_, i) => [`t${i}`, { taskId: `t${i}` }]));
    let saved = 0;
    const context = {
        window: { addEventListener() {} }, location, prefs, selected: null, runs, NODES: [],
        visibleRuns: () => [], isHidden: () => false, needsYou: () => true,
        history: { replaceState(_s, _t, url) { location.hash = url.startsWith('#') ? url : ''; } },
        document: { head: element('head'), body: { dataset: {}, appendChild() {} }, activeElement: null, createElement: element },
        $, persist() { saved++; }, requestAnimationFrame: cb => setTimeout(cb, 0), setTimeout, clearTimeout, Date, URL,
        fetch: async () => ({ ok: false, json: async () => ({}) }), api: async () => ({}),
    };
    vm.createContext(context);
    vm.runInContext(SRC, context, { filename: 'views.js' });
    const tabs = () => $('tabs').innerHTML;
    // Fatia do HTML de um grupo: do botão do cabeçalho até o fim do seu tablist.
    const group = name => {
        const html = tabs();
        const at = html.indexOf(`data-nav-group="${name}"`);
        assert.ok(at >= 0, `grupo ${name} ausente`);
        return html.slice(at, html.indexOf('</div>', at));
    };
    const clickGroup = name => {
        const expanded = /aria-expanded="true"/.test(group(name));
        const btn = { dataset: { navGroup: name }, getAttribute: a => (a === 'aria-expanded' ? String(expanded) : null) };
        const target = { closest: sel => (sel === '[data-nav-group]' ? btn : null) };
        for (const fn of $('tabs').listeners.click) fn({ target });
    };
    return { context, tabs, group, clickGroup, setView: v => context.window.Views.setView(v), saved: () => saved };
}

test('nav: grupos na ordem das áreas do AppNav, com aria-controls e tablist por grupo', () => {
    const ui = boot();
    ui.setView('runs');
    const names = [...ui.tabs().matchAll(/data-nav-group="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(names, ['Trabalho', 'Operação', 'Conhecimento', 'Agentes e modelos', 'Plataforma']);
    assert.match(ui.group('Agentes e modelos'), /aria-controls="nav-agentes-e-modelos"/);
    assert.match(ui.tabs(), /id="nav-agentes-e-modelos" role="tablist" aria-orientation="vertical"/);
    assert.match(ui.group('Agentes e modelos'), /data-view="roteamento"/);
    assert.match(ui.tabs(), /data-view="runs" aria-selected="true"/);
});

test('nav: sem escolha salva, abertos só Trabalho e o grupo da visão atual (padrão do AppNav)', () => {
    const ui = boot();
    ui.setView('runs');
    assert.match(ui.group('Trabalho'), /aria-expanded="true"/);
    for (const g of ['Operação', 'Conhecimento', 'Agentes e modelos', 'Plataforma']) assert.match(ui.group(g), /aria-expanded="false"/);
    assert.match(ui.tabs(), /<div class="nav-group has-current" role="group" aria-labelledby="nav-trabalho-h">/);
    ui.setView('roteamento');
    assert.match(ui.group('Agentes e modelos'), /aria-expanded="true"/);
    assert.match(ui.group('Trabalho'), /aria-expanded="true"/);
    assert.match(ui.tabs(), /<div class="nav-group" role="group" aria-labelledby="nav-trabalho-h">/);
    ui.setView('runs');
    assert.match(ui.group('Agentes e modelos'), /aria-expanded="false"/);
});

test('nav: recolher persiste em prefs.navClosed e esconde os itens; abrir de novo desfaz', () => {
    const ui = boot();
    ui.setView('runs');
    const before = ui.saved();
    ui.clickGroup('Trabalho');
    assert.equal(ui.context.prefs.navClosed['Trabalho'], true);
    assert.ok(ui.saved() > before);
    assert.match(ui.group('Trabalho'), /aria-expanded="false"/);
    assert.match(ui.tabs(), /id="nav-trabalho" role="tablist"[^>]* hidden>/);
    ui.clickGroup('Trabalho');
    assert.equal(ui.context.prefs.navClosed['Trabalho'], false);
    assert.match(ui.group('Trabalho'), /aria-expanded="true"/);
    assert.doesNotMatch(ui.tabs(), /id="nav-trabalho" role="tablist"[^>]* hidden>/);
    // Grupo recolhido por padrão: abrir grava false e ele fica aberto fora da visão dele.
    ui.clickGroup('Plataforma');
    assert.equal(ui.context.prefs.navClosed['Plataforma'], false);
    assert.doesNotMatch(ui.tabs(), /id="nav-plataforma" role="tablist"[^>]* hidden>/);
});

test('rodapé de status: atalhos da visão atual no botão de ajuda (#helpBtn)', () => {
    const ui = boot();
    ui.setView('runs');
    assert.match(ui.context.$('helpBtn').textContent, /J K navegar/);
    ui.setView('versao');
    assert.equal(ui.context.$('helpBtn').textContent, '⌘K buscar · R atualizar · ? atalhos · Esc fechar');
});

test('nav: o grupo da visão atual também recolhe; entrar numa visão reabre o grupo dela', () => {
    const ui = boot();
    ui.setView('versao');
    ui.clickGroup('Plataforma');
    assert.match(ui.group('Plataforma'), /aria-expanded="false"/);
    ui.setView('runs');
    ui.setView('computador');
    assert.match(ui.group('Plataforma'), /aria-expanded="true"/);
    assert.equal(ui.context.prefs.navClosed['Plataforma'], undefined);
});

test('nav: na carga, o grupo da visão salva abre mesmo se estava recolhido', () => {
    const ui = boot({ prefs: { view: 'versao', navClosed: { Plataforma: true, Conhecimento: true } } });
    ui.setView('versao');
    assert.match(ui.group('Plataforma'), /aria-expanded="true"/);
    assert.match(ui.group('Conhecimento'), /aria-expanded="false"/);
});

test('nav: grupo recolhido mostra a soma do que pede você; aberto, a soma fica no item', () => {
    const ui = boot({ waiting: 2 });
    ui.setView('versao');
    assert.doesNotMatch(ui.group('Trabalho').split('</button>')[0], /nav-count/);
    ui.clickGroup('Trabalho');
    assert.match(ui.group('Trabalho').split('</button>')[0], /<span class="nav-count" title="2 pedem você">2<\/span>/);
    // grupo sem Runs não soma nada
    ui.clickGroup('Operação');
    assert.doesNotMatch(ui.group('Operação').split('</button>')[0], /nav-count/);
});

test('nav: repintura ao vivo devolve o foco ao cabeçalho de grupo que estava focado', () => {
    const ui = boot({ waiting: 1 });
    ui.setView('runs');
    const tabsEl = ui.context.$('tabs');
    let focusedSel = null;
    tabsEl.querySelector = sel => ({ focus() { focusedSel = sel; } });
    ui.context.document.activeElement = { closest: sel => (sel.endsWith('[data-nav-group]') ? { dataset: { navGroup: 'Plataforma' } } : null) };
    // muda o HTML (um run a mais pedindo você) como um evento ao vivo faria
    ui.context.runs.set('novo', { taskId: 'novo' });
    ui.context.window.Views.setView('runs');
    assert.equal(focusedSel, '[data-nav-group="Plataforma"]');
});

test('nav: itens e rótulos do AppNav da onda 1; Coordenação fora e #coordenacao cai em Runs', () => {
    const ui = boot();
    ui.setView('runs');
    const items = [...ui.tabs().matchAll(/data-view="([^"]+)"[^>]*>(?:<svg[\s\S]*?<\/svg>)<span>([^<]+)</g)].map(m => `${m[1]}:${m[2]}`);
    assert.deepEqual(items, ['runs:Runs', 'comparar:Comparar runs', 'redmine:Tickets', 'prs:Pull requests', 'metricas:Relatório semanal',
        'padroes:Padrões de falha', 'grafo:Knowledge Graph', 'roteamento:Roteamento', 'versao:Sistema', 'computador:Este computador']);
    assert.doesNotMatch(ui.tabs(), /coordenacao/);
    ui.setView('coordenacao');
    assert.equal(ui.context.window.Views.current(), 'runs');
    assert.equal(ui.context.prefs.view, 'runs');
});

test('nav: pref salva em #coordenacao abre Runs na carga', () => {
    const ui = boot({ prefs: { view: 'coordenacao' } });
    assert.equal(ui.context.window.Views.current(), 'runs');
});

test('nav: #coordenacao na carga abre Runs e limpa o hash e a pref antigos', () => {
    const ui = boot({ hash: '#coordenacao', prefs: { view: 'coordenacao' } });
    assert.equal(ui.context.window.Views.current(), 'runs');
    assert.equal(ui.context.location.hash, '');
    assert.equal(ui.context.prefs.view, 'runs');
});

test('nav: #run/<id> na carga fica intacto mesmo com pref antiga em coordenacao', () => {
    const ui = boot({ hash: '#run/t1', prefs: { view: 'coordenacao' } });
    assert.equal(ui.context.window.Views.current(), 'runs');
    assert.equal(ui.context.location.hash, '#run/t1');
    assert.equal(ui.context.prefs.view, 'runs');
});

test('nav: "Tickets e PRs" saiu do menu e #tickets cai em Tickets (PRI-325/PRI-326)', () => {
    const ui = boot({ hash: '#tickets' });
    assert.equal(ui.context.window.Views.current(), 'redmine');
    assert.doesNotMatch(ui.tabs(), /data-view="tickets"/);
    ui.setView('tickets');
    assert.equal(ui.context.window.Views.current(), 'redmine');
});

// Views.addView (PRI-361): aba que só existe quando o servidor a liga.
test('addView: entra no grupo Operação uma única vez e some do menu se nunca for chamada', () => {
    const ui = boot();
    ui.setView('runs');
    assert.ok(!/data-view="verificacoes-ui"/.test(ui.tabs()));
    ui.context.window.Views.addView('verificacoes-ui', 'Verificações de UI', 'Operação', 'M0 0');
    ui.context.window.Views.addView('verificacoes-ui', 'Verificações de UI', 'Operação', 'M0 0');
    assert.equal(ui.tabs().match(/data-view="verificacoes-ui"/g).length, 1);
    assert.match(ui.group('Operação'), /data-view="verificacoes-ui"/);
    assert.match(ui.group('Operação'), /Verificações de UI/);
});

test('addView: grupo inexistente é ignorado e não cria visão', () => {
    const ui = boot();
    ui.setView('runs');
    ui.context.window.Views.addView('x-view', 'X', 'Grupo que não existe', 'M0 0');
    assert.ok(!/data-view="x-view"/.test(ui.tabs()));
    assert.equal(ui.context.window.Views.current(), 'runs');
});

// Tela Início (home.js, PRISMA_RUN_FLOW): setHome chega depois da carga, quando a API responde que a flag está ligada.
const withHome = (o, before = () => {}) => { const ui = boot(o); ui.context.window.Home = { render: () => element('hm') }; before(ui); ui.context.window.Views.setHome('Início', 'M0 0'); return ui; };
test('Início: abre sem endereço, mesmo que a última visita tenha terminado em outra tela, e é o primeiro do menu', () => {
    for (const prefs of [{}, { view: 'redmine' }, { view: 'coordenacao' }]) {
        const ui = withHome({ prefs });
        assert.equal(ui.context.window.Views.current(), 'inicio');
        assert.match(ui.group('Trabalho'), /^[\s\S]*?data-view="inicio"[\s\S]*data-view="runs"/);
    }
    assert.equal(withHome({ hash: '#endereco-que-nao-existe' }).context.window.Views.current(), 'inicio');
});
test('Início: link de run ou de tela continua valendo, e quem já trocou de tela não é puxado de volta', () => {
    assert.equal(withHome({ hash: '#redmine' }).context.window.Views.current(), 'redmine');
    const run = withHome({ hash: '#run/t1' });
    assert.deepEqual([run.context.window.Views.current(), run.context.location.hash], ['runs', '#run/t1']);
    assert.equal(withHome({}, ui => ui.setView('redmine')).context.window.Views.current(), 'redmine');
});
test('sem a flag, nada de Início: a carga e o menu seguem iguais', () => {
    const ui = boot({ prefs: { view: 'redmine' } });
    assert.equal(ui.context.window.Views.current(), 'redmine');
    assert.doesNotMatch(ui.tabs(), /data-view="inicio"/);
});

test('addView com create: o grupo novo entra no fim do menu, com nome também na moldura nova', () => {
    const ui = boot();
    const V = ui.context.window.Views;
    ui.setView('runs');
    assert.ok(!/Governança/.test(ui.tabs()));
    V.addView('gates', 'Gates', 'Governança', 'M0 0', { create: true });
    assert.match(ui.group('Governança'), /data-view="gates"[\s\S]*Gates/);
    assert.ok(ui.tabs().indexOf('data-nav-group="Governança"') > ui.tabs().indexOf('data-nav-group="Plataforma"'));
    assert.ok(!/fl-nav-h/.test(ui.tabs()));
    ui.context.window.FlowShell = { isOn: () => true, navHtml: () => '', waiting: () => 0, paintStatus() {} };
    let entered = 0;
    ui.context.window.RunFlow = { enterGates: () => { entered++; }, gatesView: { render: () => element('gates') } };
    ui.setView('gates');
    assert.match(ui.tabs(), /<p class="fl-nav-h" aria-hidden="true">Governança<\/p>/);
    assert.match(ui.group('Governança'), /data-view="gates" aria-selected="true"/);
    assert.equal(entered, 1);
});

test('sair da run para outra tela redesenha o detalhe: a run não sobra ao lado da lista (só nas telas novas)', () => {
    for (const isOn of [true, false]) {
        const ui = boot();
        let drawn = 0;
        ui.context.document.body.classList = { remove() {} };
        Object.assign(ui.context, { runOpen: true, renderDetail: () => { drawn++; } });
        ui.context.window.RunFlow = { isOn: () => isOn, leave() {} };
        ui.setView('prs');
        assert.deepEqual([ui.context.runOpen, drawn], [false, isOn ? 1 : 0]);
    }
});

test('firstView: link direto ou última visão, até a pessoa trocar de tela', () => {
    const first = opts => boot(opts).context.window.Views.firstView();
    assert.equal(first({ hash: '#gates', prefs: { view: 'prs' } }), 'gates');
    assert.equal(first({ prefs: { view: 'gates' } }), 'gates');
    assert.equal(first({ hash: '#run/4120', prefs: { view: 'gates' } }), 'run/4120');
    const ui = boot({ hash: '#gates' });
    ui.setView('prs');
    assert.equal(ui.context.window.Views.firstView(), null);
});

test('tela Runs nova: Quadro, Tabela e Linha do tempo levam a ela, e o endereço da lista é #runs', () => {
    const ui = boot(), body = ui.context.document.body;
    Object.assign(ui.context, { runOpen: false, renderDetail() {} });
    ui.setView('quadro');
    assert.equal(body.dataset.view, 'quadro'); // desligada, segue como antes
    ui.context.window.RunsScreen = { isOn: () => true, changed() {} };
    for (const old of ['quadro', 'tabela', 'timeline']) {
        ui.setView('prs'); ui.setView(old);
        assert.deepEqual([body.dataset.view, ui.context.location.hash], ['runs', '#runs']);
    }
});
