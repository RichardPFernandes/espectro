// node --test flow-stage.test.js
// Modal das etapas da Run (public/flow-stage.js e flow-stage-model.js), com as runs de exemplo gravadas no
// formato real (flow-stage.fixture.js) e lidas pela API de verdade. O <dialog> é simulado: foco, rolagem e
// medidas foram conferidos no navegador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const S = require('./public/flow-stage-model.js');
const { writeRuns } = require('../scripts/lib/flow-stage-fixture');
const { createDashboard } = require('./server');

const repo = fs.mkdtempSync(path.join(process.env.CLAUDE_JOB_DIR ? path.join(process.env.CLAUDE_JOB_DIR, 'tmp') : os.tmpdir(), 'flow-stage-'));
const { runs: runsDir } = writeRuns(repo);
const MAIN = '4300-filtro';
let dash, base, list;
test.before(async () => {
    dash = createDashboard({ memoryDir: runsDir, env: { ...process.env, PRISMA_RUN_FLOW: 'on' } });
    await new Promise(r => dash.server.listen(0, '127.0.0.1', r));
    await dash.ready;
    base = `http://localhost:${dash.server.address().port}`;
    list = await get('/api/runs');
});
test.after(() => { dash.close(); fs.rmSync(repo, { recursive: true, force: true }); });
const get = async url => { const res = await fetch(base + url); const body = await res.json(); if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`); return body; };
const runOf = id => structuredClone(list.find(r => r.taskId === id));

// Os scripts da página com um <dialog> de mentira: cada parte guarda o HTML que recebeu.
function boot({ fail = () => null } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const el = () => ({ innerHTML: '', scrollTop: 0, offsetTop: 0, contains: () => false, querySelectorAll: () => [], focus() {}, setAttribute() {} });
    const parts = Object.fromEntries(['head', 'fig', 'tabs', 'body', 'foot'].map(k => [k, el()])), on = {}, focused = [];
    const box = el(), acs = new Map(), waiting = [], keys = [];
    const dialog = { open: false, setAttribute() {}, showModal() { this.open = true; }, close() { this.open = false; }, addEventListener: (t, f) => { on[t] = f; },
        querySelector: sel => parts[/data-part="(\w+)"/.exec(sel)[1]], querySelectorAll: () => [...parts.tabs.innerHTML.matchAll(/data-tab="(\w+)"/g)].map(m => ({ dataset: { tab: m[1] } })) };
    const detail = { querySelector: sel => ({ focus: () => focused.push(sel) }) };
    const track = p => { waiting.push(p); return p; };
    const ctx = { console, Date, Math, JSON, Map, Set, Promise, Uint32Array, encodeURIComponent, esc, fmtUsd: v => `US$ ${v.toFixed(2)}`, when: v => String(v).slice(0, 16), titleOf: r => ({ text: r.title || 'Filtro' }),
        document: { activeElement: null, createElement: () => dialog, body: { append() {} } }, runs: new Map(list.map(r => [r.taskId, structuredClone(r)])),
        $: id => ({ detail, 'sm-scroll': box, 'sm-body': parts.body }[id] || el()), api: url => track((async () => { const e = fail(url); if (e) throw new Error(e); return get(url); })()) };
    ctx.window = ctx; ctx.addEventListener = (type, fn, capture) => { if (type === 'keydown' && capture === true) keys.push(fn); };
    vm.createContext(ctx);
    for (const f of ['run-events.js', 'node-clock.js', 'flow-model.js', 'flow-term.js', 'flow-stage-model.js', 'flow-stage.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', f), 'utf8'), ctx, { filename: f });
    const F = ctx.FlowStage;
    F.attach({ acs: id => { if (!acs.has(id)) { const e = { loading: true }; acs.set(id, e); track(ctx.api(`/api/runs/${id}/acceptance`).then(d => { e.data = d; }, x => { e.error = x.message; }).then(() => { e.loading = false; F.paint(); })); } return acs.get(id); }, reloadAcs: id => acs.delete(id) });
    const settle = async () => { while (waiting.length) { await Promise.allSettled(waiting.splice(0)); await new Promise(r => setImmediate(r)); } };
    const click = async data => { on.click({ target: { closest: () => ({ dataset: data }) } }); await settle(); };
    const html = () => Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.innerHTML]));
    return { F, ctx, dialog, on, parts, focused, click, html, settle, box,
        open: async (id, node, tab, n) => { F.open(id, node); await settle(); if (n) await click({ sm: 'try', n: String(n) }); if (tab) await click({ sm: 'tab', tab }); return html(); },
        key: (k, over = {}) => { let stopped = false; for (const f of keys) f({ key: k, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...over }); return stopped; } };
}
const tabsIn = html => [...html.matchAll(/data-tab="(\w+)"/g)].map(m => m[1]);

// ---------------------------------------------------------------- AC-01
test('AC-01: abre, troca de etapa e de aba pelo teclado, e fecha devolvendo o foco à etapa', async () => {
    const t = boot();
    assert.equal(t.key('a'), false); // fechado: a tecla é da tela
    await t.open(MAIN, 'test');
    assert.equal(t.dialog.open, true);
    assert.match(t.parts.head.innerHTML, /<h2[^>]*>Testes<\/h2>/);
    for (const k of ['a', 'd', 'g', 't', 'l', 'k']) assert.equal(t.key(k), true, `${k} não chega à tela de trás`);
    assert.equal(t.key('k', { ctrlKey: true }), true);
    assert.equal(t.key('ArrowLeft'), true); await t.settle();
    assert.match(t.parts.head.innerHTML, />Revisão<\/h2>/);
    t.key('ArrowRight'); t.key('3'); await t.settle();
    assert.match(t.parts.tabs.innerHTML, /aria-selected="true"[^>]*data-tab="testes"/);
    t.key('Escape');
    assert.equal(t.dialog.open, false);
    assert.deepEqual(t.focused, ['[data-fl="stage"][data-stage="test"]']);
    await t.open(MAIN, 'plan');
    t.on.pointerdown({ target: t.parts.body }); t.on.click({ target: t.dialog }); // selecionou texto e soltou fora
    assert.equal(t.dialog.open, true);
    t.on.pointerdown({ target: t.dialog }); t.on.click({ target: t.dialog }); // o fundo é o próprio dialog
    assert.equal(t.dialog.open, false);
});

test('AC-01: a trilha tem um botão por etapa, e os scripts entram na ordem certa', () => {
    const src = fs.readFileSync(path.join(__dirname, 'public', 'flow.js'), 'utf8');
    assert.match(src, /<button type="button" class="fl-station" data-fl="stage" data-stage="\$\{s\.node\}" aria-haspopup="dialog"/);
    const page = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
    assert.ok(page.indexOf('src="flow-stage-model.js"') < page.indexOf('src="flow-stage.js"') && page.indexOf('src="flow-stage.js"') < page.indexOf('src="flow.js"'));
});

// ---------------------------------------------------------------- AC-02
test('AC-02: cada situação diz a dela, e só etapa terminada tem saída tomada', () => {
    const v = (id, node, n) => S.view(runOf(id), node, n);
    assert.deepEqual([v(MAIN, 'test').status.text, v(MAIN, 'test').exit], ['Concluída', 0]);
    assert.match(v(MAIN, 'verify').status.text, /^Rodando há /);
    assert.equal(v(MAIN, 'verify').exit, null);
    assert.deepEqual(new Set(v(MAIN, 'verify').steps), new Set(['plain'])); // o agente não diz em que passo está
    assert.deepEqual([v(MAIN, 'commit').status.text, v(MAIN, 'commit').ran], ['Ainda não começou', false]);
    assert.deepEqual([v('4301-plano-fraco', 'plan').status.text, v('4301-plano-fraco', 'plan').exit], ['Esperando você', 1]);
    assert.deepEqual([v('4304-regra', 'implement').status.text, v('4304-regra', 'implement').exit, v('4304-regra', 'implement').steps.at(-1)], ['Esperando você', 1, 'plain']);
    assert.deepEqual([v('4302-leve', 'plan').status.text, v('4302-leve', 'review').ran], ['Fora da Run Leve', false]);
    assert.deepEqual(v('4302-leve', 'commit').steps, ['done', 'waiting']);
    assert.equal(v('4302-leve', 'commit').exit, null); // PR aberto: ninguém decidiu ainda
    assert.equal(v('4302-leve', 'implement').next.node, 'test');
});

test('AC-02: etapa que não começou mostra só como funciona', async () => {
    const t = boot();
    const h = await t.open(MAIN, 'commit');
    assert.deepEqual(tabsIn(h.tabs), ['visao']);
    assert.match(h.body, /Ela ainda não começou/);
    assert.doesNotMatch(h.body + h.foot, /US\$/);
});

test('AC-02: todas as etapas de todas as runs abrem em todas as abas, sem dado cru na tela', async () => {
    const t = boot();
    for (const r of list) for (const node of S.ORDER) {
        const tabs = tabsIn((await t.open(r.taskId, node)).tabs);
        for (const tab of tabs) {
            await t.click({ sm: 'tab', tab });
            const all = Object.values(t.html()).join('');
            assert.doesNotMatch(all, /undefined|NaN|\[object|\/home\/dev/, `${r.taskId} ${node} ${tab}`);
            assert.doesNotMatch(all, /Carregando|Não deu para ler/, `${r.taskId} ${node} ${tab}`);
        }
    }
});

// ---------------------------------------------------------------- AC-03
test('AC-03: começa pela última que trabalhou, e a rodada da Revisão é ligada pelo horário', () => {
    const v = S.view(runOf(MAIN), 'review');
    assert.deepEqual(v.attempts.map(a => [a.n, a.outcome, a.empty, a.round?.round ?? null]), [[1, 'back', false, 1], [2, 'crash', true, null], [3, 'ok', false, 2]]);
    assert.deepEqual([v.cur.n, v.work.length, v.status.text], [3, 2, 'Concluída na 2ª tentativa']);
    const first = S.view(runOf(MAIN), 'review', 1);
    assert.deepEqual([first.past, first.exit, first.status.text], [true, 1, 'Voltou na 1ª tentativa']);
});

test('AC-03: a tentativa escolhida troca Contexto, Conversa, Mudanças e custo', async () => {
    const t = boot();
    let h = await t.open(MAIN, 'implement', 'mudancas');
    assert.match(h.body, /O que a 2ª tentativa mudou/);
    assert.match(h.foot, /US\$ 0\.60 · 8 min/);
    h = await t.open(MAIN, 'implement', 'mudancas', 1);
    assert.match(h.body, /src\/orders\/period\.ts/);
    assert.match(h.foot, /US\$ 1\.30 · 16 min/);
    h = await t.open(MAIN, 'implement', 'contexto', 1);
    assert.match(h.body, /Siga o plano/);
    assert.doesNotMatch(h.body, /Corrija os achados/);
    h = await t.open(MAIN, 'implement', 'conversa', 1);
    assert.match(h.body, /Rodar os testes de pedidos/);
});

// ---------------------------------------------------------------- AC-04
test('AC-04: abas de cada etapa', async () => {
    const t = boot(), want = {
        fetch_ticket: ['visao', 'contexto', 'versoes', 'conversa', 'registros'], plan: ['visao', 'contexto', 'plano', 'conversa', 'registros'], implement: ['visao', 'contexto', 'mudancas', 'decisoes', 'conversa', 'registros'],
        review: ['visao', 'contexto', 'achados', 'conversa', 'registros'], test: ['visao', 'contexto', 'testes', 'evidencias', 'conversa', 'registros'], verify: ['visao', 'contexto', 'evidencias', 'conversa', 'registros'] };
    for (const [node, tabs] of Object.entries(want)) assert.deepEqual(tabsIn((await t.open(MAIN, node)).tabs), tabs, node);
    assert.deepEqual(tabsIn((await t.open('4302-leve', 'commit')).tabs), ['visao', 'contexto', 'evidencias', 'conversa', 'registros']);
});

test('AC-04: Spec que rodou com o Plano leva até ele e não repete o custo', async () => {
    const t = boot();
    for (const tab of ['conversa', 'registros', 'contexto']) {
        const h = await t.open(MAIN, 'fetch_ticket', tab);
        assert.match(h.body, /rodou na mesma sessão de Plano/, tab);
        assert.match(h.body, /data-sm="jump" data-node="plan"/, tab);
        assert.doesNotMatch(h.body + h.foot, /US\$/, tab);
    }
    await t.click({ sm: 'jump', node: 'plan', tab: 'conversa' });
    assert.match(t.parts.head.innerHTML, />Plano<\/h2>/);
    assert.match(t.parts.foot.innerHTML, /Custo com Spec <b class="num">US\$ 0\.42/);
});

// ---------------------------------------------------------------- AC-05
test('AC-05: o que não é gravado aparece dito, nunca como zero', async () => {
    const t = boot();
    let h = await t.open(MAIN, 'review', 'achados', 1);
    assert.match(h.body, /Os achados desta tentativa não ficam guardados/);
    h = await t.open(MAIN, 'implement', 'mudancas', 1);
    assert.match(h.body, /o trecho foi cortado na gravação/); // edição maior que o limite da transcrição
    assert.match(h.body, /ao menos \+4/);
    assert.match(h.body, /Mudança feita por comando não aparece aqui/);
    assert.doesNotMatch(h.body, /gone\.ts/); // edição que falhou não mudou nada
    for (const tab of ['conversa', 'contexto']) assert.match((await t.open(MAIN, 'verify', tab)).body, /Aparece quando a etapa terminar/);
    h = await t.open('4303-comecou', 'fetch_ticket', 'registros');
    assert.match(h.body, /sem medição/);
    assert.doesNotMatch(h.body + h.foot, /US\$ 0/);
});

test('AC-05: textos corrigidos', async () => {
    const t = boot(), texts = JSON.stringify(S.HOW) + JSON.stringify(S.KIND);
    assert.doesNotMatch(texts, /Nada começa sem você|a run volta|perguntou a você/);
    assert.match(texts, /QA recusou","você manda corrigir/);
    assert.match(texts, /Esclarecimento da spec: segue, e a Revisão confere/);
    assert.match((await t.open(MAIN, 'plan')).fig, /Passou na nota/);
    // Abaixo da nota com o seu aceite; sem nota gravada, só diz que seguiu.
    const plan = async over => { const t2 = boot(); Object.assign(t2.ctx.runs.get(MAIN).state, over); const h = await t2.open(MAIN, 'plan'); return h.fig + h.body; };
    const accepted = await plan({ planScore: 40, planScoreThreshold: 60, planSignature: 'x', planAccepted: { signature: 'x' } });
    assert.match(accepted, /Você aceitou/);
    assert.doesNotMatch(accepted, /saiu por passou na nota|O plano passou na nota/);
    const unscored = await plan({ planScore: null });
    assert.match(unscored, /Não há nota gravada/);
    assert.doesNotMatch(unscored, /saiu por passou na nota|O plano passou na nota/);
    // PR recusado não está aberto, e a primeira Verificação não "roda de novo".
    const t3 = boot(), r3 = t3.ctx.runs.get('4302-leve');
    r3.state.pull_request = { app: { url: 'https://x/pull/7', status: 'DECLINED' } };
    const pr = (await t3.open('4302-leve', 'commit')).body;
    assert.match(pr, /PR recusado/);
    assert.doesNotMatch(pr, /O PR está aberto/);
    assert.doesNotMatch((await t3.open(MAIN, 'verify', 'evidencias')).body, /rodando de novo/);
});

// ---------------------------------------------------------------- AC-06
const ev = (test, type, over = {}) => ({ test, type, result: 'PASS', ...over });
test('AC-06: cada teste conta uma vez; sem marca nunca vira unitário', async () => {
    const data = { acs: [{ id: 'AC-1', evidence: [ev('a', 'automated-test'), ev('b', 'integration-test'), ev('m', 'manual')] }, { id: 'AC-2', evidence: [ev('b', 'integration-test'), ev('c', 'regression-test', { result: 'FAIL' })] }] };
    const p = S.pyramid(S.tests(data)), by = Object.fromEntries(p.levels.map(l => [l.id, l]));
    assert.deepEqual([p.total, p.pass, p.fail, p.none.total], [3, 2, 1, 2]);
    assert.deepEqual([by.integration.total, by.unit.total, by.unit.unknown, by.e2e.unknown], [1, 0, true, true]);
    assert.deepEqual(S.tests(data).find(t => t.name === 'b').acs, ['AC-1', 'AC-2']);
    const t = boot();
    for (const tab of [null, 'testes']) {
        const h = await t.open(MAIN, 'test', tab);
        assert.match(h.body, /Pirâmide de testes/);
        assert.match(h.body, /sem marca ainda/);
        assert.doesNotMatch(h.body, /nenhum nesta run/);
    }
});

test('AC-06: level gravado vale sobre o tipo, e "nenhum" só com todos os níveis conhecidos', () => {
    const data = { acs: [{ id: 'AC-1', evidence: [ev('a', 'automated-test', { level: 'unit' }), ev('b', 'integration-test', { level: 'e2e' })] }, { id: 'AC-2', evidence: [ev('a', 'automated-test'), ev('d', 'regression-test', { level: 'unit' })] }] };
    const p = S.pyramid(S.tests(data)), by = Object.fromEntries(p.levels.map(l => [l.id, l]));
    assert.deepEqual([by.unit.total, by.integration.total, by.e2e.total, p.none.total], [2, 0, 1, 0]);
    assert.equal(by.integration.unknown, false);
    // Marca inválida conta como sem marca; duas marcas para o mesmo teste: vale a mais alta.
    assert.equal(S.tests({ acs: [{ id: 'A', evidence: [ev('x', 'automated-test', { level: 'banana' })] }] })[0].level, null);
    assert.equal(S.tests({ acs: [{ id: 'A', evidence: [ev('x', 'automated-test', { level: 'unit' }), ev('x', 'automated-test', { level: 'integration' })] }] })[0].level, 'integration');
});

// ---------------------------------------------------------------- AC-07
test('AC-07: nota por item só quando a conta é do mesmo plano', async () => {
    const t = boot();
    assert.match((await t.open(MAIN, 'plan', 'plano')).body, /Cobre os critérios<\/span>[\s\S]*20\/20/);
    const h = await t.open('4301-plano-fraco', 'plan', 'plano');
    assert.match(h.body, /Só a nota total ficou gravada/);
    assert.match(h.body, /O plano mudou depois da nota/);
    assert.doesNotMatch(h.body, /\/20</);
});

// ---------------------------------------------------------------- AC-08
test('AC-08: falha aparece só na aba do dado, e "Tentar de novo" lê outra vez', async () => {
    let down = true;
    const t = boot({ fail: url => (down && /transcript/.test(url) ? 'disco cheio' : null) });
    let h = await t.open(MAIN, 'test', 'conversa');
    assert.match(h.body, /Não deu para ler a sessão desta tentativa[\s\S]*disco cheio[\s\S]*Tentar de novo/);
    h = await t.open(MAIN, 'test', 'testes');
    assert.match(h.body, /Os 4 testes, por tipo/);
    await t.click({ sm: 'tab', tab: 'conversa' });
    down = false;
    await t.click({ sm: 'retry', kind: '' });
    assert.match(t.parts.body.innerHTML, /Rodar todos os testes/);
});

test('AC-08: atualização da run mantém modal, aba e tentativa, e só reescreve o que mudou', async () => {
    const t = boot();
    await t.open(MAIN, 'review', 'conversa', 1);
    const before = t.html();
    for (const p of Object.values(t.parts)) p.innerHTML = 'igual';
    t.ctx.runs.set(MAIN, { ...runOf(MAIN), updatedAt: new Date().toISOString() });
    t.F.paint(); await t.settle();
    assert.equal(t.dialog.open, true);
    assert.deepEqual(new Set(Object.values(t.html())), new Set(['igual'])); // nada mudou: nada foi reescrito
    assert.match(before.fig, /data-n="1" aria-pressed="true"/);
    assert.match(before.tabs, /aria-selected="true"[^>]*data-tab="conversa"/);
});

test('texto da run é escapado', async () => {
    const t = boot(), r = t.ctx.runs.get(MAIN);
    r.title = '<img src=x>'; r.state.technical_decisions[0].description = '<script>1</script>'; r.state.events.push({ type: 'error', node: 'test', ts: new Date().toISOString(), detail: '<b>oi</b>' });
    const all = [(await t.open(MAIN, 'fetch_ticket')).body, (await t.open(MAIN, 'implement', 'decisoes')).body, (await t.open(MAIN, 'test', 'registros')).body].join('');
    assert.doesNotMatch(all, /<img|<script|<b>oi/);
    assert.match(all, /&lt;script&gt;/);
});

test('PR: aceita os formatos que o servidor aceita', () => {
    const pr = x => S.pullRequests({ pull_request: x }).map(p => [p.repo, p.id, p.status]);
    assert.deepEqual(pr({ app: { url: 'https://x/pull-requests/77', status: 'OPEN' }, web: 'https://x/pull/8' }), [['app', '77', 'OPEN'], ['web', '8', null]]);
    assert.deepEqual(pr({ id: 5, links: { html: { href: 'https://x/pull-requests/5' } }, state: 'MERGED' }), [['', 5, 'MERGED']]);
    assert.deepEqual(pr({ number: 9, url: 'https://x/pull/9' }), [['', 9, null]]);
    assert.deepEqual(pr(null), []);
});

test('AC-02: tentativa que parou ou foi repetida não aparece como sucesso', async () => {
    const r = runOf(MAIN), all = r.state.transcripts || r.transcripts;
    const own = Object.values(all).flat().filter(x => x.nodeId === 'test').at(-1);
    assert.ok(own, 'a run de exemplo tem transcrição de Testes');
    const t = boot(), s = t.ctx.runs.get(MAIN).state, mine = s.transcripts.filter(x => x.nodeId === 'test'), one = mine.at(-1);
    const later = structuredClone(one), end = Date.parse(one.finishedAt);
    Object.assign(later, { attempt: one.attempt + 1, finishedAt: new Date(end + 60e3).toISOString() });
    s.transcripts.splice(s.transcripts.indexOf(one) + 1, 0, later);
    const outcome = () => S.attempts(t.ctx.runs.get(MAIN), 'test').find(a => a.n === one.attempt).outcome;
    assert.equal(outcome(), 'again');
    const h = await t.open(MAIN, 'test', null, one.attempt);
    assert.match(h.head, /Rodou de novo depois/);
    assert.match(h.body, /O motivo não é gravado/);
    assert.doesNotMatch(h.body, /Os testes passaram/);
    // Com a parada gravada nos eventos, a sessão sai como falha, mas o agente não caiu.
    one.status = 'failed';
    s.events.push({ type: 'escalation', node: 'test', ts: one.finishedAt });
    assert.equal(outcome(), 'wait');
});

test('conteúdo gravado fora do formato não quebra o modal nem vira nota', async () => {
    const t = boot(), s = t.ctx.runs.get(MAIN).state;
    s.review_results.findings = [null]; s.review_results.engineering = null;
    const h = await t.open(MAIN, 'review');
    assert.doesNotMatch(h.fig + h.body, /0 de 8|Não deu para mostrar/);
    const real = t.ctx.api;
    t.ctx.api = async url => { const d = await real(url); if (url.endsWith('/acceptance')) d.acs[0].evidence[0].result = '<img src=x onerror=alert(1)>'; return d; };
    assert.doesNotMatch((await t.open(MAIN, 'verify', 'evidencias')).body, /<img/);
});

test('arquivo escrito por cima não diz quanto foi apagado', () => {
    const doc = said => ({ conversation: [{ role: 'assistant', content: `[tool_use Write] ${JSON.stringify({ file_path: '/w/a.ts', content: 'x' })}` }, { role: 'tool', content: `[tool_result] ${said}` }] });
    assert.deepEqual(S.changes(doc('File created successfully at: /w/a.ts')).files.map(f => [f.exact, f.over]), [[true, false]]);
    assert.deepEqual(S.changes(doc('The file /w/created.ts has been updated')).files.map(f => [f.exact, f.over]), [[false, true]]);
});

// Eventos do próprio watcher (exitEvents), não montados à mão.
const { exitEvents } = require('../scripts/lib/node-events');
function stopped(t, node, status) {
    const s = t.ctx.runs.get(MAIN).state, one = s.transcripts.filter(x => x.nodeId === node).at(-1), later = structuredClone(one), end = Date.parse(one.finishedAt);
    Object.assign(later, { attempt: one.attempt + 1, finishedAt: new Date(end + 60e3).toISOString() });
    s.transcripts.splice(s.transcripts.indexOf(one) + 1, 0, later);
    s.events.push(...exitEvents({ nodes: [node], state: { status, node }, code: 0 }).map(e => ({ ...e, ts: one.finishedAt, at: one.finishedAt })));
    return one.attempt;
}
test('AC-02: parada por mudança de regra acende a saída dela; outra parada diz que chamou você', async () => {
    const t = boot(), n = stopped(t, 'implement', 'spec-change-pending-approval');
    const h = await t.open(MAIN, 'implement', null, n);
    assert.match(h.fig, /saiu por regra mudou/);
    assert.match(h.head, /Parou na/);
    assert.match(h.body, /por causa de uma regra da spec/);
    for (const [node, status] of [['test', 'blocked'], ['implement', 'authorization-pending'], ['plan', 'spec-change-pending-approval']]) {
        const t2 = boot(), h2 = await t2.open(MAIN, node, null, stopped(t2, node, status));
        assert.match(h2.head, /Parou na/, node);
        assert.match(h2.body, /O agente parou e chamou você/, node);
        assert.doesNotMatch(h2.fig + h2.body, /saiu por|O motivo não é gravado|O plano ficou abaixo da nota/, node);
    }
});

test('AC-02: checkpoint da decomposição ou do roteamento não é parada', async () => {
    const t = boot(), s = t.ctx.runs.get(MAIN).state, one = s.transcripts.find(x => x.nodeId === 'implement'), ts = new Date(Date.parse(one.finishedAt) + 20e3).toISOString();
    s.events.push({ type: 'checkpoint', node: 'implement', ts, detail: 'decomposição: implement → review (agregação)' });
    assert.match((await t.open(MAIN, 'implement', null, one.attempt)).fig, /saiu por pronto/);
    const t2 = boot(), n = stopped(t2, 'implement', 'spec-change-pending-approval'), s2 = t2.ctx.runs.get(MAIN).state;
    s2.events.push({ type: 'checkpoint', node: 'implement', ts: new Date(Date.parse(s2.events.at(-1).ts) + 20e3).toISOString(), detail: 'routing NOT_STARTED' });
    assert.match((await t2.open(MAIN, 'implement', null, n)).fig, /saiu por regra mudou/);
});

test('AC-08: parte reescrita devolve o foco ao mesmo controle', async () => {
    const t = boot();
    await t.open(MAIN, 'implement', 'registros');
    const table = focus => ({ dataset: { keep: 'Custo por tentativa' }, id: '', scrollTop: 0, scrollLeft: 0, getAttribute: () => null, focus });
    let back = 0;
    const old = table(() => {}), fresh = table(() => { back++; });
    t.parts.body.contains = x => x === old; t.parts.body.querySelectorAll = sel => (/tabindex/.test(sel) ? [fresh] : []);
    t.ctx.document.activeElement = old;
    t.ctx.runs.get(MAIN).state.events.push({ type: 'retry', node: 'implement', ts: new Date().toISOString(), detail: 'x' });
    t.F.paint();
    assert.equal(back, 1);
});

// ---------------------------------------------------------------- o que uma run de verdade mostrou (4305-semana)
const WEEK = '4305-semana';
test('AC-02: sessão que abriu PR não caiu, e cada tentativa do Merge mostra o PR dela', async () => {
    const t = boot();
    assert.deepEqual(S.attempts(runOf(WEEK), 'commit').map(a => [a.outcome, a.prs.map(p => p.id)]), [['ok', [11, 8]], ['ok', [12]], ['crash', []]]);
    const h = await t.open(WEEK, 'commit', null, 1);
    assert.match(h.head, /Abriu o PR na 1ª tentativa/);
    assert.match(h.body, /#11[\s\S]*mesclado/);
    assert.doesNotMatch(h.body + h.head, /#13|recusado|Caiu/);
    const now = await t.open(WEEK, 'commit', null, 3);
    assert.match(now.head, /PR recusado/);
    assert.doesNotMatch(now.fig, /saiu por/); // fechado sem merge não quer dizer que o QA recusou
    assert.doesNotMatch(now.head + now.fig + now.body, /Esperando você|espera você<\/b>|espera o seu merge/);
});
test('AC-05: tentativa antiga avisa que o resultado é o atual; versões, custo e código só com o que foi gravado', async () => {
    const t = boot();
    assert.match((await t.open(WEEK, 'plan', null, 1)).body, /Este é o plano atual/);
    assert.doesNotMatch(t.html().body, /sm-ring/);
    // Refeito depois de uma mudança de regra: planAttempts fica em 0, as sessões mostram.
    assert.match((await t.open(WEEK, 'plan', 'plano', 3)).body, /O plano foi refeito 1 vez\./);
    assert.match((await t.open(WEEK, 'verify', null, 1)).body, /Resultado da última vez que a etapa rodou/);
    assert.match((await t.open(WEEK, 'test')).body, /Custo de 1 das 2 tentativas/);
    assert.match((await t.open(WEEK, 'implement', 'mudancas')).body, /Nenhum arquivo do projeto mudou/);
    const h = await t.open(WEEK, 'fetch_ticket', 'versoes');
    assert.match(h.tabs, /Versões<span class="num">2</);
    assert.match(h.body, /estas são as versões que a run registrou/);
    assert.match(h.body, /AC-04 novo/);
    assert.doesNotMatch((await t.open('4303-comecou', 'fetch_ticket', 'versoes')).tabs, /Versões<span/);
});
test('texto longo: critério com título e passos recolhidos, hora com o dia, código do plano sem crase', async () => {
    const t = boot();
    let h = await t.open(WEEK, 'verify', 'evidencias');
    assert.match(h.body, /<b>Título agrupado com IMEI duplicado mostra aviso<\/b>/);
    assert.doesNotMatch(h.body, /Dado que o operador/);
    await t.click({ sm: 'more', id: 'verify|ac-ev|AC-01' });
    assert.match(t.html().body, /<dt>Quando<\/dt>/);
    assert.doesNotMatch(t.html().body, /[-–] *<\/dd>|&amp;quot;/);
    assert.match(t.html().body, /&quot;IMEI duplicado&quot;/);
    h = await t.open(WEEK, 'commit');
    assert.match(h.body, /<time>\d\d\/\d\d \d\d:\d\d<\/time>/);
    assert.match((await t.open(WEEK, 'plan', 'plano')).body, /<code class="mono">status<\/code>/);
    assert.deepEqual(S.criterion('Filtrar por status'), { title: 'Filtrar por status', steps: [], rest: '' });
    assert.deepEqual(S.criterion('Dado A, Quando B, Então C').title, 'Dado A, Quando B, Então C');
});
