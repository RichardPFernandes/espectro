// node --test flow-term.test.js
// Terminal da tela Run (public/flow-term.js): tipo de cada linha, resumo das repetições e escape.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('./public/flow-term.js');

const kinds = lines => lines.filter(l => l.k !== 'blank').map(l => `${l.k}:${l.t}`);
const use = (name, input, extra) => ({ role: 'assistant', source: 'main', content: `[tool_use ${name}] ${JSON.stringify(input)}`, ...extra });
const result = (text, failed) => ({ role: 'tool', source: 'main', content: `[tool_result${failed ? ' ERRO' : ''}] ${text}` });

test('kindOf: teste que passou, falha, aviso e resumo; zero falha não é erro', () => {
    const cases = { '✓ soma a faixa': 'ok', 'ok 3 - soma': 'ok', '✗ soma a faixa': 'err', 'not ok 2 - x': 'err', '[ERROR] falhou': 'err', 'Tests run: 12, Failures: 0, Errors: 0': 'sum',
        'Tests run: 12, Failures: 2, Errors: 0': 'err', '# fail 0': 'sum', '# fail 3': 'err', '12 passed': 'sum', '3 failed, 9 passed': 'err', '[WARNING] x': 'warn', 'BUILD FAILURE': 'err', 'BUILD SUCCESS': 'sum', '  compilando': 'dim', '': 'blank' };
    for (const [line, kind] of Object.entries(cases)) assert.equal(T.kindOf(line), kind, line);
});

test('kindOf: ajuda e stack trace do Maven não são erro; erro lido com grep -n é', () => {
    for (const line of ['[ERROR]', '[ERROR] ', '[ERROR] To see the full stack trace of the errors, re-run Maven with the -e switch.', '[ERROR] Re-run Maven using the -X switch', '[ERROR] [Help 1] http://x', '[ERROR]     at a.B.c(B.java:3)', '    at a.B.c(B.java:3)', '[ERROR] ... 23 more', '[ERROR]   mvn <args> -rf :x']) assert.equal(T.kindOf(line), 'dim', line);
    for (const line of ['140:[ERROR] Falhou', 'target/log.txt:140:[ERROR] Falhou', '[ERROR] Failed to execute goal x -> [Help 1]', '[ERROR]   PedidoTest.soma:45 expected 2']) assert.equal(T.kindOf(line), 'err', line);
});

test('shortCommand: tira o cd do começo e encurta caminho longo', () => {
    const cases = { 'cd /a/b/c/d/e/f && npm test': 'npm test', 'cd "/a b/c" ; cd x && mvn -q test': 'mvn -q test', 'cd /a/b\nls -la': 'ls -la', 'cat /a/b/c/d/e/f/g.txt': 'cat …/d/e/f/g.txt', 'cd /a/b': 'cd /a/b', 'echo cd x && y': 'echo cd x && y' };
    for (const [from, to] of Object.entries(cases)) assert.equal(T.shortCommand(from), to, from);
});

test('transcrição: comando com título e saída guardada, arquivo editado e texto; o pedido e o raciocínio ficam fora', () => {
    const lines = T.fromTranscript({ conversation: [
        { role: 'user', source: 'main', content: 'prompt inteiro' }, { role: 'assistant', source: 'main', content: '[thinking] hum' },
        use('Read', { file_path: '/home/x/y/app/src/a.ts' }), result('conteúdo do arquivo'),
        use('Edit', { file_path: 'src/a.ts', old_string: 'a', new_string: 'a\nb' }), result('ok'),
        use('Bash', { command: 'cd /x/y && npm test', description: 'Roda os testes' }), result(Array.from({ length: 10 }, (_, i) => `✓ t${i}`).join('\n') + '\n10 passed'),
        { role: 'assistant', source: 'main', content: '## Fim\n- **10** testes' },
    ] });
    assert.deepEqual(kinds(lines), ['read:…/y/app/src/a.ts', 'edit:src/a.ts', 'cmd:Roda os testes', 'head:Fim', 'item:**10** testes']);
    assert.equal(lines.find(l => l.k === 'edit').note, '+2 −1');
    const cmd = lines.find(l => l.k === 'cmd');
    assert.deepEqual([cmd.cmd, cmd.sum, cmd.tone], ['npm test', '10 passaram', 'good']);
    assert.deepEqual(kinds(cmd.lines).slice(5), ['ok:✓ t5', 'more:mais 4 passaram', 'sum:10 passed']);
});

