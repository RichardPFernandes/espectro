// node --test scripts/light-parts.test.js
// F2.10, parte 2: as peças da Run Leve que o teste de ponta a ponta (light-run-watcher.test.js)
// não varre caso a caso: custo do recibo, campo obrigatório do Redmine, texto do despacho,
// leitura de `.java` e saída para o ciclo completo por recusa de QA.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildReceipt, costText } = require('./lib/light-receipt');
const { requiredFields } = require('./light-close');
const { fetchSegment } = require('./lib/fetch-segment');
const { plainJavaCheck, ignoredSince } = require('./lib/ticket-diff');
const { lightStep, startsLight } = require('./light-dispatch');
const lightRun = require('./light-run');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'light-parts-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('custo do recibo: nó sem preço deixa o total desconhecido, nunca zero nem parcial', () => {
    const casos = [
        [undefined, /^desconhecido \(nenhuma sessão medida\)$/],
        [{ nodes: { implement: { runs: 1, cost_usd: 1.5 }, verify: { runs: 1, cost_usd: 0.25 } } }, /^US\$ 1,75 em 2 sessões$/],
        [{ nodes: { implement: { runs: 1, cost_usd: 9, cli_cost_usd: 1.2 }, verify: { runs: 1, cost_usd: 9, cli_cost_usd: 0.3 } } }, /^US\$ 1,50 em 2 sessões$/],
        [{ nodes: { implement: { runs: 1, cost_usd: 1.5 }, verify: { runs: 1, cost_usd: null } } }, /^desconhecido \(sem preço em verify; 2 sessões\)$/],
        [{ nodes: { implement: { runs: 2, cost_usd: 1.5, runs_without_cost: 1 } } }, /^desconhecido/],
        [{ nodes: { implement: { runs: 2, cost_usd: 1.5, cli_cost_usd: 1, runs_without_cli_cost: 1, runs_without_tokens: 1 } } }, /^desconhecido/],
    ];
    for (const [ct, re] of casos) assert.match(costText(ct), re, JSON.stringify(ct));
});

test('recibo: AC não automatizado aparece como tal e na validação manual, e "|" não quebra a tabela', () => {
    const text = buildReceipt({
        state: { retries: { verify: 1 }, light: { question: { text: 'Qual vale?' } } },
        matrix: {
            results: { 'AC-01': { verdict: 'PASS' }, 'AC-02': { verdict: 'NOT_AUTOMATED' } },
            data: { coverage: {
                'AC-01': { evidence: [{ description: 'a|b', type: 'automated-test', result: 'PASS', command: 'mvn test' }, { description: 'falhou', result: 'FAIL' }] },
                'AC-02': { justification: 'ver na tela', evidence: [{ description: 'tela', result: 'NOT_AUTOMATED' }] },
            } },
        },
    });
    assert.match(text, /\| AC-01 \| PASS \| a\\\|b \(`mvn test`\) \|/);
    assert.match(text, /\| AC-02 \| não automatizado \| sem prova automática \|/);
    assert.match(text, /### Validação manual pendente\n- AC-02: ver na tela/);
    assert.match(text, /reprovou 1 vez antes de passar/);
    assert.match(text, /Pergunta feita à pessoa: Qual vale\?/);
});

test('recibo: valor de variável, senha, token e credencial em URL não saem; o resto do comando fica', () => {
    const command = `API_TOKEN=segredo1 DB_SENHA="segredo2 y" ENV=ci mvn -Dtest=PedidoTest --password=segredo3 --token segredo7 -H "Authorization: Bearer segredo4" https://u:segredo5@h/x; curl -u bob:segredo8 h; mysql -psegredo9; DB_PASS=segredo10 GITHUB_PAT=segredo11`;
    const text = buildReceipt({ state: {}, matrix: { results: { 'AC-01': { verdict: 'PASS' }, 'AC-02': { verdict: 'NOT_AUTOMATED' } }, data: { coverage: {
        'AC-01': { evidence: [{ description: 'T#a', type: 'automated-test', result: 'PASS', command }] }, 'AC-02': { justification: 'senha: segredo6 na tela' } } } } });
    assert.doesNotMatch(text, /segredo/);
    assert.match(text, /API_TOKEN=\[oculto\] DB_SENHA=\[oculto\] ENV=ci mvn -Dtest=PedidoTest --password=\[oculto\] --token \[oculto\] /);
    assert.match(text, /\| AC-01 \| PASS \| T#a \(`.*`\) \|/);
});

test('repo irmão com worktree: nem começa como Leve', () => {
    process.env.WATCHER_RUN_LEVEL = 'on';
    try {
        const ticket = { id: 7, subject: 'x', description: 'Ordenar pedidos.' };
        assert.deepStrictEqual([startsLight(ticket, false, null), startsLight(ticket, false, null, () => true)], [true, false]);
    } finally { delete process.env.WATCHER_RUN_LEVEL; }
});

test('conclude só aceita --fail="texto": argumento torto sai com 2 e não grava nada', () => {
    const cli = (...a) => require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'light-run.js'), 'conclude', tmp, ...a], { encoding: 'utf8' });
    for (const args of [['--fail', 'restrição quebrada'], ['--fail='], ['--fail= '], ['--motivo=x']]) {
        const r = cli(...args);
        assert.strictEqual(r.status, 2, args.join(' '));
        assert.match(r.stderr, /Nada foi gravado/);
    }
});

