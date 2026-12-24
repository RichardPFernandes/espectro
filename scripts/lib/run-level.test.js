// node --test scripts/lib/run-level.test.js
// F2.10, AC-02: o nível sai de função pura; cada condição de Completo tem um teste, e
// entrada ausente ou ilegível dá Completo.
const test = require('node:test');
const assert = require('node:assert');
const L = require('./run-level');

const R = L.REASONS;
const TICKET = { isRecusaQA: false, ticketText: 'Ordenar a lista de pedidos por data' };
const DIFF = { changedFiles: ['backend/svc-a/src/a.js', 'backend/svc-a/test/a.test.js', 'README.md'], regras: [] };
const level = ({ ticket = {}, diff = {}, previous } = {}) => L.decideRunLevel({
    ticket: L.ticketReasons({ ...TICKET, ...ticket }), diff: L.diffReasons({ ...DIFF, ...diff }), previous,
});

test('ticket comum e diff só de código, teste e doc: leve, sem motivo', () => {
    assert.deepStrictEqual(level(), { level: 'leve', reasons: [] });
});

for (const [nome, over, reason] of [
    ['a pessoa pede', { ticket: { requested: 'completo' } }, R.PEDIDO],
    ['recusa de QA', { ticket: { isRecusaQA: true } }, R.RECUSA_QA],
    ['termo sensível no ticket e no nome do arquivo', { diff: { changedFiles: ['src/UserPermission.js'], citesTerm: true } }, R.TERMO],
    ['diff sensitive', { diff: { changedFiles: ['backend/svc-a/src/auth/guard.js'] } }, R.SENSIVEL],
    ['diff schema', { diff: { changedFiles: ['backend/svc-a/src/main/resources/db/migration/V2__x.sql'] } }, R.SCHEMA],
    ['diff behavior', { diff: { changedFiles: ['CLAUDE.md'] } }, R.COMPORTAMENTO],
    ['diff config', { diff: { changedFiles: ['backend/svc-a/package.json'] } }, R.CONFIG],
    ['arquivo citado em regra inviolável', { diff: { changedFiles: ['src/calculo-frete.js'], regras: ['Nunca alterar calculo-frete.js sem aprovação'] } }, R.REGRA],
    ['ticket ausente', { ticket: { ticketText: null } }, R.SEM_TICKET],
    ['ticket em branco', { ticket: { ticketText: ' \n' } }, R.SEM_TICKET],
    ['status do ticket desconhecido', { ticket: { isRecusaQA: undefined } }, R.SEM_TICKET],
    ['diff ilegível', { diff: { changedFiles: null } }, R.SEM_DIFF],
    ['diff vazio', { diff: { changedFiles: [] } }, R.SEM_DIFF],
    ['diff só com artefato do fluxo', { diff: { changedFiles: ['memory/runs/1-x/state.json'] } }, R.SEM_DIFF],
    ['regras ilegíveis', { diff: { regras: null } }, R.SEM_REGRAS],
]) {
    test(`completo: ${nome}`, () => assert.deepStrictEqual(level(over), { level: 'completo', reasons: [reason] }));
}

test('um arquivo de risco no meio de código comum basta, e os motivos se somam', () => {
    const r = level({ ticket: { isRecusaQA: true }, diff: { changedFiles: ['src/a.js', 'pom.xml', 'src/security/x.js'] } });
    assert.deepStrictEqual(r, { level: 'completo', reasons: [R.RECUSA_QA, R.SENSIVEL, R.CONFIG] });
});

test('termo sensível só no ticket, ou só no arquivo, não muda o nível', () => {
    for (const t of ['Trocar a SENHA do usuário', 'Rever a autorização do pedido', 'Autenticação do parceiro']) {
        assert.strictEqual(L.citesSensitiveTerm(t), true, t);
        assert.deepStrictEqual(level({ ticket: { ticketText: t }, diff: { citesTerm: true } }), { level: 'leve', reasons: [] }, t);
    }
    assert.strictEqual(L.citesSensitiveTerm(TICKET.ticketText), false);
    assert.deepStrictEqual(level({ diff: { changedFiles: ['src/authors.js'] } }), { level: 'leve', reasons: [] });
});

