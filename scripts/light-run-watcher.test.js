// node --test scripts/light-run-watcher.test.js
// F2.10, parte 2 (AC-01, AC-03 a AC-07): a Run Leve do ticket novo ao PR em draft, pelo despacho
// real do watcher. O `claude` é falso, mas usa a CLI real (light-run.js) e roda `node --test` de
// verdade; git com remoto local, Bitbucket num servidor HTTP local e Redmine no fetch simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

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
const PRISMA_ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'light-run-'));
const repo = path.join(tmp, 'loja');
const remote = path.join(tmp, 'loja.git');
const binDir = path.join(tmp, 'bin');
const calls = path.join(tmp, 'claude.jsonl');
const plan = path.join(tmp, 'papel.json'); // o que o claude falso faz em cada sessão
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

fs.mkdirSync(binDir);
git(tmp, 'init', '-q', '--bare', remote);
git(tmp, 'init', '-q', '-b', 'development', repo);
git(repo, 'config', 'user.email', 't@t'); git(repo, 'config', 'user.name', 't'); git(repo, 'config', 'commit.gpgsign', 'false');
write(path.join(repo, '.gitignore'), 'memory\n.claude/\n.env\ngerado/\n*.log\n');
write(path.join(repo, '.gitattributes'), '* text\n');
write(path.join(repo, 'src/pedidos.js'), 'exports.listar = p => p;\n');
write(path.join(repo, '.claude/spec-hash-config.json'), fs.readFileSync(path.join(PRISMA_ROOT, '.claude/spec-hash-config.json'), 'utf8'));
git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', 'base');
git(repo, 'remote', 'add', 'origin', remote); git(repo, 'push', '-q', 'origin', 'development');

// Sessão falsa: executa a lista de passos da vez, com a CLI e o node de verdade.
write(path.join(binDir, 'claude'), `#!/usr/bin/env node
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + '\\n');
const [task, sessions] = JSON.parse(fs.readFileSync(${JSON.stringify(plan)}, 'utf8'));
const steps = sessions.shift() || [];
fs.writeFileSync(${JSON.stringify(plan)}, JSON.stringify([task, sessions]));
const run = 'memory/runs/' + task, id = task.split('-')[0];
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const cli = (...a) => { const r = spawnSync(process.execPath, [${JSON.stringify(path.join(__dirname, 'light-run.js'))}, ...a], { encoding: 'utf8' });
    fs.appendFileSync(${JSON.stringify(path.join(tmp, 'cli.log'))}, JSON.stringify([a[0], r.status, r.stdout + r.stderr]) + '\\n'); };
for (const [op, a, b] of steps) {
    if (op === 'rm') fs.rmSync(a);
    else if (op === 'fetch') {
        w('memory/spec/' + id + '-spec.md', ${JSON.stringify(DESCRIPTION)} + (a || ''));
        w('/tmp/' + task + '.json', JSON.stringify({ task_id: task, node: 'plan', history: ['fetch_ticket'], status: 'in_progress', started_at: new Date().toISOString(),
            updated_at: new Date().toISOString(), redmine_ticket: { id: Number(id), subject: 'Ordenar pedidos', tracker: 'Melhoria', base_branch: 'development' } }));
        spawnSync(process.execPath, [${JSON.stringify(path.join(PRISMA_ROOT, 'scripts/state-writer.js'))}, 'init', run, '--input=/tmp/' + task + '.json']);
        fs.unlinkSync('/tmp/' + task + '.json');
        spawnSync(process.execPath, [${JSON.stringify(path.join(__dirname, 'lib', 'spec-version.js'))}, 'init', run]);
    } else if (op === 'write') w(a, b);
    else if (op === 'junit') {
        fs.mkdirSync(run + '/evidence', { recursive: true });
        const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
        spawnSync(process.execPath, ['--test', '--test-reporter=junit', '--test-reporter-destination=' + run + '/evidence/' + (a || 'junit') + '.xml', 'test/pedidos.test.js'], { env });
    } else if (op === 'git') spawnSync('git', a, { stdio: 'inherit' });
    else if (op === 'matrix') w(run + '/acceptance-evidence.json', JSON.stringify({ coverage: a }));
    else if (op === 'cli') cli(a, run, ...(b || []));
}
`);
fs.chmodSync(path.join(binDir, 'claude'), 0o755);

