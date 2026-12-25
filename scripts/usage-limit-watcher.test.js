// node --test scripts/usage-limit-watcher.test.js
// F1.3 (AC-05): a conta bate no limite no meio de uma Run. Despacho real do watcher, destacado e com
// --follow, com um `claude` falso que imprime a mensagem da CLI e sai com erro.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');
const { execFileSync } = childProcess;
// O watcher guarda o spawn ao carregar: o registro entra antes.
const spawned = [];
const realSpawn = childProcess.spawn;
childProcess.spawn = (...a) => { spawned.push(a); return realSpawn(...a); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'limite-watcher-'));
const repo = path.join(tmp, 'loja');
const binDir = path.join(tmp, 'bin');
const calls = path.join(tmp, 'claude.jsonl');
const reply = path.join(tmp, 'resposta.json');
const prefs = path.join(tmp, 'prefs.json');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const DESCRIPTION = `## Problema
A lista de pedidos aparece na ordem em que foi gravada, e quem usa a tela perde tempo procurando o pedido mais novo.

## Solução
Ordenar a lista por data, do mais novo para o mais antigo, sempre que a tela for aberta, sem opção de escolha.

## Critérios de Aceite
- AC-01: a lista vem do pedido mais novo para o mais antigo.
- AC-02: lista vazia continua vazia.

## Restrições
- Não alterar o formato de cada pedido.

## Arquivos Afetados
- src/pedidos.js

## Dependências
- Nenhuma.
`;

fs.mkdirSync(repo);
git('init', '-q', '-b', 'development');
git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false');
write(path.join(repo, '.gitignore'), 'memory\n.claude/\n');
write(path.join(repo, 'src/pedidos.js'), 'exports.listar = p => p;\n');
write(path.join(repo, '.claude/spec-hash-config.json'), fs.readFileSync(path.join(__dirname, '..', '.claude/spec-hash-config.json'), 'utf8'));
git('add', '.'); git('commit', '-q', '-m', 'base'); git('remote', 'add', 'origin', repo); git('fetch', '-q', 'origin');
write(path.join(binDir, 'claude'), `#!/usr/bin/env node
const fs = require('fs');
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');
const r = JSON.parse(fs.readFileSync(${JSON.stringify(reply)}, 'utf8'));
if (r.state) { fs.mkdirSync(r.dir, { recursive: true }); fs.writeFileSync(r.dir + '/state.json', JSON.stringify(r.state)); }
process.stdout.write((r.out || 'ok') + '\\n');
if (r.err) process.stderr.write(r.err + '\\n');
process.exitCode = r.code || 0;
`);
fs.chmodSync(path.join(binDir, 'claude'), 0o755);
Object.assign(process.env, {
    REPO_PATH: repo, REDMINE_URL: 'http://redmine.test', REDMINE_API_KEY: 'k'.repeat(200), // mais longo que a mensagem: o filtro do log retém o fim da saída
    SPEC_AUTO_REPAIR: '0', HOME: path.join(tmp, 'home'),
    PATH: `${binDir}:${process.env.PATH}`, DASHBOARD_PREFS_FILE: prefs,
});
fs.mkdirSync(path.join(tmp, 'home'));
for (const k of ['WATCHER_LIMIT_WAIT', 'WATCHER_RUN_LEVEL', 'WATCHER_PLAN_IMPLEMENT_CHAIN', 'WATCHER_CLI_RESULT_JSON', 'WATCHER_CLAUDE_CONFIG_DIR', 'WATCHER_SIBLING_REPOS', 'STATE_EXECUTION_ID', 'DRY_RUN']) delete process.env[k];
global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ issue: { journals: [] } }), text: async () => '{"issue":{"journals":[]}}' });

const usageLimit = require('./lib/usage-limit');
function loadWatcher(follow) {
    process.argv = [...process.argv.filter(a => a !== '--follow'), ...(follow ? ['--follow'] : [])];
    delete require.cache[require.resolve('./readmine-watcher')];
    return require('./readmine-watcher');
}
const holdFiles = () => fs.readdirSync(path.join(repo, 'memory/runs')).filter(f => f.startsWith('_limite-da-conta-'));
const sessions = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const answer = r => fs.writeFileSync(reply, JSON.stringify(r));
const LIMIT = { out: 'You\'ve hit your weekly limit · resets in 3h', code: 1 };