test('comando fechado: só a falha fica à vista; aberto, a saída aparece', () => {
    const run = (cmd, text, failed) => T.fromTranscript({ conversation: [use('Bash', { command: cmd }), result(text, failed)] })[0];
    const mvn = run('mvn test', 'Exit code 1\n[INFO] compilando\n[ERROR]   PedidoTest.soma:45 expected 2\nTests run: 12, Failures: 2, Errors: 0\n[ERROR] Re-run Maven using -X', true);
    assert.deepEqual([mvn.tone, mvn.sum], ['bad', '2 de 12 falharam']);
    assert.deepEqual(mvn.keys.map(l => l.t), ['PedidoTest.soma:45 expected 2']);
    const shut = T.html([mvn], String), open = T.html([mvn], String, () => '', new Set(['1']));
    assert.match(shut, /aria-expanded="false"[\s\S]*PedidoTest/);
    assert.doesNotMatch(shut, /compilando/);
    assert.match(open, /aria-expanded="true"[\s\S]*compilando/);
});

const run = (command, text, error) => { const [l] = T.fromTranscript({ conversation: [use('Bash', { command }), result(text, error)] }); return [l.tone, l.sum, (l.keys || []).map(k => k.t)]; };
const look = (...a) => run(...a).slice(0, 2);

test('teste que falhou nunca aparece como sucesso, em nenhum executor', () => {
    const cases = {
        'mocha': ['10 passing (3s)\n2 failing', '2 de 12 falharam'], 'playwright': ['1 failed\n5 passed (3s)', '1 de 6 falhou'],
        'jest': ['Test Suites: 1 failed, 1 passed, 2 total\nTests:       2 failed, 10 passed, 12 total\nSnapshots:   1 passed, 1 total', '2 de 12 falharam'],
        'vitest, arquivo que não carrega': [' Test Files  1 failed | 3 passed (4)\n      Tests  10 passed (10)', 'há teste que falhou'],
        'maven, dois módulos': ['[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 0\n[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 0', '1 de 17 falhou'],
        'node, duas vezes': ['# pass 3\n# fail 2\n# cancelled 0\n# pass 5\n# fail 0\n# cancelled 0', '2 de 10 falharam'], 'node cancelado': ['# pass 3\n# fail 0\n# cancelled 2', '2 de 5 falharam'],
        'node filtrado': ['not ok 3 - soma\nnot ok 9 - y', 'há teste que falhou'],
        'karma': ['Chrome (Linux): Executed 1 of 9 SUCCESS\rChrome (Linux): Executed 9 of 9 (2 FAILED) (0.3 secs)', '2 de 9 falharam'],
        'pytest': ['===== 2 failed, 3 passed in 1.02s =====', '2 de 5 falharam'], 'cortado': ['[ERROR] Tests run: 5, Failures: 1, Errors: 0\n… [truncado: 9000 caracteres]', 'há teste que falhou'],
    };
    for (const [name, [text, sum]] of Object.entries(cases)) assert.deepEqual(look('npm test | tail -50', text), ['bad', sum], name);
    for (const cmd of ['git status --short && mvn test | tail', 'cat pom.xml | head -3; mvn test | tail -5']) assert.deepEqual(look(cmd, 'x\nTests run: 3, Failures: 1, Errors: 0\n[INFO] BUILD FAILURE'), ['bad', '1 de 3 falhou'], cmd);
    assert.deepEqual(look('mvn -q package', '[INFO] BUILD FAILURE', true), ['bad', 'build falhou']);
});

test('teste que passou: soma os módulos, ignora linha por classe e não afirma conta incompleta', () => {
    assert.deepEqual(look('mvn test', '[INFO] Tests run: 5, Failures: 0, Errors: 0, Skipped: 0, Time elapsed: 1 s - in A\n[INFO] Tests run: 5, Failures: 0, Errors: 0, Skipped: 0\n[INFO] Tests run: 14, Failures: 0, Errors: 0, Skipped: 2'), ['good', '17 passaram']);
    assert.deepEqual(look('mvn test', '[INFO] Tests run: 5, Failures: 0, Errors: 0, Time elapsed: 1 s - in A\n… [truncado: 9000 caracteres]'), ['', 'saída cortada']);
    assert.deepEqual(look('npm test', '# pass 4\n# fail 0\n# cancelled 0\n1..4\nnot ok 9 - x # TODO'), ['', '4 passaram']);
    assert.deepEqual(look('npm test && npm run lint', 'Exit code 1\n10 passed\nlint: x', true), ['warn', 'saiu com código 1']);
    assert.deepEqual(look('git commit -m x', '[b 1a2] fix: 3 passed'), ['', '1 linha']);
});

