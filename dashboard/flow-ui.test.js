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

async function boot({ enabled = true, list = [], fail = () => null, watcher = 'on', get = () => ({ acs: [] }) } = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const streams = [], keys = [], calls = [], listeners = {}, classes = new Set();
    // authNotes: campo da caixa de SQL (authorization.js), com o mesmo id em toda run.
    const authNotes = { id: 'authNotes', value: '', defaultValue: '' }, fields = [authNotes];
    const detail = {
        innerHTML: '', scrollTop: 0, contains: () => false, querySelectorAll: sel => (sel.startsWith('.fl-sql') ? fields : []),
        addEventListener: (type, fn) => { listeners[type] = fn; },
        querySelector: sel => (sel === '[data-fl="answer"]' ? { disabled: / data-fl="answer" disabled>/.test(detail.innerHTML) } : sel.startsWith('.fl') && detail.innerHTML ? { dataset: { task: (/data-task="([^"]*)"/.exec(detail.innerHTML) || [])[1] } } : null),
    };
    const els = { authNotes, detail, sbWatcher: { dataset: { tone: watcher } } };
    const ctx = {
        console, Date, Math, JSON, Map, Set, Promise, encodeURIComponent, setImmediate, queueMicrotask, esc,
        setInterval: () => 0, requestAnimationFrame: () => 0, navigator: {}, location: { origin: '', pathname: '/' },
        MutationObserver: class { observe() {} }, EventSource: class { constructor() { streams.push(this); } addEventListener() {} close() { this.closed = true; } },
        document: { body: { dataset: { view: 'runs' }, classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } }, activeElement: null, querySelector: () => null, addEventListener: (type, fn) => { if (type === 'keydown') keys.push(fn); } },
        fetch: async url => ({ ok: true, json: async () => ({ enabled }), text: async () => '', url }),
        $: id => els[id] || null, runs: new Map(list.map(r => [r.taskId, r])), selected: list[0]?.taskId, runOpen: false,
        isHidden: () => false, titleOf: r => ({ num: `#${r.taskId}`, text: r.title || 'Título' }), when: () => '24/12', fmtUsd: v => `US$ ${v}`,
        STATUS: { running: 'Em andamento' }, NODE_LABEL: {}, nearBottom: () => true,
        renderStaleBanner() {}, renderDetail() {}, toast() {},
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
    const click = data => { const b = { dataset: data }; listeners.click({ target: { closest: () => b } }); };
    const key = (k, over = {}) => { let stopped = false; keys[0]({ key: k, preventDefault() {}, stopImmediatePropagation() { stopped = true; }, ...over }); return stopped; };
    return { F: ctx.RunFlow, authNotes, calls, streams, key, detail, classes, click,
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

test('Gates: mostra o valor de hoje e diz que ainda não muda por aqui', async () => {
    const t = await boot({ list: [running, change] });
    t.open(running, 'summary');
    const html = t.F.gatesHtml(running);
    assert.match(html, /O Espectro ainda não lê gates editados nesta tela/);
    assert.match(html, /Seu tempo por gate/);
    assert.match(html, /há 4 min/);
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
    t.F.render(running);
    assert.match(t.detail.innerHTML, /data-screen="gates"/);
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
        t.click({ fl: 'gate', gate: '' }); // tela Gates sem gate escolhido
        for (const gate of [null, 'spec', 'plan', 'build', 'spec-change', 'churn', 'drift', 'sql', 'agent', 'session', 'merge']) {
            if (gate) t.click({ fl: 'gate', gate });
            const html = t.F.gatesHtml(r);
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
