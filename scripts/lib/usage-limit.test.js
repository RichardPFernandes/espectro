// node --test scripts/lib/usage-limit.test.js
// F1.3 (AC-05): leitura da mensagem de limite da conta e a espera gravada por conta.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const limit = require('./usage-limit');

const NOW = Date.parse('2026-12-24T17:10:00Z'); // 14:10 em São Paulo
const SP = '(America/Sao_Paulo)';
const detect = (output, now = NOW, code = 1) => limit.detectLimit({ code, output, now });
const untilOf = (line, now) => detect(line, now)?.until;

test('lê o horário de reset das mensagens da CLI, no fuso que ela informa', () => {
    for (const [line, reset] of [
        [`You've hit your session limit · resets 3pm ${SP}`, '2026-12-24T18:00:00Z'],
        [`You've hit your session limit · resets 3:30pm ${SP}`, '2026-12-24T18:30:00Z'],
        [`You’ve hit your limit · resets 12:50am ${SP}`, '2026-12-25T03:50:00Z'],
        ['You\'ve hit your limit · resets 11pm (America/Anchorage)', '2026-12-25T08:00:00Z'],
        [`5-hour limit reached ∙ resets 15:00 ${SP}`, '2026-12-24T18:00:00Z'],
        [`You've hit your weekly limit · resets Dec 26 at 9am ${SP}`, '2026-12-26T12:00:00Z'],
        [`Weekly limit reached ∙ resets Dec 26, 9am ${SP}`, '2026-12-26T12:00:00Z'],
        [`You've hit your weekly limit · resets Dec 26 ${SP}`, '2026-12-26T03:00:00Z'],
        [`Claude AI usage limit reached|${Date.parse('2026-12-24T18:00:00Z') / 1000}`, '2026-12-24T18:00:00Z'],
        ['You\'ve hit your session limit · resets in 2h 5m', '2026-12-24T19:15:00Z'],
    ]) {
        const hit = detect(line);
        assert.equal(hit?.source, 'mensagem', line);
        assert.equal(Date.parse(hit.until), Date.parse(reset) + limit.MARGIN_MS, line);
    }
    assert.equal(Date.parse(untilOf(`You've hit your weekly limit · resets Jan 2 at 9am ${SP}`, Date.parse('2026-12-28T12:00:00Z'))), Date.parse('2027-01-02T12:01:00Z'), 'virada do ano');
});

test('reset que acabou de passar libera em um minuto, não no dia seguinte', () => {
    const now = Date.parse('2026-12-24T18:01:00Z');
    assert.equal(Date.parse(untilOf(`You've hit your session limit · resets 3pm ${SP}`, now)), now + limit.MARGIN_MS);
    const midnight = Date.parse('2026-12-25T03:01:00Z'); // 00:01 em São Paulo
    for (const kind of ['session', 'weekly']) {
        assert.equal(Date.parse(untilOf(`You've hit your ${kind} limit · resets 11:59pm ${SP}`, midnight)), midnight + limit.MARGIN_MS, `${kind}, virada do dia`);
    }
});

test('limite de sessão nunca espera mais que a janela de 5 horas', () => {
    const hit = detect(`You've hit your session limit · resets 1pm ${SP}`); // lido às 14:10: venceu há mais de uma hora
    assert.equal(hit.source, 'intervalo');
    assert.equal(Date.parse(hit.until), NOW + limit.FALLBACK_MS);
    assert.equal(detect(`You've hit your session limit · resets 7pm ${SP}`).source, 'mensagem');
});

test('sem horário que se entenda, espera o intervalo fixo', () => {
    for (const line of ['You\'ve hit your session limit', 'You\'ve hit your weekly limit · resets Mon 3am', 'You\'ve hit your limit · resets 3pm (Marte/Olympus)',
        'You\'ve hit your limit · resets 99pm', 'Claude AI usage limit reached|1760000000', 'You\'ve hit your weekly limit · resets Mar 3 at 9am (UTC)']) {
        const hit = detect(line);
        assert.equal(hit?.source, 'intervalo', line);
        assert.equal(Date.parse(hit.until), NOW + limit.FALLBACK_MS);
    }
});

test('só vale a mensagem da CLI no fim da saída com erro', () => {
    const line = `You've hit your session limit · resets 3pm ${SP}`;
    assert.equal(detect(line, NOW, 0), null, 'saída 0');
    for (const other of ['O teste cobre "You\'ve hit your session limit"', 'usage limit reached in the docs', 'Error: 429 too many requests',
        'You\'ve hit your monthly spend limit · /usage-credits to raise it', 'context window exceeded', '',
        `You've hit your Opus limit · resets Dec 30, 9am ${SP}`, `Sonnet weekly limit reached ∙ resets Dec 30, 9am ${SP}`]) assert.equal(detect(other), null, other);
    assert.equal(detect([line, ...Array(8).fill('seguiu trabalhando')].join('\n')), null, 'mensagem antiga');
});

test('lê a mensagem no log carimbado e dentro do JSON da CLI', () => {
    const line = `You've hit your session limit · resets 3pm ${SP}`;
    const stamp = '2026-12-24T17:10:00.000Z';
    assert.ok(detect(`${stamp} [claude] trabalho\n${stamp} [claude] ${line}\n${stamp} [watcher] outra linha\n`));
    const json = o => JSON.stringify({ type: 'result', result: line, ...o });
    assert.ok(detect(`${stamp} [claude] ${json({ is_error: true })}`));
    assert.equal(detect(json({ is_error: false })), null);
});

test('espera por conta: vence sozinha, e palpite não troca o horário informado', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'limite-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = limit.holdFile(dir, null, '/h');
    assert.equal(file, limit.holdFile(dir, '/h/.claude'), 'conta padrão tem um arquivo só');
    assert.notEqual(file, limit.holdFile(dir, '/h/.claude-outra'));

    assert.equal(limit.activeHold(file, NOW), null);
    const guess = { kind: 'de uso', until: new Date(NOW + limit.FALLBACK_MS).toISOString(), source: 'intervalo' };
    const told = { kind: 'semanal', until: new Date(NOW + 60_000).toISOString(), source: 'mensagem' };
    limit.recordHold(file, guess, NOW);
    limit.recordHold(file, told, NOW);
    limit.recordHold(file, guess, NOW);
    assert.equal(limit.activeHold(file, NOW).until, told.until);
    assert.equal(limit.activeHold(file, NOW + 60_000), null, 'venceu');
    fs.writeFileSync(file, '{');
    assert.equal(limit.activeHold(file, NOW), null, 'ilegível não segura');
    fs.writeFileSync(file, JSON.stringify({ until: '2099-01-01T00:00:00Z' }));
    assert.equal(limit.activeHold(file, NOW), null, 'prazo absurdo não segura');
});

test('flag: só on liga; valor inválido segue desligado', () => {
    const on = v => limit.limitWaitEnabled({ WATCHER_LIMIT_WAIT: v });
    assert.deepEqual([undefined, '', 'off', 'sim', 'on', 'ON'].map(on), [false, false, false, false, true, true]);
});