test('âmbar para comando bloqueado ou sem arquivo; vermelho só para teste e build', () => {
    assert.deepEqual(run('rm x', 'Permission to use Bash with command rm x has been denied.', true), ['warn', 'bloqueado', ['Permission to use Bash with command rm x has been denied.']]);
    assert.deepEqual(run('cat a.md b.md', 'Exit code 1\n# Handoff\ntexto\ncat: b.md: No such file or directory', true), ['warn', 'não encontrado', ['cat: b.md: No such file or directory']]);
    assert.deepEqual(run('cat a.md; ls x', 'Exit code 2\n# Handoff\ntexto', true), ['warn', 'saiu com código 2', []]);
    assert.deepEqual(look('cat a.js', "if (t.includes('BUILD FAILURE')) return 1; // 2 failed"), ['', '1 linha']);
    assert.deepEqual(look('grep x a.txt', 'Exit code 1', true), ['', 'nada encontrado']);
    for (const cmd of ['grep -q x pom.xml && mvn -q test', 'git diff --quiet']) assert.deepEqual(look(cmd, 'Exit code 1', true), ['warn', 'saiu com código 1'], cmd);
    assert.equal(look('ls', '')[1], 'sem saída');
});

test('karma: o nome do teste que falhou aparece, não o progresso repetido', () => {
    const progress = Array.from({ length: 9 }, (_, i) => `Chrome (Linux): Executed ${i + 1} of 9 (1 FAILED)`).join('\r');
    assert.deepEqual(run('npx ng test', `Chrome (Linux) Carrinho soma FAILED\n${progress}`), ['bad', '1 de 9 falhou', ['Chrome (Linux) Carrinho soma FAILED']]);
    assert.ok(run('npx ng test', progress)[2].length, 'só o progresso: ele ainda explica a falha');
});

test('falha lida de um log aparece, sem fingir que é a conta do comando', () => {
    assert.deepEqual(run("grep -nE 'ERROR|FAIL' target/build.log | head -20", '140:[ERROR]   PedidoTest.soma:45 expected 2\n141:[ERROR]   PedidoTest.x:50 expected 3\n150:[ERROR] Re-run Maven using -X'),
        ['bad', 'log com 2 linhas de erro', ['PedidoTest.soma:45 expected 2', 'PedidoTest.x:50 expected 3']]);
    assert.deepEqual(look('tail -2 karma.log', 'Chrome (Linux) Carrinho soma FAILED\nChrome (Linux): Executed 9 of 9 (2 FAILED)'), ['bad', 'log com teste que falhou']);
    assert.deepEqual(look('tail -1 build.log', '[INFO] BUILD FAILURE'), ['bad', 'log com build que falhou']);
    assert.deepEqual(look('grep "Tests run" x.log', 'Tests run: 3, Failures: 0, Errors: 0'), ['', '1 linha']);
});

test('resultados em paralelo vão para o comando certo', () => {
    const [a, b] = T.fromTranscript({ conversation: [use('Bash', { command: 'a' }), use('Bash', { command: 'b' }), result('um'), result('um\ndois')] });
    assert.deepEqual([a.sum, b.sum], ['1 linha', '2 linhas']);
});

test('limite de uso vira uma linha de aviso, não falha nem texto do agente', () => {
    const lines = T.fromTranscript({ conversation: [{ role: 'user', content: 'x' }, { role: 'assistant', source: 'main', content: "You've hit your session limit · resets 3pm" }] });
    assert.equal(lines.length, 1);
    assert.deepEqual([lines[0].k, lines[0].limit], ['warn', true]);
});

test('saída longa: fica o começo e o fim, a falha do meio não some e a conta fecha', () => {
    const out = Array.from({ length: 600 }, (_, i) => (i === 300 ? '✗ quebrou aqui' : `linha ${i}`));
    const [cmd] = T.fromTranscript({ conversation: [use('Bash', { command: 'x' }), result(out.join('\n'), true)] });
    assert.ok(cmd.lines.length < 200);
    assert.ok(cmd.lines.some(l => l.k === 'err' && /quebrou aqui/.test(l.t)));
    assert.equal(cmd.lines.reduce((a, l) => a + (l.k === 'more' ? l.n : 1), 0), 600);
});