Object.assign(process.env, {
    REPO_PATH: repo, REDMINE_URL: 'http://redmine.test', REDMINE_API_KEY: 'k', SPEC_AUTO_REPAIR: '0', HOME: path.join(tmp, 'home'),
    PATH: `${binDir}:${process.env.PATH}`, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1', DASHBOARD_PREFS_FILE: path.join(tmp, 'prefs.json'),
});
for (const k of ['WATCHER_RUN_LEVEL', 'WATCHER_PLAN_IMPLEMENT_CHAIN', 'WATCHER_PHASE_EFFORT', 'SIBLING_REPOS', 'BITBUCKET_WORKSPACE', 'BITBUCKET_API_TOKEN', 'BITBUCKET_EMAIL', 'STATE_EXECUTION_ID']) delete process.env[k];
write(path.join(tmp, 'home', '.gitconfig'), '[user]\n\tname = t\n\temail = t@t\n');

const redmine = [];
let ticketStatusReply = () => 200;
global.fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (opts.method === 'PUT') redmine.push(body.issue);
    const status = body?.issue?.status_id ? ticketStatusReply(body.issue) : 200;
    const text = status === 422 ? JSON.stringify({ errors: ['Necessita Lib. Plano não pode ficar em branco'] }) : JSON.stringify({ issue: { journals: [] } });
    return { ok: status < 300, status, json: async () => JSON.parse(text), text: async () => text };
};
const prs = [];
const bitbucket = http.createServer((req, res) => {
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
        const send = o => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(o)); };
        if (req.method === 'POST') { prs.push(JSON.parse(body)); return send({ id: prs.length, links: { html: { href: `https://bitbucket.org/w/loja/pull-requests/${prs.length}` } } }); }
        return send({ values: [] });
    });
});

process.argv.push('--follow'); // o despacho espera a sessão falsa terminar
const watcher = require('./readmine-watcher');