// Run parada no plan, com o worktree do ticket já criado pelo próprio watcher no primeiro despacho.
function runAt(id) {
    const wt = path.join(repo, '.claude/worktrees', String(id));
    git('worktree', 'add', '-q', '-b', String(id), wt, 'development');
    const dir = path.join(wt, 'memory/runs', `${id}-ordenar`);
    write(path.join(wt, 'memory/spec', `${id}-spec.md`), DESCRIPTION);
    write(path.join(repo, 'memory/spec', `${id}-spec.md`), DESCRIPTION);
    const at = new Date().toISOString();
    write(path.join(dir, 'state.json'), JSON.stringify({ task_id: `${id}-ordenar`, node: 'plan', history: ['fetch_ticket'], status: 'in_progress', started_at: at, updated_at: at,
        spec_path: `memory/spec/${id}-spec.md`, redmine_ticket: { id, subject: 'Ordenar pedidos', tracker: 'Melhoria', base_branch: 'development' } }));
    const ticket = { id, subject: 'Ordenar pedidos', description: DESCRIPTION, status: { name: 'Em Desenvolvimento' }, tracker: { name: 'Melhoria' }, updated_on: at,
        custom_fields: [{ name: 'Branch Liberação', value: 'Dev - Local' }] };
    const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    // Destacado: o release roda em outro processo, depois de o agente sair.
    const last = async type => {
        for (const end = Date.now() + 15000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) {
            const s = state();
            if (s.status === 'in_progress' && type.test(s.events?.at(-1)?.type)) return s;
        }
        throw new Error(`esperava ${type}: ${JSON.stringify(state())}`);
    };
    return { ticket, state, exited: () => last(/^node_(end|error)$/), waiting: () => last(new RegExp(`^${usageLimit.EVENT}$`)) };
}

test.beforeEach(() => { fs.rmSync(calls, { force: true }); fs.rmSync(prefs, { force: true }); for (const f of fs.existsSync(path.join(repo, 'memory/runs')) ? holdFiles() : []) fs.rmSync(path.join(repo, 'memory/runs', f)); });
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