test('entrada de ferramenta cortada (JSON incompleto) ainda mostra o comando', () => {
    const [line] = T.fromTranscript({ conversation: [{ role: 'assistant', source: 'main', content: '[tool_use Bash] {"command":"npm run build","description":"Comp' }] });
    assert.deepEqual([line.t, line.cmd], ['Comp', 'npm run build']);
});

test('log do ticket: etapas do watcher e resumo do agente sem os sinais do Markdown', () => {
    const at = '2026-01-02T10:00:00Z';
    const lines = T.fromLog([`${at} [watcher] iniciando nó test`, `${at} [claude] **Pronto**`, `${at} [claude] - item`, `${at} [watcher] nó test finalizado (code=detached)`, `${at} [watcher] nó verify finalizado (code=1)`], () => 'Etapa');
    assert.deepEqual(kinds(lines), ['step:Etapa', 'say:**Pronto**', 'item:item', 'ok:Etapa terminou', 'warn:Etapa terminou com erro (código 1)']);
});

test('steps: ordem do grafo, tentativas e só o que foi gravado', () => {
    const t = (nodeId, attempt) => ({ nodeId, attempt, finishedAt: `f${attempt}` });
    assert.deepEqual(T.steps({ transcripts: [t('test', 2), t('plan', 1), t('test', 1), t('outro', 1), null] }, ['plan', 'implement', 'test']),
        [{ node: 'plan', attempts: [1], empty: [], last: 1, finishedAt: 'f1' }, { node: 'test', attempts: [1, 2], empty: [], last: 2, finishedAt: 'f2' }]);
    // Tentativa que caiu no limite antes de trabalhar não é a que abre.
    const dead = n => ({ ...t('plan', n), status: 'failed', messages: 2, tokenUsage: { output_tokens: 0 } });
    const [plan] = T.steps({ transcripts: [t('plan', 1), dead(2), dead(3)] }, ['plan']);
    assert.deepEqual([plan.empty, plan.last], [[2, 3], 1]);
    assert.deepEqual(T.steps({ transcripts: [{ ...dead(1), messages: 1, tokenUsage: { output_tokens: null } }] }, ['plan'])[0].empty, []); // Codex sem medição
    assert.equal(T.steps({ transcripts: [dead(1), dead(2)] }, ['plan'])[0].last, 2);
    assert.deepEqual(T.steps(null, ['plan']), []);
});

test('html: escapa o texto da run antes de dar negrito e código', () => {
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const html = T.html([{ k: 'say', t: '**<img onerror=x>** `<b>`' }, { k: 'cmd', id: 1, t: 'echo "<x>"', cmd: '<y>', full: '<z>', lines: [{ k: 'err', t: '<w>' }], sum: '<s>' }], esc, () => '', new Set(['1']));
    assert.doesNotMatch(html, /<img|<x>|<y>|<z>|<w>|<s>|<code><b>/);
    assert.match(html, /<b>&#60;img onerror=x&#62;<\/b> <code>&#60;b&#62;<\/code>/);
});

test('saída com linhas repetidas: a conta do que ficou escondido soma as repetições', () => {
    const out = [...Array.from({ length: 60 }, (_, i) => `a${i}`), ...Array(50).fill('igual'), ...Array.from({ length: 200 }, (_, i) => `b${i}`)];
    const [cmd] = T.fromTranscript({ conversation: [null, use('Bash', { command: 'x' }), result(out.join('\n'))] });
    assert.equal(cmd.lines.reduce((a, l) => a + (l.n || l.times || 1), 0), out.length);
});

test('linha gigante não trava a tela', () => {
    const big = 200000, start = Date.now();
    for (const text of [`a${' '.repeat(big)}b`, `${'-'.repeat(big)}x`, `${' '.repeat(big)}x`, `| ${'- '.repeat(big / 2)}x`]) {
        const lines = T.fromLog([`2026-01-02T10:00:00Z [claude] ${text}`]);
        assert.ok(lines.every(l => l.t.length <= 2100));
        T.fromTranscript({ conversation: [use('Bash', { command: 'x' }), result(text)] });
        T.html(lines, String);
    }
    assert.ok(Date.now() - start < 1500, `${Date.now() - start} ms`);
});
