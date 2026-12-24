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
    assert.deepEqual([cmd.cmd, cmd.sum, cmd.failed, cmd.good], ['npm test', '10 passaram', false, true]);
    assert.deepEqual(kinds(cmd.lines).slice(5), ['ok:✓ t5', 'more:mais 4 passaram', 'sum:10 passed']);
});

test('comando fechado: só a falha fica à vista; aberto, a saída aparece', () => {
    const run = (cmd, text, failed) => T.fromTranscript({ conversation: [use('Bash', { command: cmd }), result(text, failed)] })[0];
    const mvn = run('mvn test', 'Exit code 1\n[INFO] compilando\n[ERROR]   PedidoTest.soma:45 expected 2\nTests run: 12, Failures: 2, Errors: 0\n[ERROR] Re-run Maven using -X', true);
    assert.deepEqual([mvn.failed, mvn.sum], [true, '2 de 12 falharam']);
    assert.deepEqual(mvn.keys.map(l => l.t), ['PedidoTest.soma:45 expected 2']);
    const shut = T.html([mvn], String), open = T.html([mvn], String, () => '', new Set(['1']));
    assert.match(shut, /aria-expanded="false"[\s\S]*PedidoTest/);
    assert.doesNotMatch(shut, /compilando/);
    assert.match(open, /aria-expanded="true"[\s\S]*compilando/);
    // Falha escondida por um cano (sem marca de erro) também conta; ler um log com erro, não.
    assert.equal(run('mvn test | tail -5', 'Tests run: 3, Failures: 1, Errors: 0').failed, true);
    assert.equal(run('grep -n ERROR build.log', '140:[ERROR] x\nBUILD FAILURE').failed, false);
    assert.deepEqual((({ failed, sum }) => [failed, sum])(run('grep x a.txt', 'Exit code 1', true)), [false, 'nada encontrado']);
    assert.equal(run('ls', '').sum, 'sem saída');
    assert.equal(run('mvn test', 'Tests run: 214, Failures: 0, Errors: 0, Skipped: 2').sum, '212 passaram'); // pulado não passou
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