for (const [follow, base] of [[false, 95100], [true, 95200]]) {
    const mode = follow ? '--follow' : 'destacado';

    test(`${mode}: bateu no limite, a conta espera, e a Run segue do mesmo nó depois do reset`, async () => {
        process.env.WATCHER_LIMIT_WAIT = 'on';
        const watcher = loadWatcher(follow);
        const [a, b] = [runAt(base + 1), runAt(base + 2)];
        answer({ ...LIMIT, err: follow ? 'session limit' : '' }); // no stderr, hoje isto pararia a Run até retomada manual
        assert.equal((await watcher.dispatchTicket(a.ticket)).action, 'dispatched');
        const stopped = await a.waiting();
        assert.equal(stopped.status, 'in_progress');
        assert.equal(stopped.node, 'plan');
        assert.ok(!stopped.retries?.plan);
        assert.match(stopped.events.at(-1).detail, /limite semanal.*Não conta como tentativa/);

        for (const run of [a, b]) { // vale para a conta inteira
            const res = await watcher.dispatchTicket(run.ticket);
            assert.equal(res.reason, 'limite_da_conta');
            const wait = Date.parse(res.until) - Date.now();
            assert.ok(wait > 2.9 * 3600e3 && wait < 3.1 * 3600e3, `espera de ${wait} ms`);
        }
        assert.equal(sessions().length, 1, 'nenhuma sessão gasta na espera');

        // O reset passou.
        const file = path.join(repo, 'memory/runs', holdFiles()[0]);
        fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), until: new Date(Date.now() - 1).toISOString() }));
        answer({});
        assert.equal((await watcher.dispatchTicket(a.ticket)).action, 'dispatched');
        await a.exited();
        assert.equal(sessions().length, 2);
        assert.match(sessions()[1][1], /RETOMADA: o despacho anterior deste nó parou porque a conta/);
    });

    test(`${mode}: ticket novo que bate no limite antes de existir a Run também espera`, async () => {
        process.env.WATCHER_LIMIT_WAIT = 'on';
        const watcher = loadWatcher(follow);
        write(path.join(repo, 'memory/spec', `${base + 5}-spec.md`), DESCRIPTION);
        const ticket = { ...runAt(base + 6).ticket, id: base + 5, status: { name: 'Aprovada' } };
        answer(LIMIT);
        assert.equal((await watcher.dispatchTicket(ticket)).action, 'dispatched');
        for (const end = Date.now() + 15000; !holdFiles().length && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
        assert.equal((await watcher.dispatchTicket(ticket)).reason, 'limite_da_conta');
        assert.equal(sessions().length, 1);
    });

    test(`${mode}: bateu no limite na sessão que criou a Run: o redespacho sabe do trabalho parcial`, async () => {
        process.env.WATCHER_LIMIT_WAIT = 'on';
        const watcher = loadWatcher(follow);
        const id = base + 7;
        write(path.join(repo, 'memory/spec', `${id}-spec.md`), DESCRIPTION);
        const ticket = { ...runAt(base + 8).ticket, id, status: { name: 'Aprovada' } };
        const dir = path.join(repo, '.claude/worktrees', String(id), 'memory/runs', `${id}-ordenar`);
        const at = new Date().toISOString();
        answer({ ...LIMIT, dir, state: { task_id: `${id}-ordenar`, node: 'plan', history: ['fetch_ticket'], status: 'in_progress', started_at: at, updated_at: at,
            spec_path: `memory/spec/${id}-spec.md`, redmine_ticket: { id, subject: 'Ordenar pedidos', tracker: 'Melhoria', base_branch: 'development' } } });
        assert.equal((await watcher.dispatchTicket(ticket)).action, 'dispatched');
        const state = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); } catch { return {}; } };
        for (const end = Date.now() + 15000; state().events?.at(-1)?.type !== usageLimit.EVENT && Date.now() < end;) await new Promise(r => setTimeout(r, 50));
        assert.equal(state().events?.at(-1)?.type, usageLimit.EVENT);
        assert.match(usageLimit.resumeNote(state()), /trabalho parcial/);
    });

    test(`${mode}: outra conta escolhida no painel não espera`, async () => {
        process.env.WATCHER_LIMIT_WAIT = 'on';
        const watcher = loadWatcher(follow);
        const run = runAt(base + 3);
        answer(LIMIT);
        assert.equal((await watcher.dispatchTicket(run.ticket)).action, 'dispatched');
        await run.waiting();
        write(prefs, JSON.stringify({ claude_config_dir: path.join(tmp, 'home/.claude-outra') }));
        answer({});
        assert.equal((await watcher.dispatchTicket(run.ticket)).action, 'dispatched');
        await run.exited();
    });

    test(`${mode}: flag desligada, nada muda`, async () => {
        delete process.env.WATCHER_LIMIT_WAIT;
        const watcher = loadWatcher(follow);
        const run = runAt(base + 4);
        answer(LIMIT);
        spawned.length = 0;
        assert.equal((await watcher.dispatchTicket(run.ticket)).action, 'dispatched');
        const s = await run.exited();
        assert.equal(s.events.at(-1).type, 'node_error');
        if (!follow) {
            const [, args] = spawned.find(([cmd]) => cmd === '/bin/sh');
            assert.equal(args[1], 'n=$1; l=$2; a=$3; shift 3; claude "$@"; c=$?; "$n" "$l" release "$a" "$c"; exit $c');
            assert.ok(!('usageLimitFile' in JSON.parse(args[5])) && !('logPath' in JSON.parse(args[5])));
            assert.equal(args[6], '-p');
        }
        assert.deepEqual(holdFiles(), []);
        assert.equal((await watcher.dispatchTicket(run.ticket)).action, 'dispatched', 'redespacha no tick seguinte, como hoje');
        await run.exited();
        assert.doesNotMatch(sessions()[1][1], /RETOMADA/);
    });
}
