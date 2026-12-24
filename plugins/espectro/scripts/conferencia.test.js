'use strict';
// node --test plugins/espectro/scripts/conferencia.test.js
// O script da skill `conferir`, pela linha de comando, num repositório temporário.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, 'conferencia.js');
const SPEC = '# Tarefa\n\n## Critérios de Aceite\n\n- AC-01: soma\n- **AC-02**: aparência\n';
const MANUAL = { resultado: 'NAO_AUTOMATIZADO', motivo: 'só olhando' };

function repo(t, { entrega = true, spec = SPEC } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conferencia-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
    const grava = (nome, texto) => { fs.mkdirSync(path.dirname(path.join(dir, nome)), { recursive: true }); fs.writeFileSync(path.join(dir, nome), texto); };
    git('init', '-q', '-b', 'main');
    grava('a.js', 'module.exports = 1;\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    if (spec) grava('SPEC.md', spec);
    if (entrega) grava('a.js', 'module.exports = 2;\n');
    const roda = (...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' }); return { code: r.status, texto: r.stdout + r.stderr }; };
    return {
        dir, git, grava, roda,
        relatorio: casos => grava('.espectro/relatorios/r.xml', `<testsuites>${casos}</testsuites>`),
        matriz: m => grava('.espectro/matriz.json', JSON.stringify(m)),
        resultado: () => JSON.parse(fs.readFileSync(path.join(dir, '.espectro/resultado.json'), 'utf8')),
    };
}
const passou = (nome, classe = 'test') => `<testcase name="${nome}" classname="${classe}"/>`;
const falhou = nome => `<testcase name="${nome}" classname="test"><failure>x</failure></testcase>`;
const pulou = nome => `<testcase name="${nome}" classname="test"><skipped/></testcase>`;

test('abrir lista critérios e arquivos, e a pasta da conferência fica fora do git', t => {
    const r = repo(t);
    r.grava('novo.js', '1;\n');
    const { code, texto } = r.roda('abrir');
    assert.strictEqual(code, 0, texto);
    assert.match(texto, /AC-01, AC-02/);
    assert.match(texto, /a\.js\n {2}novo\.js \(novo\)/);
    assert.doesNotMatch(r.git('status', '--short'), /espectro/);
});

test('abrir recusa sem spec, sem critério numerado e sem entrega', t => {
    assert.strictEqual(repo(t, { spec: null }).roda('abrir').code, 2);
    assert.strictEqual(repo(t, { spec: '# só texto\n' }).roda('abrir').code, 2);
    assert.strictEqual(repo(t, { entrega: false }).roda('abrir').code, 2);
});

test('PASS com teste lido no relatório, inclusive com ">" e aspas no nome', t => {
    const r = repo(t);
    r.roda('abrir');
    r.relatorio(passou('soma &gt; 1 e a > b &amp;quot;x&amp;quot;'));
    r.matriz({ 'AC-01': { resultado: 'PASS', testes: ['soma > 1 e a > b "x"'] }, 'AC-02': MANUAL });
    const { code, texto } = r.roda('fechar');
    assert.strictEqual(code, 0, texto);
    assert.deepStrictEqual([r.resultado().veredito, r.resultado().manuais], ['PASS', ['AC-02: só olhando']]);
    assert.strictEqual(r.roda('fechar').code, 2, 'conferência fechada não reabre');
});

test('PASS com Classe#metodo, como no surefire', t => {
    const r = repo(t);
    r.roda('abrir');
    r.relatorio(passou('soma(int)', 'com.exemplo.SomaTest'));
    r.matriz({ 'AC-01': { resultado: 'PASS', testes: ['SomaTest#soma'] }, 'AC-02': MANUAL });
    assert.strictEqual(r.roda('fechar').code, 0);
});

for (const [nome, casos, matriz] of [
    ['teste que não está no relatório', passou('outro'), { 'AC-01': { resultado: 'PASS', testes: ['soma'] }, 'AC-02': MANUAL }],
    ['teste pulado', pulou('soma'), { 'AC-01': { resultado: 'PASS', testes: ['soma'] }, 'AC-02': MANUAL }],
    ['PASS sem teste', passou('soma'), { 'AC-01': { resultado: 'PASS' }, 'AC-02': MANUAL }],
    ['critério esquecido', passou('soma'), { 'AC-01': { resultado: 'PASS', testes: ['soma'] } }],
    ['manual sem motivo', passou('soma'), { 'AC-01': { resultado: 'PASS', testes: ['soma'] }, 'AC-02': { resultado: 'NAO_AUTOMATIZADO' } }],
    ['critério que não existe', passou('soma'), { 'AC-01': { resultado: 'PASS', testes: ['soma'] }, 'AC-02': MANUAL, 'AC-09': MANUAL }],
]) {
    test(`FORMA, sem veredito: ${nome}`, t => {
        const r = repo(t);
        r.roda('abrir');
        r.relatorio(casos);
        r.matriz(matriz);
        assert.strictEqual(r.roda('fechar').code, 3);
        assert.ok(!fs.existsSync(path.join(r.dir, '.espectro/resultado.json')));
    });
}

const OK = { 'AC-01': { resultado: 'PASS', testes: ['soma'] }, 'AC-02': MANUAL };
for (const [nome, esperado, preparar, args = []] of [
    ['teste que falha, mesmo fora dos critérios', /Teste falhou na conferência: vizinho/, r => { r.relatorio(passou('soma') + falhou('vizinho')); r.matriz(OK); }],
    ['--falha', /Reprovado: restrição quebrada/, r => { r.relatorio(passou('soma')); r.matriz(OK); }, ['--falha=restrição quebrada']],
    ['AC em FAIL sem relatório nenhum', /AC-01: não roda/, r => r.matriz({ 'AC-01': { resultado: 'FAIL', motivo: 'não roda' }, 'AC-02': MANUAL })],
    ['só critério manual', /Nenhum critério tem prova/, r => { r.relatorio(passou('soma')); r.matriz({ 'AC-01': MANUAL, 'AC-02': MANUAL }); }],
    ['código mudado durante a conferência', /A entrega mudou/, r => { r.relatorio(passou('soma')); r.matriz(OK); r.grava('a.js', 'module.exports = 3;\n'); }],
    ['spec mudada durante a conferência', /A spec mudou/, r => { r.relatorio(passou('soma')); r.matriz(OK); r.grava('SPEC.md', `${SPEC}\n`); }],
]) {
    test(`FAIL: ${nome}`, t => {
        const r = repo(t);
        r.roda('abrir');
        preparar(r);
        const { code, texto } = r.roda('fechar', ...args);
        assert.strictEqual(code, 1, texto);
        assert.match(r.resultado().falhas.join('\n'), esperado);
        assert.match(fs.readFileSync(path.join(r.dir, '.espectro/relatorio.md'), 'utf8'), /^# Conferência: FAIL/);
    });
}

test('sobra de teste fora do git não reprova; argumento desconhecido não grava nada', t => {
    const r = repo(t);
    r.roda('abrir');
    r.relatorio(passou('soma'));
    r.matriz(OK);
    r.grava('sobra.log', 'x');
    assert.strictEqual(r.roda('fechar', '--falha', 'x').code, 2);
    assert.strictEqual(r.roda('fechar').code, 0);
});

test('abrir de novo apaga o relatório da conferência anterior', t => {
    const r = repo(t);
    r.roda('abrir');
    r.relatorio(passou('soma'));
    r.matriz(OK);
    r.roda('fechar');
    r.roda('abrir');
    assert.deepStrictEqual(fs.readdirSync(path.join(r.dir, '.espectro')).sort(), ['.gitignore', 'conferencia.json', 'relatorios']);
});