test('JUnit: <error> dentro da saída de um teste que passou não é falha', () => {
    const { parseJUnitXml } = require('./lib/acceptance-evidence');
    const xml = '<testsuite><testcase classname="A" name="ok"><system-out><![CDATA[<error code="1"/></testcase>]]></system-out></testcase><testcase classname="A" name="vazio"><system-out/></testcase>'
        + '<testcase classname="A" name="ruim"><failure>x</failure></testcase><testcase classname="A" name="fim"><system-out>oi</system-out></testcase></testsuite>';
    assert.deepStrictEqual(parseJUnitXml(xml).map(c => [c.name, c.outcome]), [['ok', 'PASS'], ['vazio', 'PASS'], ['ruim', 'FAIL'], ['fim', 'PASS']]);
});

test('relatório do node --test: nome com ">" ou parênteses é lido, e a falha dele aparece', () => {
    const { parseJUnitXml, testTarget, findCases } = require('./lib/acceptance-evidence');
    const xml = '<testsuites><testcase name="AC-08: `:&lt;branch>` remove (sem local)" time="0.1" classname="test"/>' +
        '<testcase name="a -> b" classname="test"><failure message="x > y">z</failure></testcase><testcase name="fim" classname="test"/></testsuites>';
    const cases = parseJUnitXml(xml);
    assert.deepStrictEqual(cases.map(c => [c.name, c.outcome]), [['AC-08: `:<branch>` remove (sem local)', 'PASS'], ['a -> b', 'FAIL'], ['fim', 'PASS']]);
    assert.strictEqual(findCases(cases, testTarget({ test: 'test#AC-08: `:<branch>` remove (sem local)' })).length, 1);
    assert.strictEqual(findCases(cases, testTarget({ test: 'test#a -> b' }))[0].outcome, 'FAIL');
    const pick = (names, target) => findCases(names.map(name => ({ classname: 'test', name, outcome: 'PASS' })), testTarget({ test: `test#${target}` })).map(c => c.name);
    assert.deepStrictEqual(pick(['foo', 'foo (sem)'], 'foo (sem)'), ['foo (sem)']);
    assert.deepStrictEqual(pick(['foo'], 'foo (sem)'), [], 'outro teste não serve de prova');
    assert.deepStrictEqual(pick(['foo', '(x) y'], '(x) y'), ['(x) y']);
    assert.deepStrictEqual(pick(['foo', 'foo(a)'], 'foo(a)'), ['foo(a)']);
    assert.deepStrictEqual(pick(['foo(String)[1]', 'foo[2]', 'bar'], 'foo(String)'), ['foo(String)[1]', 'foo[2]'], 'parametrizado do JUnit');
    assert.strictEqual(parseJUnitXml('<testcase name="diz &amp;quot;oi&amp;quot;" classname="test"/>')[0].name, 'diz "oi"');
});