test.before(async () => {
    await new Promise(r => bitbucket.listen(0, '127.0.0.1', r));
    process.env.BITBUCKET_API_BASE = `http://127.0.0.1:${bitbucket.address().port}`;
});
test.after(() => { bitbucket.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
test.beforeEach(() => { process.env.WATCHER_RUN_LEVEL = 'on'; credentials(true); ticketStatusReply = () => 200; });

const CREDS = { BITBUCKET_WORKSPACE: 'w', BITBUCKET_API_TOKEN: 't', BITBUCKET_EMAIL: 'e' };
const credentials = on => { for (const [k, v] of Object.entries(CREDS)) if (on) process.env[k] = v; else delete process.env[k]; };
const CODE = 'exports.listar = p => [...p].sort((a, b) => b.data - a.data);\n';
const TEST = `const test = require('node:test'); const assert = require('assert'); const { listar } = require('../src/pedidos');
test('mais novo primeiro', () => assert.deepStrictEqual(listar([{ data: 1 }, { data: 2 }]).map(p => p.data), [2, 1]));
test('vazia', () => assert.deepStrictEqual(listar([]), []));
`;
const DECISION = '\n## Decisões de Implementação\n\n### implement · 2026-12-23T10:00:00Z · T\n- Decisão: preparação do teste antigo ajustada.\n- Motivo: dado novo.\n- Impacto no spec: Nenhum critério alterado\n';
const pass = (id, name, file = 'junit') => ({ status: 'PASS', evidence: [{ description: name, test: `test#${name}`, type: 'automated-test', result: 'PASS',
    artifact: `memory/runs/${id}-ordenar/evidence/${file}.xml`, command: 'node --test' }] });
const matrix = (id, file) => ({ 'AC-01': pass(id, 'mais novo primeiro', file), 'AC-02': pass(id, 'vazia', file) });
const delivery = (extra = [], code = CODE) => [['cli', 'start'], ['write', 'src/pedidos.js', code], ['write', 'test/pedidos.test.js', TEST], ...extra, ['cli', 'deliver']];
const conference = (id, file) => [['junit', file], ['matrix', matrix(id, file)], ['cli', 'conclude']];

function begin(id, sessions, extra = {}) {
    fs.writeFileSync(plan, JSON.stringify([`${id}-ordenar`, sessions]));
    fs.writeFileSync(calls, ''); fs.writeFileSync(path.join(tmp, 'cli.log'), '');
    redmine.length = 0; prs.length = 0;
    const wt = path.join(repo, '.claude', 'worktrees', String(id));
    const runs = path.join(wt, 'memory', 'runs');
    const dir = path.join(runs, `${id}-ordenar`);
    write(path.join(repo, 'memory', 'spec', `${id}-spec.md`), extra.description || DESCRIPTION); // spec já liberada
    const ticket = { id, subject: 'Ordenar pedidos', description: DESCRIPTION, status: { name: 'Aprovada' }, tracker: { name: 'Melhoria' }, updated_on: new Date().toISOString(),
        custom_fields: [{ name: 'Branch Liberação', value: 'Dev - Local' }, { id: 7, name: 'Necessita Lib. Plano', value: '' }, { id: 9, name: 'Apontamentos Desenvolvedor', value: '' }], ...extra };
    return {
        wt, dir, ticket, archived: path.join(runs, '_archive', `${id}-ordenar`), tick: () => watcher.dispatchTicket(ticket),
        state: () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')),
        setState: patch => { const f = path.join(dir, 'state.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), ...patch })); },
        commits: () => Number(git(wt, 'rev-list', '--count', 'origin/development..HEAD')),
    };
}
const prompts = () => fs.readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
const cliLog = () => fs.readFileSync(path.join(tmp, 'cli.log'), 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l));

test('AC-01: flag desligada ou só observando, o ticket novo segue para o /plan e o estado não ganha campo', async () => {
    for (const [id, flag] of [[94001, undefined], [94002, 'off'], [94003, 'observe']]) {
        if (flag) process.env.WATCHER_RUN_LEVEL = flag; else delete process.env.WATCHER_RUN_LEVEL;
        const r = begin(id, [[['fetch']], []]);
        await r.tick();
        await r.tick(); // a Run ficou no plan: o despacho é o /plan de sempre
        const [first, second] = prompts().map(a => a[1]);
        assert.match(first, new RegExp(`Rode, nesta ordem: /fetch-ticket ${id}, /plan \\(use o task-id`));
        assert.match(second, new RegExp(`Rode, nesta ordem: /plan ${id}-ordenar\\.`));
        assert.doesNotMatch(first + second, /leve/i);
        assert.ok(!('light' in r.state()) && r.state().node === 'plan');
    }
});

test('AC-03 e AC-07: duas sessões, a segunda sem o relato da primeira, e o fechamento abre o PR com o recibo sem IA', async () => {
    const id = 94010;
    const r = begin(id, [[['fetch', DECISION], ...delivery()], conference(id)]);
    assert.strictEqual((await r.tick()).node, 'fetch_ticket');
    let s = r.state();
    assert.deepStrictEqual([s.node, s.run_level, s.history], ['verify', 'leve', ['fetch_ticket', 'implement']]);
    assert.deepStrictEqual(s.events.filter(e => e.type === 'node_end').map(e => e.node), ['fetch_ticket', 'implement']);

    assert.strictEqual((await r.tick()).node, 'verify');
    s = r.state();
    assert.deepStrictEqual([s.node, s.spec_conformance.verdict, s.spec_conformance.failures], ['commit', 'PASS', []], JSON.stringify(cliLog()));
    assert.strictEqual(r.commits(), 0, 'nada foi commitado antes do fechamento');

    assert.deepStrictEqual(await r.tick(), { action: 'dispatched', taskId: `${id}-ordenar`, node: 'commit' });
    const argv = prompts();
    assert.strictEqual(argv.length, 2, 'só duas sessões, e nenhuma no fechamento');
    const session = a => a[a.indexOf('--session-id') + 1];
    assert.notStrictEqual(session(argv[0]), session(argv[1]));
    assert.ok(!argv.flat().some(a => ['--resume', '-r', '--continue', '-c'].includes(a)));
    assert.match(argv[1][1], /Rode, nesta ordem: \/verify-leve 94010-ordenar\./);
    assert.match(argv[1][1], /Spec: memory\/spec\/94010-spec\.md\. Diff: compare o worktree com [0-9a-f]{40} \(2 arquivo\(s\): src\/pedidos\.js, test\/pedidos\.test\.js\)\. Testes no diff: test\/pedidos\.test\.js\./);

    assert.strictEqual(r.commits(), 1);
    assert.deepStrictEqual(git(r.wt, 'show', '--name-only', '--format=%s', 'HEAD').split('\n').filter(Boolean), [`${id} - Ordenar pedidos [spec_version=1]`, 'src/pedidos.js', 'test/pedidos.test.js']);
    assert.strictEqual(git(remote, 'rev-parse', String(id)), git(r.wt, 'rev-parse', 'HEAD'));
    assert.strictEqual(prs.length, 1);
    const [pr] = prs;
    assert.deepStrictEqual([pr.draft, pr.title, pr.destination.branch.name], [true, `Melhoria #${id} - Ordenar pedidos`, 'development']);
    for (const re of [/^Spec: memory\/spec\/94010-spec\.md · spec_version=1/, /Nível: Leve\. Motivo:/, /\| AC-01 \| PASS \| mais novo primeiro \(`node --test`\) \|/,
        /Custo das sessões: desconhecido/, /Validação manual pendente\nNenhuma/, /passou na primeira/]) assert.match(pr.description, re);
    assert.strictEqual(redmine.filter(i => i.status_id === 20).length, 1);
    assert.ok(redmine.some(i => i.custom_fields?.[0].id === 9), 'apontamentos gravados no ticket');

    assert.ok(!fs.existsSync(r.dir));
    const done = JSON.parse(fs.readFileSync(path.join(r.archived, 'state.json'), 'utf8'));
    assert.deepStrictEqual([done.status, done.pr_status, done.pr_id, done.history.at(-1)], ['committed', 'draft', 1, 'commit']);
    assert.strictEqual(done.pull_request.loja.url, 'https://bitbucket.org/w/loja/pull-requests/1');
    const Ajv = require('ajv');
    const ajv = new Ajv({ allErrors: true, strict: false });
    try { require('ajv-formats')(ajv); } catch { /* opcional */ }
    const valid = ajv.compile(JSON.parse(fs.readFileSync(path.join(PRISMA_ROOT, '.graph/schemas/state.schema.json'), 'utf8')));
    assert.ok(valid(done), JSON.stringify(valid.errors));
});

test('AC-04: diff que toca área de risco vai ao plan como Completa, com o motivo e o diff intacto', async () => {
    const id = 94020;
    const r = begin(id, [[['fetch'], ...delivery([['write', 'package.json', '{}\n']])], []]);
    await r.tick();
    const res = await r.tick();
    assert.deepStrictEqual([res.action, res.reason, res.node], ['skip', 'run_level_completo', 'plan']);
    const s = r.state();
    assert.deepStrictEqual([s.node, s.run_level, s.run_level_reasons, !!s.light.ended_at], ['plan', 'completo', ['DIFF_CONFIG'], true]);
    assert.strictEqual(fs.readFileSync(path.join(r.wt, 'src/pedidos.js'), 'utf8'), CODE);
    assert.ok(fs.existsSync(path.join(r.wt, 'package.json')));
    await r.tick();
    const last = prompts().at(-1)[1];
    assert.match(last, /Rode, nesta ordem: \/plan 94020-ordenar\. {2}Esta Run começou Leve e virou Completa \(DIFF_CONFIG\)/);
    assert.deepStrictEqual([r.commits(), prs.length], [0, 0]);
});

test('AC-04: risco que só aparece depois da conferência também não chega ao commit', async () => {
    const id = 94021;
    const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    write(path.join(r.wt, 'package.json'), '{}\n');
    assert.strictEqual((await r.tick()).reason, 'run_level_completo');
    assert.deepStrictEqual([r.state().node, r.commits(), prs.length], ['plan', 0, 0]);
});

test('AC-05: reprovou, volta à entrega com o motivo; passou na segunda e o recibo diz', async () => {
    const id = 94030;
    const r = begin(id, [
        [['fetch'], ...delivery([], 'exports.listar = p => p;// nada\n')], conference(id, 'um'),
        delivery(), conference(id, 'dois'),
    ]);
    await r.tick(); await r.tick();
    let s = r.state();
    assert.deepStrictEqual([s.node, s.status, s.retries.verify, s.spec_conformance.verdict], ['implement', 'in_progress', 1, 'FAIL']);
    assert.strictEqual(r.commits(), 0);
    await r.tick();
    const retry = prompts()[2][1];
    assert.match(retry, /Rode, nesta ordem: \/implement-leve 94030-ordenar\./);
    assert.match(retry, /reprovou a entrega anterior[\s\S]*RESULT_MISMATCH: AC-01/);
    await r.tick();
    s = r.state();
    assert.strictEqual(s.node, 'commit', JSON.stringify(s.spec_conformance.failures));
    await r.tick();
    assert.match(prs[0].description, /reprovou 1 vez antes de passar/);
});

test('AC-05: na segunda reprovação a Run para e chama a pessoa, sem commit', async () => {
    const id = 94031;
    const bad = delivery([], 'exports.listar = p => p;// nada\n');
    const r = begin(id, [[['fetch'], ...bad], conference(id, 'um'), bad, conference(id, 'dois')]);
    for (let i = 0; i < 4; i += 1) await r.tick();
    assert.deepStrictEqual([r.state().status, r.state().retries.verify], ['escalated', 2]);
    assert.strictEqual((await r.tick()).reason, 'status_escalated');
    assert.deepStrictEqual([prompts().length, r.commits(), prs.length], [4, 0, 0]);
});

test('AC-05: sem prova, com relatório velho, com teste que não rodou ou com código mudado na conferência não há commit', async () => {
    const manual = { status: 'PASS', evidence: [{ description: 'olhei e está certo', type: 'manual', result: 'PASS' }] };
    const naoAuto = { status: 'NOT_AUTOMATED', justification: 'a pessoa confere na tela do preview', evidence: [{ description: 'ver a tela', type: 'manual', result: 'NOT_AUTOMATED', justification: 'a pessoa confere na tela do preview' }] };
    const casos = [
        [94040, [], () => [['cli', 'conclude']], /EVIDENCE_MISSING/],
        [94041, [], x => [['junit'], ['matrix', { ...matrix(x), 'AC-02': manual }], ['cli', 'conclude']], /MANUAL_EVIDENCE_UNVERIFIED: AC-02/],
        [94042, [['junit']], x => [['matrix', matrix(x)], ['cli', 'conclude']], /EVIDENCE_OLD: AC-01/],
        [94043, [], x => [['junit'], ['matrix', { ...matrix(x), 'AC-02': pass(x, 'teste que não existe') }], ['cli', 'conclude']], /TEST_NOT_EXECUTED: AC-02/],
        [94044, [], x => [['write', 'src/pedidos.js', `${CODE}// ajeitei\n`], ...conference(x)], /CODE_CHANGED/],
        [94045, [], x => [['junit'], ['matrix', { 'AC-01': naoAuto, 'AC-02': naoAuto }], ['cli', 'conclude']], /NOTHING_PROVEN/],
        // Nota escrita pela própria sessão não prova nada, mesmo com arquivo apontado.
        [94047, [], x => [['junit'], ['write', `memory/runs/${x}-ordenar/evidence/nota.txt`, 'ok'], ['matrix', { ...matrix(x),
            'AC-02': { status: 'PASS', evidence: [{ description: 'li o código', type: 'static-analysis', result: 'PASS', artifact: `memory/runs/${x}-ordenar/evidence/nota.txt` }] } }], ['cli', 'conclude']], /NO_TEST_PROOF: AC-02/],
        // Os dois ACs passam, mas outro teste do mesmo relatório quebrou.
        [94048, [['write', 'test/pedidos.test.js', `${TEST}test('comportamento antigo', () => assert.ok(false));\n`]], x => conference(x), /TEST_BROKEN: .*comportamento antigo/],
        // O pai falha e o subteste passa: o relatório do node só conta a falha, sem dar o nome.
        [94053, [['write', 'test/pedidos.test.js', `${TEST}test('pai', async t => { await t.test('sub', () => {}); assert.ok(false); });\n`]], x => conference(x), /TEST_BROKEN: .*1 falha/],
        [94049, [], x => [['junit'], ['matrix', matrix(x)], ['cli', 'conclude', ['--fail=restrição quebrada em src/pedidos.js']]], /REJECTED: restrição quebrada/],
        // Arquivo commitado pela sessão e apagado do disco: não está no diff, mas iria no push.
        [94051, [['write', 'package.json', '{}'], ['git', ['add', 'package.json']], ['git', ['commit', '-qm', 'x']], ['git', ['rm', '-q', 'package.json']]], x => conference(x), /COMMIT_OUTSIDE_CLOSE/],
        // Relatório com falha numa subpasta, como a do surefire copiada para evidence/.
        [94052, [], x => [['junit'], ['write', `memory/runs/${x}-ordenar/evidence/surefire/TEST-B.xml`, '<testsuite><testcase classname="B" name="c"><failure/></testcase></testsuite>'],
            ['matrix', matrix(x)], ['cli', 'conclude']], /TEST_BROKEN: .*B#c/],
        [94046, [], x => [['junit'], ['matrix', { 'AC-01': pass(x, 'mais novo primeiro') }], ['cli', 'conclude']], /AC_WITHOUT_EVIDENCE: AC-02/],
    ];
    for (const [id, before, steps, code] of casos) {
        const r = begin(id, [[['fetch'], ...delivery(before)], steps(id)]);
        await r.tick(); await r.tick();
        const s = r.state();
        assert.deepStrictEqual([s.node, s.spec_conformance?.verdict], ['implement', 'FAIL'], `${id}: ${JSON.stringify(cliLog())}`);
        assert.match(s.spec_conformance.failures.join('\n'), code);
        assert.strictEqual(git(r.wt, 'log', '--format=%s', 'origin/development..HEAD').includes('Ordenar'), false, 'nenhum commit do fechamento');
        assert.strictEqual(prs.length, 0);
    }
});

test('AC-05: código mudado depois do PASS não é commitado', async () => {
    const id = 94050;
    const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    fs.appendFileSync(path.join(r.wt, 'src/pedidos.js'), '// depois\n');
    assert.strictEqual((await r.tick()).reason, 'conferencia_nao_vale_mais');
    assert.deepStrictEqual([r.state().node, r.commits(), prs.length], ['implement', 0, 0]);
    assert.match(r.state().light.last_failure.reasons.join(' '), /CODE_CHANGED/);
});

test('AC-06: contradição para a Run uma vez, com as opções; respondida, não pergunta de novo', async () => {
    const id = 94060;
    const ask = ['cli', 'question', ['--question=AC-01 exige ordenar e a restrição proíbe. O que vale?', '--option=Ordenar', '--option=Não ordenar']];
    const r = begin(id, [[['fetch'], ['cli', 'start'], ask], [ask, ...delivery()]]);
    await r.tick();
    let s = r.state();
    assert.deepStrictEqual([s.status, s.node, s.light.question.options], ['blocked', 'implement', ['Ordenar', 'Não ordenar']]);
    assert.strictEqual((await r.tick()).reason, 'status_blocked');
    assert.strictEqual(prompts().length, 1, 'parada: nenhuma sessão nova');

    // A pessoa responde: o watcher retoma e guarda a mensagem (aqui, o estado que isso deixa).
    r.setState({ status: 'in_progress', human_inputs: [{ timestamp: new Date().toISOString(), content: 'Pode ordenar.' }] });
    await r.tick();
    assert.match(prompts()[1][1], /Pergunta já feita nesta Run: "AC-01 exige ordenar[\s\S]*Resposta da pessoa: Pode ordenar\. Não pergunte de novo/);
    const refused = cliLog().filter(([cmd]) => cmd === 'question').at(-1);
    assert.strictEqual(refused[1], 1);
    assert.match(refused[2], /já perguntou[\s\S]*Pode ordenar/);
    s = r.state();
    assert.deepStrictEqual([s.status, s.node], ['in_progress', 'verify']);
});

test('fechamento que falha para a Run com o motivo; ao retomar, não repete commit nem PR', async () => {
    const id = 94070;
    const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    ticketStatusReply = () => 500;
    assert.strictEqual((await r.tick()).reason, 'fechamento_leve_parou');
    assert.strictEqual(r.state().status, 'blocked');
    assert.match(r.state().blocked_reason, /Ag Merge/);
    // Retomada: o workflow exige um campo vazio, preenchido com "0" na segunda tentativa.
    ticketStatusReply = issue => (issue.custom_fields ? 200 : 422);
    r.setState({ status: 'in_progress' });
    assert.strictEqual((await r.tick()).action, 'dispatched');
    assert.deepStrictEqual(redmine.filter(i => i.status_id).at(-1), { status_id: 20, custom_fields: [{ id: 7, value: '0' }] });
    assert.strictEqual(r.commits(), 1);
    assert.strictEqual(prompts().length, 2);
});

test('fechamento refeito depois de nova entrega: remoção já commitada e arquivo que saiu do diff não travam', async () => {
    const id = 94073;
    const second = [['write', 'src/pedidos.js', `${CODE}// ajuste\n`], ['rm', 'src/extra.js'], ['cli', 'deliver']];
    const r = begin(id, [[['fetch'], ...delivery([['rm', '.gitattributes'], ['write', 'src/extra.js', '1;\n']])], conference(id, 'um'), second, conference(id, 'dois')]);
    await r.tick(); await r.tick();
    ticketStatusReply = () => 500;
    assert.strictEqual((await r.tick()).reason, 'fechamento_leve_parou');
    ticketStatusReply = () => 200;
    r.setState({ status: 'in_progress' });
    fs.appendFileSync(path.join(r.wt, 'src/pedidos.js'), '// a pessoa mexeu\n');
    assert.strictEqual((await r.tick()).reason, 'conferencia_nao_vale_mais');
    await r.tick(); await r.tick();
    const res = await r.tick();
    assert.strictEqual(res.action, 'dispatched', JSON.stringify(res));
    assert.deepStrictEqual(git(r.wt, 'diff', '--name-only', 'origin/development', 'HEAD').split('\n'), ['.gitattributes', 'src/pedidos.js', 'test/pedidos.test.js']);
    assert.strictEqual(git(remote, 'rev-parse', String(id)), git(r.wt, 'rev-parse', 'HEAD'));
});

test('mensagem da pessoa antes do fechamento para a Run; só fecha depois que ela é interpretada como "siga"', async () => {
    const id = 94074;
    const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    const text = 'PARE. Não abra o PR.';
    write(path.join(r.dir, 'human-input.md'), text);
    assert.strictEqual((await r.tick()).reason, 'mensagem_antes_do_fechamento');
    assert.deepStrictEqual([r.state().status, r.commits(), prs.length], ['blocked', 0, 0]);
    assert.ok(fs.existsSync(path.join(r.dir, 'human-input.md')), 'a mensagem continua lá para ser interpretada');
    // O intérprete decidiu seguir (o estado que ele deixa).
    r.setState({ status: 'in_progress', human_input_interpretations: [{ at: new Date().toISOString(), action: 'resume', intent: 'resume', from_status: 'blocked', from_node: 'commit', node: 'commit',
        confidence: 1, understood: 'pode seguir', reply: 'ok', message_hash: require('./lib/human-input-intent').messageHash(text) }] });
    const res = await r.tick();
    assert.strictEqual(res.action, 'dispatched', JSON.stringify(res));
    const done = JSON.parse(fs.readFileSync(path.join(r.archived, 'state.json'), 'utf8'));
    assert.deepStrictEqual([done.human_inputs.at(-1).content, prs.length], [text, 1]);
});

test('arquivo ignorado pelo git: com "add -f" vai ao commit; sem isso, a conferência e o recibo dizem que fica fora', async () => {
    const id = 94075;
    const r = begin(id, [[['fetch'], ...delivery([['write', 'gerado/x.js', '1;\n'], ['git', ['add', '-f', 'gerado/x.js']], ['write', 'solto.log', 'x']])], conference(id)]);
    await r.tick(); await r.tick();
    assert.match(prompts()[1][1], /Ficam fora do commit, pelo \.gitignore: solto\.log\. Se a entrega/);
    const res = await r.tick();
    assert.strictEqual(res.action, 'dispatched', JSON.stringify(res));
    assert.match(git(r.wt, 'show', '--name-only', '--format=', 'HEAD'), /^gerado\/x\.js$/m);
    assert.match(prs[0].description, /Fora do PR, pelo \.gitignore: `solto\.log`/);
});

test('commit que a pessoa já tinha na branch não reprova a entrega, e a Run fecha', async () => {
    const id = 94076;
    const r = begin(id, [[['fetch'], ['write', 'src/antes.js', '1;\n'], ['git', ['add', 'src/antes.js']], ['git', ['commit', '-qm', 'da pessoa']], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    const res = await r.tick();
    assert.strictEqual(res.action, 'dispatched', JSON.stringify(res));
    assert.strictEqual(r.commits(), 2);
});

test('sem credencial do Bitbucket: commit local e recibo na pasta da Run, sem push nem mudança no ticket', async () => {
    const id = 94071;
    credentials(false);
    const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
    await r.tick(); await r.tick();
    assert.strictEqual((await r.tick()).action, 'dispatched');
    assert.deepStrictEqual([r.commits(), prs.length, redmine.filter(i => i.status_id).length], [1, 0, 0]);
    assert.match(fs.readFileSync(path.join(r.archived, 'recibo.md'), 'utf8'), /## Recibo da Run/);
    assert.throws(() => git(remote, 'rev-parse', '--verify', String(id)));
});

test('hook de commit que muda o conteúdo para o fechamento antes do push', async () => {
    const id = 94072;
    const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
    write(hook, '#!/bin/sh\necho "// hook" >> src/pedidos.js\ngit add src/pedidos.js\n');
    fs.chmodSync(hook, 0o755);
    try {
        const r = begin(id, [[['fetch'], ...delivery()], conference(id)]);
        await r.tick(); await r.tick();
        assert.strictEqual((await r.tick()).reason, 'fechamento_leve_parou');
        assert.match(r.state().blocked_reason, /não ficou igual ao que foi conferido/);
        assert.strictEqual(prs.length, 0);
        assert.strictEqual(r.state().light.commit, git(r.wt, 'rev-parse', 'HEAD'), 'o commit parado continua reconhecido como do fechamento');
    } finally { fs.rmSync(hook); }
});

test('ticket com termo sensível: diff comum segue Leve com aviso; arquivo com o termo no nome vai ao plan', async () => {
    const description = `${DESCRIPTION}\nMexe na autorização de quem vê a lista.`;
    const a = begin(94100, [[['fetch'], ...delivery()], conference(94100)], { description });
    await a.tick(); await a.tick();
    assert.match(prompts()[1][1], /O ticket cita termo sensível/);
    await a.tick();
    assert.match(prs[0].description, /\*\*Atenção:\*\* o ticket cita termo sensível/);

    const b = begin(94101, [[['fetch'], ...delivery([['write', 'src/permissaoLista.js', 'module.exports = 1;\n']])], []], { description });
    await b.tick();
    assert.strictEqual((await b.tick()).reason, 'run_level_completo');
    assert.deepStrictEqual([b.state().node, b.state().run_level_reasons], ['plan', ['TERMO_SENSIVEL']]);
    assert.ok(fs.existsSync(path.join(b.wt, 'src/permissaoLista.js')), 'o diff fica');
});

test('Completo desde o ticket: pedido da pessoa e recusa de QA que perdeu o status', async () => {
    const casos = [
        [94081, { description: `${DESCRIPTION}\n**Nível da Run:** completo` }, null],
        [94082, {}, { ticket_id: 94082, run_level_qa: true }],
    ];
    for (const [id, extra, gate] of casos) {
        const r = begin(id, [[]], extra);
        if (gate) write(path.join(repo, 'memory', 'runs', `${id}-spec-gate.json`), JSON.stringify(gate));
        await r.tick();
        assert.match(prompts()[0][1], /\/plan \(use o task-id/, String(id));
    }
});

test('Run parada antes da entrega retoma como Leve; spec sem AC numerado e flag desligada no meio viram Completa', async () => {
    const a = begin(94090, [[['fetch']], delivery()]);
    await a.tick();
    assert.strictEqual(a.state().node, 'plan');
    assert.deepStrictEqual(a.state().events.filter(e => e.type === 'node_end').map(e => e.node), ['fetch_ticket'], 'a entrega não começou');
    await a.tick();
    assert.match(prompts()[1][1], /\/implement-leve 94090-ordenar\./);
    assert.strictEqual(a.state().node, 'verify');
    delete process.env.WATCHER_RUN_LEVEL;
    assert.strictEqual((await a.tick()).reason, 'run_level_completo');
    assert.deepStrictEqual([a.state().node, a.state().run_level_reasons], ['plan', ['FLAG_DESLIGADA']]);

    process.env.WATCHER_RUN_LEVEL = 'on';
    const b = begin(94091, [[['fetch'], ['write', 'memory/spec/94091-spec.md', DESCRIPTION.replace(/AC-0\d: /g, '')], ['cli', 'start']], []]);
    await b.tick();
    assert.deepStrictEqual([b.state().node, b.state().run_level_reasons, 'light' in b.state()], ['plan', ['SPEC_SEM_AC'], false]);
});
