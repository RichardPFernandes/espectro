// node --test scripts/lib/run-level-watcher.test.js
// F2.10, parte 1: o watcher grava run_level ao fim do implement só com WATCHER_RUN_LEVEL=observe.
// Repositório git sintético, REPO_PATH e HOME descartáveis; nenhum agente é executado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'run-level-'));
const repo = path.join(root, 'app-back');
const home = path.join(root, 'home');
fs.mkdirSync(repo, { recursive: true });
fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
process.env.REPO_PATH = repo;
process.env.HOME = home;
process.env.DASHBOARD_PREFS_FILE = path.join(root, 'prefs.json');
delete process.env.WATCHER_CLAUDE_CONFIG_DIR;
delete process.env.WATCHER_RUN_LEVEL;
global.fetch = async () => { throw new Error('fetch não deveria ser chamado neste teste'); };

const watcher = require('../readmine-watcher');
const observe = require('./run-level-observe');

const wt = id => path.join(repo, '.claude', 'worktrees', String(id));
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });

function setup(id, extra = {}) {
    const dir = path.join(wt(id), 'memory', 'runs', `${id}-x`);
    write(path.join(dir, 'state.json'), JSON.stringify({ task_id: `${id}-x`, node: 'implement', history: [], status: 'in_progress',
        started_at: '2026-12-23T10:00:00.000Z', updated_at: '2026-12-23T10:00:00.000Z', ...extra }));
    write(path.join(wt(id), 'src/a.js'), 'a\n');
    git(wt(id), 'init', '-q', '-b', 'main');
    git(wt(id), 'config', 'user.email', 't@t'); git(wt(id), 'config', 'user.name', 't');
    git(wt(id), 'add', 'src'); git(wt(id), 'commit', '-q', '-m', 'base');
    return { dir, ticket: { id, subject: 'Ordenar lista', description: 'Ordenar os pedidos por data.', status: { name: 'Em Desenvolvimento' } } };
}
const stateOf = dir => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
let n = 0;
function implement(id, ticket, files, { flag = 'observe', nodes = ['implement'], outcome = { exitCode: 0 } } = {}) {
    if (flag) process.env.WATCHER_RUN_LEVEL = flag;
    const sessionId = `s${n += 1}`;
    try {
        const run = watcher.startCostRun(id, { agent: 'claude', nodes, sessionId, signalContext: { ticket, worktreePath: wt(id), base: 'main' } });
        for (const f of files) write(path.join(wt(id), f), `${sessionId}\n`);
        watcher.finishCostRun(id, sessionId, run.started_at_ms + 10, outcome);
        return run;
    } finally { delete process.env.WATCHER_RUN_LEVEL; }
}
const levelOf = dir => { const s = stateOf(dir); return [s.run_level, s.run_level_reasons]; };

test('observe: diff comum sai leve; o estado continua válido no schema e o nó não muda', () => {
    const { dir, ticket } = setup(92001);
    implement(92001, ticket, ['src/a.js', 'src/b.js']);
    assert.deepStrictEqual(levelOf(dir), ['leve', []]);
    const s = stateOf(dir);
    assert.deepStrictEqual([s.node, s.status], ['implement', 'in_progress']);
    const Ajv = require('ajv');
    const ajv = new Ajv({ allErrors: true, strict: false });
    try { require('ajv-formats')(ajv); } catch { /* opcional */ }
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '.graph', 'schemas', 'state.schema.json'))));
    assert.equal(validate(s), true, JSON.stringify(validate.errors));
});

test('observe: configuração no diff sobe para completo, e um implement seguinte não rebaixa', () => {
    const { dir, ticket } = setup(92002);
    implement(92002, ticket, ['package.json']);
    assert.deepStrictEqual(levelOf(dir), ['completo', ['DIFF_CONFIG']]);
    fs.rmSync(path.join(wt(92002), 'package.json'));
    implement(92002, ticket, ['src/a.js']);
    assert.deepStrictEqual(levelOf(dir), ['completo', ['DIFF_CONFIG']]);
});

test('observe: ticket sem descrição, Run com recusa de QA e git ilegível dão completo', () => {
    const a = setup(92003);
    implement(92003, { ...a.ticket, description: undefined }, ['src/a.js']);
    assert.deepStrictEqual(levelOf(a.dir), ['completo', ['TICKET_NAO_LIDO']]);
    const b = setup(92004, { qa_retry_count: 1 });
    implement(92004, b.ticket, ['src/a.js']);
    assert.deepStrictEqual(levelOf(b.dir), ['completo', ['RECUSA_QA']]);
    const c = setup(92005);
    fs.rmSync(path.join(wt(92005), '.git'), { recursive: true });
    implement(92005, c.ticket, ['src/a.js']);
    assert.deepStrictEqual(levelOf(c.dir), ['completo', ['DIFF_NAO_LIDO']]);
});