test('relatório do node --test: teste pai que falha com o subteste passando aparece como falha', () => {
    const { parseJUnitXml, checkEvidence } = require('./lib/acceptance-evidence');
    const report = (name, body) => {
        const file = path.join(tmp, `${name}.test.js`);
        fs.writeFileSync(file, `const test = require('node:test'); const sub = t => t.test('sub', () => {}); const quebra = () => { throw new Error('x'); };\n${body}`);
        const env = { ...process.env };
        delete env.NODE_TEST_CONTEXT; // senão o node acha que é um teste desta suíte e não escreve o relatório
        return parseJUnitXml(require('child_process').spawnSync(process.execPath, ['--test', '--test-reporter=junit', file], { encoding: 'utf8', env }).stdout)
            .map(c => [c.outcome, c.name.replace(/ falha\(s\) que o relatório conta.*/, ' sem nome')]);
    };
    const ok = ['PASS', 'sub'];
    assert.deepStrictEqual(report('verde', "test('pai', async t => { await sub(t); });"), [ok]);
    assert.deepStrictEqual(report('pai', "test('pai', async t => { await sub(t); quebra(); });"), [ok, ['FAIL', '1 sem nome']]);
    assert.deepStrictEqual(report('tempo', "test('pai', { timeout: 50 }, async t => { await sub(t); await new Promise(r => setTimeout(r, 5000)); });"), [ok, ['FAIL', '1 sem nome']]);
    assert.deepStrictEqual(report('folha', "test('folha', quebra);"), [['FAIL', 'folha']], 'falha com nome não conta duas vezes');
    assert.deepStrictEqual(report('todo', "test('depois', { todo: true }, quebra); test('pai', async t => { await sub(t); quebra(); });"),
        [['FAIL', 'depois'], ok, ['FAIL', '1 sem nome']], 'todo que falha não esconde o pai');
    assert.deepStrictEqual(report('nota', "test('pai', async t => { await sub(t); t.diagnostic('fail 0'); quebra(); });"), [ok, ['FAIL', '1 sem nome']]);
    assert.deepStrictEqual(report('filho', "test('pai', async t => { await t.test('sub', quebra); });"), [['FAIL', 'sub'], ['FAIL', '1 sem nome']], 'o pai cai junto com o subteste');
    // Evidência que aponta a classe inteira também enxerga o pai que falhou (ciclo completo).
    const xml = path.join(tmp, 'pai.xml');
    fs.writeFileSync(xml, '<testsuites><testsuite name="pai"><testcase name="sub" classname="test"/></testsuite>\n\t<!-- fail 1 -->\n</testsuites>');
    const actual = target => checkEvidence({ type: 'automated-test', result: 'PASS', description: 'x', test: target, artifact: xml }, '', {}).actual;
    assert.deepStrictEqual([actual('test'), actual('test#sub')], ['FAIL', 'PASS']);
});

test('Redmine 422: só o campo vazio citado no erro ganha "0"', () => {
    const ticket = { custom_fields: [{ id: 1, name: 'Necessita Lib. Plano', value: '' }, { id: 2, name: 'Módulo', value: 'x' }, { id: 3, name: 'Outro', value: '' }] };
    const body = errors => JSON.stringify({ errors });
    assert.deepStrictEqual(requiredFields(ticket, body(['Necessita Lib. Plano não pode ficar vazio', 'Módulo inválido'])), [{ id: 1, value: '0' }]);
    assert.deepStrictEqual(requiredFields(ticket, body(['Status inválido'])), []);
    assert.deepStrictEqual(requiredFields(ticket, 'não é json'), []);
});

test('despacho do ticket novo: a Leve troca o /plan pela entrega e não leva as notas do plano', () => {
    const specCheck = { result: { errors: [], warnings: [{ code: 'X', message: 'aviso' }] }, sourceLabel: 'descrição' };
    const make = light => fetchSegment({ id: 7, light, specCheck, base: 'dev', prismaRoot: '/p' });
    const full = make(false);
    assert.deepStrictEqual(full.commands, ['/fetch-ticket 7', '/plan (use o task-id que acabou de gerar)']);
    // Texto inteiro, para o /plan de quem não liga a flag não mudar sem querer.
    assert.strictEqual(require('crypto').createHash('sha256').update(full.extraNote).digest('hex'), '7970478df1c7e4021ce5cf61a886572ab26bc9c65dc2e295eff760b543b69160');
    assert.match(full.extraNote, /^Ao terminar o \/plan, o handoff\.md[\s\S]*spec-enricher\.js memory\/spec\/7-spec\.md[\s\S]*NÃO rode o \/plan[\s\S]*Inclua no context\.md/);
    const light = make(true);
    assert.deepStrictEqual(light.commands, ['/fetch-ticket 7', '/implement-leve (use o task-id que acabou de gerar)']);
    assert.match(light.extraNote, /^Run Leve: base do diff origin\/dev\. [\s\S]*NÃO rode o \/implement-leve/);
    assert.doesNotMatch(light.extraNote, /handoff|enricher|context\.md/);
});