test('com termo no ticket, nome de arquivo sensível em inglês ou português é risco', () => {
    const reasons = f => level({ diff: { changedFiles: [f], citesTerm: true } }).reasons;
    for (const f of ['src/user/PasswordService.js', 'src/passwd.js', 'src/SecretStore.js', 'src/user/CryptoUtil.js', 'src/CredentialStore.js',
        'src/credenciais.js', 'src/RoleGuard.js', 'src/userRoles.js', 'src/user_role.js', 'src/ROLE_MAP.js', 'src/trocaSenha.js']) assert.deepStrictEqual(reasons(f), [R.TERMO], f);
    for (const f of ['src/controle.js', 'src/OrderController.js', 'src/scroller.js', 'src/lista.js']) assert.deepStrictEqual(reasons(f), [], f);
});

test('sem entrada nenhuma: completo', () => {
    assert.strictEqual(L.decideRunLevel().level, 'completo');
    assert.deepStrictEqual(L.ticketReasons(), [R.SEM_TICKET]);
    assert.deepStrictEqual(L.diffReasons(), [R.SEM_DIFF, R.SEM_REGRAS]);
});

test('leve nunca rebaixa uma Run completa, e os motivos antigos ficam', () => {
    assert.deepStrictEqual(level({ previous: { level: 'completo', reasons: [R.CONFIG] } }), { level: 'completo', reasons: [R.CONFIG] });
    assert.deepStrictEqual(level({ previous: { level: 'completo' } }), { level: 'completo', reasons: [R.ANTERIOR] });
    assert.deepStrictEqual(level({ previous: { level: 'leve', reasons: [] } }), { level: 'leve', reasons: [] });
});

test('WATCHER_RUN_LEVEL: ausente ou off desliga, observe e on valem, outro valor é erro', () => {
    assert.strictEqual(L.runLevelMode({}), 'off');
    assert.strictEqual(L.runLevelMode({ WATCHER_RUN_LEVEL: 'off' }), 'off');
    assert.strictEqual(L.runLevelMode({ WATCHER_RUN_LEVEL: 'Observe' }), 'observe');
    assert.strictEqual(L.runLevelMode({ WATCHER_RUN_LEVEL: 'on' }), 'on');
    assert.throws(() => L.runLevelMode({ WATCHER_RUN_LEVEL: '1' }), /WATCHER_RUN_LEVEL/);
});

test('pedido da pessoa: só a linha "Nível da Run: completo" conta', () => {
    for (const t of ['Nível da Run: completo', '- **Nível da Run:** Completa', 'texto\n> nivel da run : completo']) assert.strictEqual(L.requestedLevel(t), L.COMPLETO, t);
    for (const t of [null, '', 'Nível da Run: leve', 'o relatório completo, nível da run', 'Ver nível da Run: completo no guia']) assert.strictEqual(L.requestedLevel(t), null, String(t));
});

test('.java só deixa de contar como schema com a confirmação do conteúdo; o caminho sensível continua', () => {
    const reasons = (file, isPlainJava) => L.diffReasons({ changedFiles: [file], regras: [], isPlainJava });
    assert.deepStrictEqual(reasons('src/main/java/app/PedidoService.java'), [L.REASONS.SCHEMA]);
    assert.deepStrictEqual(reasons('src/main/java/app/PedidoService.java', () => undefined), [L.REASONS.SCHEMA]);
    assert.deepStrictEqual(reasons('src/main/java/app/PedidoService.java', () => true), []);
    assert.deepStrictEqual(reasons('db/migrations/V1__x.sql', () => true), [L.REASONS.SCHEMA]);
});
