'use strict';
// node --test plugins/espectro/scripts/ticket.test.js
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const HTML = `<!DOCTYPE html><html><head><title>x</title><style>.a{color:red}</style></head><body>
<div data-parte="menu"><a href="#">Início</a><svg><text>ícone</text></svg></div>
<main data-parte="miolo"><h1>Título &amp; tal<br>fim</h1><section data-parte="pergunta"><p>Soma?</p><input placeholder="Nota"></section><p>depois</p><button aria-label="Colocar gate"><svg></svg></button><a aria-label="não" href="#">sim</a></main></body></html>`;
const TICKET = `# Tela

![Desenho](referencia/t.png)

Desenho: [t](referencia/t.html), versão v-1.

## Do desenho para o código

| Parte | O que mostra | De onde vem | Critério |
| -- | -- | -- | -- |
| \`menu\` | menu | index.html | fora: já existe |
| \`miolo\` | tudo | /api | AC-01 |
| \`pergunta\` | a pergunta | /api | AC-01, AC-02 |

## O que ainda não é gravado

| No desenho | O que falta | O que a tela mostra no lugar |
| -- | -- | -- |
| custo | ninguém grava | "sem medição" |

## Critérios de Aceite

- AC-01: mostra
- AC-02: responde
`;

function pasta(t, { html = HTML, ticket = TICKET, origem = '{"versao":"v-1"}' } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'referencia'));
    fs.writeFileSync(path.join(dir, 'referencia/t.html'), html);
    fs.writeFileSync(path.join(dir, 'referencia/t.png'), '');
    if (origem) fs.writeFileSync(path.join(dir, 'referencia/origem.json'), origem);
    fs.writeFileSync(path.join(dir, 'TICKET.md'), ticket);
    const roda = (...args) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'ticket.js'), ...args], { cwd: dir, encoding: 'utf8' }); return { code: r.status, texto: r.stdout + r.stderr }; };
    return { dir, roda };
}

test('desenho: cada texto fica na parte mais de dentro, sem estilo nem ícone', t => {
    const { code, texto } = pasta(t).roda('desenho', 'referencia/t.html');
    assert.strictEqual(code, 0, texto);
    assert.match(texto, /Versão do canvas: v-1\nPartes: menu, miolo, pergunta\n/);
    assert.match(texto, /## menu\nInício\n/);
    assert.match(texto, /## miolo\nTítulo & tal \| fim \| depois \| \[botão: Colocar gate\] \| sim\n/);
    assert.match(texto, /## pergunta\nSoma\? \| \[campo: Nota\]\n/);
    assert.doesNotMatch(texto, /color|ícone|DOCTYPE/);
});

test('ticket completo passa, e a conferência lê os mesmos critérios', t => {
    const p = pasta(t);
    const { code, texto } = p.roda('conferir', 'TICKET.md');
    assert.strictEqual(code, 0, texto);
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ticket-repo-'));
    t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...a], { cwd: repo });
    git('init', '-q', '-b', 'main'); git('commit', '-q', '--allow-empty', '-m', 'base');
    fs.writeFileSync(path.join(repo, 'a.js'), '1;\n');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'conferencia.js'), 'abrir', path.join(p.dir, 'TICKET.md')], { cwd: repo, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.match(r.stdout, /Critérios: AC-01, AC-02\n/);
});

test('"Nada" vale como lista vazia, e desenho sem partes marcadas também passa', t => {
    const ticket = TICKET.replace(/\| No desenho[\s\S]*?"sem medição" \|/, 'Nada: conferi a rota e quem grava.');
    assert.strictEqual(pasta(t, { ticket }).roda('conferir', 'TICKET.md').code, 0);
    assert.strictEqual(pasta(t, { html: '<p>oi</p>' }).roda('conferir', 'TICKET.md').code, 0);
});

for (const [nome, de, para, esperado] of [
    ['parte do desenho esquecida', /\| `menu`.*\n/, '', /sem linha própria na tabela: menu\./],
    ['parte sem critério nem motivo', 'fora: já existe', 'depois', /parte `menu`/],
    ['"fora" sem motivo', 'fora: já existe', 'fora:', /parte `menu`/],
    ['critério citado que não existe', 'AC-01, AC-02 |', 'AC-01, AC-09 |', /cita AC-09/],
    ['sem critério', /^- AC-0/gm, 'AC-0', /nenhum critério/],
    ['sem imagem', /!\[.*\n/, '', /falta a imagem/],
    ['arquivo que não existe', 't.png', 'outra.png', /outra\.png não existe/],
    ['versão antiga do canvas', 'v-1', 'v-0', /versão do canvas do desenho \(v-1\)/],
    ['versão que só começa igual', 'v-1', 'v-10', /versão do canvas do desenho \(v-1\)/],
    ['desenho sem link', '[t](referencia/t.html)', '`referencia/t.html`', /falta o link do desenho/],
    ['link com título não escapa da conferência', /referencia\/t\.html\)([\s\S]*)\| `menu`.*\n/, 'referencia/t.html "o desenho")$1', /na tabela: menu/],
    ['coluna de onde vem vazia', '| index.html |', '| |', /parte `menu`: tem coluna vazia/],
    ['critério sem texto', 'AC-02: responde', 'AC-02:', /AC-02 está sem texto/],
    ['modelo por preencher', 'AC-02: responde', 'AC-02: <…>', /sobrou texto do modelo/],
    ['critério repetido', 'AC-02: responde', 'AC-01: responde', /AC-01 aparece como critério mais de uma vez/],
    ['critério fora da seção', '- AC-02: responde', '\n## Restrições\n\n- AC-02: depois', /AC-02 está escrito como critério fora/],
    ['"Nada" sem dizer o que verificou', /\| No desenho[\s\S]*?"sem medição" \|/, 'Nada', /falta a lista/],
    ['sem a lista do que falta', /## O que ainda[\s\S]*?(?=## Crit)/, '', /falta a lista/],
    ['lacuna sem o que a tela mostra', '"sem medição"', ' ', /"custo".*coluna vazia/],
]) {
    test(`a corrigir: ${nome}`, t => {
        const { code, texto } = pasta(t, { ticket: TICKET.replace(de, para) }).roda('conferir', 'TICKET.md');
        assert.strictEqual(code, 1, texto);
        assert.match(texto, esperado);
    });
}

test('link do código, título, espaço e % no link não atrapalham', t => {
    const ticket = `${TICKET.replace('(referencia/t.png)', '(<referencia/t.png> "Tela")')}\n[api](dashboard/server.js) [tela](dashboard/public/index.html) [regra](docs/100%.md)\n`;
    const { code, texto } = pasta(t, { ticket }).roda('conferir', 'TICKET.md');
    assert.strictEqual(code, 0, texto);
});

test('sem origem.json, a versão aprovada não é conhecida e o ticket não passa', t => {
    assert.match(pasta(t, { origem: null }).roda('conferir', 'TICKET.md').texto, /falta o origem\.json/);
});

test('uso errado, arquivo que falta e origem.json sem versão dão saída 2', t => {
    const p = pasta(t, { origem: '{}' });
    for (const args of [[], ['conferir'], ['conferir', 'nada.md'], ['conferir', 'referencia'], ['desenho', 'nada.html'], ['desenho', 'referencia/t.png'], ['desenho', 'referencia/t.html']]) assert.strictEqual(p.roda(...args).code, 2, args.join(' '));
});