test('.java: marca de persistência no conteúdo atual ou no anterior, ou leitura que falha, não é "comum"', () => {
    const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, encoding: 'utf8', stdio: 'pipe' }).trim();
    const w = (f, t) => fs.writeFileSync(path.join(tmp, f), t);
    git('init', '-q');
    w('Servico.java', 'class Servico {}'); w('Era.java', '@Entity class Era {}'); w('Vira.java', 'class Vira {}'); w('Apagado.java', '@Table class Apagado {}');
    git('add', '.'); git('commit', '-q', '-m', 'b');
    const base = git('rev-parse', 'HEAD');
    w('Servico.java', 'class Servico { int a; }'); w('Era.java', 'class Era {}'); w('Vira.java', 'import jakarta.persistence.Column; class Vira {}'); w('Novo.java', 'class Novo {}');
    fs.rmSync(path.join(tmp, 'Apagado.java'));
    const plain = plainJavaCheck(tmp, base);
    assert.deepStrictEqual(['Servico.java', 'Novo.java', 'Era.java', 'Vira.java', 'Apagado.java'].map(plain), [true, true, false, false, false]);
    assert.strictEqual(plainJavaCheck(tmp, 'sha-que-nao-existe')('Servico.java'), false);
});

test('arquivo ignorado: pasta de build não conta, pasta de código com o mesmo nome conta, e data antiga não engana', () => {
    const root = fs.mkdtempSync(path.join(tmp, 'ign-'));
    const w = (f, t = 'x') => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
    execFileSync('git', ['init', '-q'], { cwd: root });
    w('.gitignore', 'out/\nbuild/\ntarget/\nnode_modules/\ndata/\n*.gen\n');
    w('src/adapter/in.js'); w('data/sub/velho.json'); w('fora/velho.gen');
    fs.writeFileSync(path.join(tmp, 'movido'), 'x'); fs.utimesSync(path.join(tmp, 'movido'), 1, 1);
    execFileSync('sleep', ['0.05']);
    const since = Date.now();
    execFileSync('sleep', ['0.05']);
    w('src/adapter/out/Repo.js'); w('out/a.js'); w('mod/pom.xml'); w('mod/target/A.class'); w('src/x/node_modules/y/i.js'); w('data/sub/velho.json', 'novo');
    fs.renameSync(path.join(tmp, 'movido'), path.join(root, 'movido.gen'));
    assert.deepStrictEqual(ignoredSince(root, since).sort(), ['data/', 'movido.gen', 'src/adapter/out/']);

    // Pasta que não se consegue listar (volume de container) não derruba a entrega: vale a data dela.
    const real = fs.readdirSync;
    fs.readdirSync = (dir, ...a) => { if (String(dir).endsWith('sub')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); return real(dir, ...a); };
    try { assert.ok(ignoredSince(root, 0).includes('data/')); } finally { fs.readdirSync = real; }

    w('.gitignore', 'bin/\n'); w('cli/package.json', '{}'); w('cli/bin/cli.js'); w('cli/index.js');
    execFileSync('git', ['add', 'cli/index.js'], { cwd: root });
    assert.deepStrictEqual(ignoredSince(root, since), ['cli/bin/']);
});

test('recusa de QA depois do PR: a mesma Run volta como Completa, pelo plan, com a nota para quem assume', async () => {
    const step = state => lightStep({
        ticket: { id: 7, subject: 'x', description: 'Ordenar pedidos.' }, taskId: '7-x', state, dir: tmp, worktreePath: tmp, base: 'dev', isRecusaQA: false,
        repoPath: tmp, writeState: () => {}, findMergeBase: () => null, hasSiblingWorktree: () => false,
    });
    process.env.WATCHER_RUN_LEVEL = 'on';
    try {
        const state = { node: 'implement', status: 'in_progress', qa_retry_count: 1, run_level: 'leve', run_level_reasons: [], history: ['fetch_ticket', 'implement', 'verify', 'commit'], light: { started_at: 'x' } };
        const first = await step(state);
        assert.deepStrictEqual([first.result.reason, state.node, state.run_level, state.run_level_reasons, lightRun.isLight(state)], ['run_level_completo', 'plan', 'completo', ['RECUSA_QA'], false]);
        assert.match((await step(state)).note, /virou Completa \(RECUSA_QA\)[\s\S]*recusa de QA, ela é o critério principal/);
        state.node = 'implement'; // depois do plan, o ciclo é o de sempre
        assert.strictEqual(await step(state), null);
    } finally { delete process.env.WATCHER_RUN_LEVEL; }
});

test('começa Leve só a Run recém-criada: replay, SPEC_CHANGE pendente, plan já feito e Completa ficam de fora', () => {
    const base = { node: 'plan', history: ['fetch_ticket'] };
    assert.strictEqual(lightRun.canStart(base), true);
    for (const extra of [{ replayOf: 'a' }, { spec_change_pending: true }, { history: ['fetch_ticket', 'plan'] }, { run_level: 'completo' }, { light: {} }, { node: 'implement' }]) {
        assert.strictEqual(lightRun.canStart({ ...base, ...extra }), false, JSON.stringify(extra));
    }
});