test('observe: termo sensível no ticket só sobe o nível com arquivo de nome sensível no diff', () => {
    const description = 'Só o gerente pode autorizar o pedido.';
    const a = setup(92020);
    implement(92020, { ...a.ticket, description }, ['src/a.js']);
    assert.deepStrictEqual(levelOf(a.dir), ['leve', []]);
    const b = setup(92021);
    implement(92021, { ...b.ticket, description }, ['src/RoleGuard.js']);
    assert.deepStrictEqual(levelOf(b.dir), ['completo', ['TERMO_SENSIVEL']]);
});

test('observe: arquivo citado em regra inviolável do consumidor dá completo', () => {
    const yaml = path.join(repo, 'memory', 'project.yaml');
    write(yaml, 'regras_invioláveis:\n  - "Nunca mudar frete.js sem aprovação"\n');
    try {
        const { dir, ticket } = setup(92006);
        implement(92006, ticket, ['src/frete.js']);
        assert.deepStrictEqual(levelOf(dir), ['completo', ['REGRA_INVIOLAVEL']]);
    } finally { fs.rmSync(yaml); }
});

test('sem nível: flag desligada, valor inválido, sessão com erro e outro nó', () => {
    const casos = [[92007, { flag: null }], [92008, { flag: 'sim' }], [92009, { outcome: { exitCode: 1 } }], [92010, { nodes: ['review'] }]];
    for (const [id, opts] of casos) {
        const { dir, ticket } = setup(id);
        const run = implement(id, ticket, ['package.json'], opts);
        const s = stateOf(dir);
        assert.ok(s.cost_tracking, `${id}: o custo continua gravado`);
        assert.ok(!('run_level' in s) && !('run_level_reasons' in s), `${id}: sem nível no estado`);
        if (id === 92007) assert.deepStrictEqual(Object.keys(run.signal_ctx).sort(), ['base', 'worktree_path'], 'ledger como antes da flag');
    }
});

test('recusa de QA vista só no fetch_ticket: a Run nova nasce completa e o implement não rebaixa', () => {
    const { dir, ticket } = setup(92011);
    process.env.WATCHER_RUN_LEVEL = 'observe';
    const run = watcher.startCostRun(92011, { agent: 'claude', nodes: ['fetch_ticket', 'plan'], sessionId: 'qa',
        signalContext: { ticket, worktreePath: wt(92011), base: 'main', isRecusaQA: true } });
    delete process.env.WATCHER_RUN_LEVEL;
    watcher.finishCostRun(92011, 'qa', run.started_at_ms + 10, { exitCode: 0 });
    assert.deepStrictEqual(levelOf(dir), ['completo', ['RECUSA_QA']]);
    implement(92011, ticket, ['src/a.js']); // já em "Em Desenvolvimento"
    assert.deepStrictEqual(levelOf(dir), ['completo', ['RECUSA_QA']]);
});

test('regras do consumidor: arquivo ou formato que não se lê é null; ausência declarada é lista vazia', () => {
    const base = fs.mkdtempSync(path.join(root, 'regras-'));
    const yaml = path.join(base, 'memory', 'project.yaml');
    assert.deepStrictEqual(observe.readRegras(base), [], 'sem project.yaml');
    for (const [text, esperado] of [
        ['nome: x\n', []], ['regras_invioláveis: []\n', []],
        ['regras_invioláveis:\n  - "Nunca mudar frete.js"\n', ['Nunca mudar frete.js']],
        ['regras_invioláveis:\n- "Nunca mudar frete.js"\n', null], ['regras_invioláveis:\n    - "Nunca mudar frete.js"\n', null],
        ['regras_invioláveis: ["Nunca mudar frete.js"]\n', null],
        ['regras_invioláveis:\n  - "Nunca mudar frete.js"\n'.normalize('NFD'), null], ['\0\0', null],
        ['{nome: x, regras_invioláveis: ["Nunca mudar frete.js"]}\n', null],
    ]) {
        write(yaml, text);
        assert.deepStrictEqual(observe.readRegras(base), esperado, JSON.stringify(text));
    }
    fs.rmSync(yaml); fs.mkdirSync(yaml);
    assert.strictEqual(observe.readRegras(base), null, 'project.yaml é um diretório');
});

test('repo irmão com worktree do ticket: diff não lido, completo', () => {
    const { ticket } = setup(92012);
    process.env.WATCHER_RUN_LEVEL = 'observe';
    const part = observe.ticketPart(ticket, false);
    delete process.env.WATCHER_RUN_LEVEL;
    const f = observe.stateFields({ run: { signal_ctx: { worktree_path: wt(92012), base: 'main', ...part } }, state: {},
        repoPath: repo, findMergeBase: () => 'HEAD', hasSiblingWorktree: () => true });
    assert.deepStrictEqual(f, { run_level: 'completo', run_level_reasons: ['DIFF_NAO_LIDO'] });
});
