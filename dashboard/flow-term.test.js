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

test('transcrição: comando, saída resumida, arquivo editado e texto do agente; o pedido e o raciocínio ficam fora', () => {
    const lines = T.fromTranscript({ conversation: [
        { role: 'user', source: 'main', content: 'prompt inteiro' }, { role: 'assistant', source: 'main', content: '[thinking] hum' },
        use('Read', { file_path: '/home/x/y/app/src/a.ts' }), result('conteúdo do arquivo'),
        use('Edit', { file_path: 'src/a.ts', old_string: 'a', new_string: 'a\nb' }), result('ok'),
        use('Bash', { command: 'npm test', description: 'Testes' }), result(Array.from({ length: 10 }, (_, i) => `✓ t${i}`).join('\n') + '\n10 passed'),
        { role: 'assistant', source: 'main', content: '## Fim\n- **10** testes' },
    ] });
    assert.deepEqual(kinds(lines), ['read:…/y/app/src/a.ts', 'edit:src/a.ts', 'cmd:npm test', 'ok:✓ t0', 'ok:✓ t1', 'ok:✓ t2', 'ok:✓ t3', 'ok:✓ t4', 'ok:✓ t5', 'more:mais 4 passaram', 'sum:10 passed', 'head:Fim', 'item:**10** testes']);
    assert.equal(lines.find(l => l.k === 'edit').note, '+2 −1');
});

test('saída longa: fica o começo e o fim, a falha do meio não some e a conta fecha', () => {
    const out = Array.from({ length: 60 }, (_, i) => (i === 30 ? '✗ quebrou aqui' : `linha ${i}`));
    const lines = T.fromTranscript({ conversation: [use('Bash', { command: 'x' }), result(out.join('\n'), true)] }).filter(l => l.out);
    assert.ok(lines.some(l => l.k === 'err' && /quebrou aqui/.test(l.t)));
    assert.equal(lines.reduce((a, l) => a + (l.k === 'more' ? l.n : 1), 0), 60);
});

test('entrada de ferramenta cortada (JSON incompleto) ainda mostra o comando', () => {
    const [line] = T.fromTranscript({ conversation: [{ role: 'assistant', source: 'main', content: '[tool_use Bash] {"command":"npm run build","description":"Comp' }] });
    assert.equal(line.t, 'npm run build');
});

test('log do ticket: etapas do watcher e resumo do agente sem os sinais do Markdown', () => {
    const at = '2026-01-02T10:00:00Z';
    const lines = T.fromLog([`${at} [watcher] iniciando nó test`, `${at} [claude] **Pronto**`, `${at} [claude] - item`, `${at} [watcher] nó test finalizado (code=detached)`, `${at} [watcher] nó verify finalizado (code=1)`], () => 'Etapa');
    assert.deepEqual(kinds(lines), ['step:Etapa', 'say:**Pronto**', 'item:item', 'ok:Etapa terminou', 'warn:Etapa terminou com erro (código 1)']);
});

test('steps: ordem do grafo, tentativas e só o que foi gravado', () => {
    const t = (nodeId, attempt) => ({ nodeId, attempt, finishedAt: `f${attempt}` });
    assert.deepEqual(T.steps({ transcripts: [t('test', 2), t('plan', 1), t('test', 1), t('outro', 1), null] }, ['plan', 'implement', 'test']),
        [{ node: 'plan', attempts: [1], last: 1, finishedAt: 'f1' }, { node: 'test', attempts: [1, 2], last: 2, finishedAt: 'f2' }]);
    assert.deepEqual(T.steps(null, ['plan']), []);
});

test('html: escapa o texto da run antes de dar negrito e código', () => {
    const esc = v => String(v).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
    const html = T.html([{ k: 'say', t: '**<img onerror=x>** `<b>`' }, { k: 'cmd', t: 'echo "<x>"', note: '<y>' }], esc);
    assert.doesNotMatch(html, /<img|<x>|<y>|<code><b>/);
    assert.match(html, /<b>&#60;img onerror=x&#62;<\/b> <code>&#60;b&#62;<\/code>/);
});

test('saída com linhas repetidas: a conta do que ficou escondido soma as repetições', () => {
    const out = [...Array.from({ length: 6 }, (_, i) => `a${i}`), ...Array(50).fill('igual'), ...Array.from({ length: 12 }, (_, i) => `b${i}`)];
    const lines = T.fromTranscript({ conversation: [null, use('Bash', { command: 'x' }), result(out.join('\n'))] }).filter(l => l.out);
    assert.equal(lines.reduce((a, l) => a + (l.n || l.times || 1), 0), out.length);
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
