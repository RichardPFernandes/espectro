'use strict';
// node --test plugins/espectro/scripts/modelo.test.js
// O modelo de dados da skill `modelar`, pela linha de comando, num repositório temporário.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const { mexeNoBanco } = require('./modelo');

const SCRIPT = path.join(__dirname, 'modelo.js');
const SPEC = '# Tarefa\n\n## Critérios de Aceite\n\n- AC-01: soma\n\n## Restrições\n\n- Sem dependência nova\n';
const DIAGRAMA = `erDiagram
    sala ||--o{ reserva : "recebe"
    sala {
        bigint id PK
    }
    reserva {
        bigint id PK
        bigint sala_id FK "sala.id, não nulo"
        timestamptz inicio "não nulo"
    }`;
const modelo = ({ diagrama = DIAGRAMA, muda = '- nova: `reserva` guarda a reserva\n- existe: `sala`', indices = '- `reserva (sala_id, inicio)`: agenda da sala (AC-01)', decisoes = '- Uma linha por reserva. Alternativa: JSON na sala, melhor quando ninguém consulta.', resto = '' } = {}) => `# Modelo de dados: reserva\n\n## Diagrama\n\n\`\`\`mermaid\n${diagrama}\n\`\`\`\n\n## O que muda\n\n${muda}\n\n## Índices e restrições\n\n${indices}\n\n## Decisões\n\n${decisoes}\n${resto}`;

function repo(t, arquivos = {}) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'modelo-')));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
    const grava = (nome, texto) => { fs.mkdirSync(path.dirname(path.join(dir, nome)), { recursive: true }); fs.writeFileSync(path.join(dir, nome), texto); };
    git('init', '-q', '-b', 'main');
    grava('a.js', 'module.exports = 1;\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    for (const [nome, texto] of Object.entries({ 'SPEC.md': SPEC, ...arquivos })) grava(nome, texto);
    const roda = (script, args, input) => { const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', input }); return { code: r.status, texto: r.stdout + r.stderr }; };
    return {
        dir, git, grava, le: nome => fs.readFileSync(path.join(dir, nome), 'utf8'),
        roda: (...args) => roda(SCRIPT, args),
        confere: (...args) => roda(path.join(__dirname, 'conferencia.js'), args),
        /** A resposta do gancho: '' deixa passar; senão, o motivo da recusa. */
        guarda: (nome, entrada) => {
            const { code, texto } = roda(SCRIPT, ['guarda'], JSON.stringify({ cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, nome), ...entrada } }));
            assert.strictEqual(code, 0, texto);
            if (!texto) return '';
            const o = JSON.parse(texto).hookSpecificOutput;
            assert.deepStrictEqual([o.hookEventName, o.permissionDecision], ['PreToolUse', 'deny']);
            return o.permissionDecisionReason;
        },
    };
}
const MIGRATION = 'db/migration/V2__reserva.sql';
const CREATE = { content: 'CREATE TABLE reserva (id bigint);\n' };

test('desenhar mostra cada tabela, para onde a FK aponta, as relações e os índices', t => {
    const { code, texto } = repo(t, { 'SPEC.modelo.md': modelo() }).roda('desenhar');
    assert.strictEqual(code, 0, texto);
    assert.match(texto, /┌─ reserva \(nova\) ─+┐/);
    assert.match(texto, /│ FK {2}sala_id {2}bigint {7}→ sala\.id, não nulo │/);
    assert.match(texto, /sala 1 ──── 0\.\.N reserva {2}\(recebe\)/);
    assert.match(texto, /- `reserva \(sala_id, inicio\)`: agenda da sala/);
    const caixas = texto.split('\n').filter(l => /^[┌│└]/.test(l));
    assert.strictEqual(new Set(caixas.slice(-5).map(l => l.length)).size, 1, 'a borda fecha');
});

const troca = (de, para) => modelo({ diagrama: DIAGRAMA.replace(de, para) });
for (const [nome, texto, esperado] of [
    ['sem diagrama', '# nada\n', /erDiagram \(achei 0\)/],
    ['tabela sem PK', troca('bigint id PK\n        bigint sala_id', 'bigint id\n        bigint sala_id'), /reserva não tem chave primária/],
    ['FK sem destino na nota', troca('"sala.id, não nulo"', '"não nulo"'), /reserva\.sala_id é FK e a nota/],
    ['FK para coluna que não existe', troca('"sala.id, não nulo"', '"sala.codigo"'), /sala\.codigo, que não está no diagrama/],
    ['FK sem relação desenhada', troca('sala ||--o{ reserva : "recebe"\n', '\n'), /a relação não está desenhada/],
    ['relação sem FK', troca('FK "sala.id, não nulo"', '"não nulo"'), /não tem a coluna FK em reserva/],
    ['FK do lado errado da relação', troca('||--o{', '}o--||'), /não tem a coluna FK em sala/],
    ['N:N sem tabela de ligação', troca('||--o{', '}o--o{'), /é N:N/],
    ['relação com tabela sem colunas', troca('sala {\n        bigint id PK\n    }\n', ''), /cita sala, sem as colunas/],
    ['tipo que Mermaid mais antigo não desenha', troca('timestamptz inicio', 'numeric(12,2) inicio'), /não entendi a coluna "numeric\(12,2\)/],
    ['linha desconhecida', troca('erDiagram\n', 'erDiagram\n    title Reservas\n'), /não entendi a linha "title Reservas"/],
    ['tabela fora de "O que muda"', modelo({ muda: '- nova: `reserva`' }), /sala não está em "O que muda"/],
    ['"O que muda" com tabela que não está no diagrama', modelo({ muda: '- nova: `reserva`\n- existe: `sala`\n- nova: `pessoa`' }), /pessoa, que não está no diagrama/],
    ['nada muda', modelo({ muda: '- existe: `reserva`\n- existe: `sala`' }), /não precisa de modelo/],
    ['sem índices', modelo({ indices: 'nenhum' }), /falta a seção "Índices e restrições"/],
    ['texto solto nos índices, que sumiria do desenho', modelo({ indices: '- `reserva (inicio)`: agenda\n\nE um EXCLUDE por sala.' }), /texto fora da lista: "E um EXCLUDE/],
    ['muda sem dizer o quê', modelo({ muda: '- nova: `reserva`\n- muda: `sala`' }), /não diz o que muda em sala/],
    ['duas FK e uma relação só', troca('timestamptz inicio', 'bigint sala_antiga_id FK "sala.id"\n        timestamptz inicio'), /2 FK e 1 relação/],
    ['FK para coluna que não é única', troca('bigint id PK\n    }', 'bigint id PK\n        text nome\n    }').replace('"sala.id, não nulo"', '"sala.nome"'), /não é PK nem UK/],
    ['1:1 sem coluna única', troca('||--o{', '||--o|'), /é 1:1: a coluna FK/],
    ['segundo diagrama, com init', modelo({ resto: '\n```mermaid\n%%{init: {}}%%\nerDiagram\n    a {\n        int id PK\n    }\n```\n' }), /achei 2/],
    ['sem decisões', modelo({ decisoes: '' }), /falta a seção "Decisões"/],
]) {
    test(`FORMA: ${nome}`, t => {
        const r = repo(t, { 'SPEC.modelo.md': texto });
        for (const cmd of ['desenhar', 'aprovar']) {
            const saida = r.roda(cmd);
            assert.strictEqual(saida.code, 3, saida.texto);
            assert.match(saida.texto, esperado);
        }
        assert.strictEqual(r.le('SPEC.md'), SPEC, 'modelo com erro não é aprovado');
    });
}

test('item que continua na outra linha aparece inteiro', t => {
    const { texto } = repo(t, { 'SPEC.modelo.md': modelo({ indices: '- `reserva (inicio)`: agenda;\n  `UNIQUE (sala_id, inicio)`' }) }).roda('desenhar');
    assert.match(texto, /agenda; `UNIQUE \(sala_id, inicio\)`/);
});

test('item comprido quebra em 100 colunas', t => {
    const { texto } = repo(t, { 'SPEC.modelo.md': modelo({ indices: `- ${'palavra '.repeat(40)}fim` }) }).roda('desenhar');
    assert.match(texto, /palavra\n {4}palavra/);
    assert.ok(texto.split('\n').every(l => l.length <= 100));
});

test('auto-relação, 1:1 e duas FK para a mesma tabela são aceitas', t => {
    const diagrama = `erDiagram
    pessoa |o--o{ pessoa : "chefia"
    pessoa ||--o| cracha : "usa"
    pessoa ||--o{ cracha_uso : "abre"
    pessoa ||--o{ cracha_uso : "autoriza"
    pessoa {
        bigint id PK
        bigint chefe_id FK "pessoa.id"
    }
    cracha {
        bigint pessoa_id PK, FK "pessoa.id"
    }
    cracha_uso {
        bigint id PK
        bigint pessoa_id FK "pessoa.id"
        bigint autor_id FK "pessoa.id"
    }`;
    const { code, texto } = repo(t, { 'SPEC.modelo.md': modelo({ diagrama, muda: '- muda: `pessoa` ganha chefe\n- nova: `cracha`\n- nova: `cracha_uso`' }) }).roda('desenhar');
    assert.strictEqual(code, 0, texto);
    assert.match(texto, /PK, ?FK {2}pessoa_id/);
});

test('aprovar vira restrição na spec, uma só, e cai quando o modelo muda', t => {
    const r = repo(t, { 'SPEC.modelo.md': modelo() });
    assert.strictEqual(r.roda('aprovar').code, 0);
    assert.match(r.le('SPEC.md'), /## Restrições\n\n- Modelo de dados: siga `SPEC\.modelo\.md`, aprovado em \d{4}-\d\d-\d\d \(sha [0-9a-f]{12}\)\..*\n- Sem dependência nova\n/);
    assert.strictEqual(r.guarda(MIGRATION, CREATE), '');
    r.grava('SPEC.modelo.md', modelo({ indices: '- `reserva (inicio)`: outra' }));
    assert.match(r.guarda(MIGRATION, CREATE), /mudou depois da aprovação/);
    assert.strictEqual(r.roda('aprovar').code, 0);
    assert.strictEqual(r.le('SPEC.md').match(/Modelo de dados:/g).length, 1);
    assert.strictEqual(r.guarda(MIGRATION, CREATE), '');
});

test('pergunta aberta segura a aprovação, e spec sem Restrições ganha a seção', t => {
    const r = repo(t, { 'SPEC.md': '# T\n\n- AC-01: x\n', 'SPEC.modelo.md': modelo({ resto: '\n## Perguntas\n\n- Reserva cancelada some?\n' }) });
    assert.match(r.roda('aprovar').texto, /Reserva cancelada some\?/);
    assert.strictEqual(r.le('SPEC.md'), '# T\n\n- AC-01: x\n');
    for (const resto of ['\n## Perguntas\n\n1. Some?\n', '\n## Perguntas em aberto\n\nSome?\n']) {
        r.grava('SPEC.modelo.md', modelo({ resto }));
        assert.strictEqual(r.roda('aprovar').code, 3, resto);
    }
    r.grava('SPEC.modelo.md', modelo());
    assert.strictEqual(r.roda('aprovar').code, 0);
    assert.match(r.le('SPEC.md'), /- AC-01: x\n\n## Restrições\n\n- Modelo de dados: siga/);
});

test('a spec guarda o fim de linha dela, e a aprovação não cai num comentário', t => {
    const spec = '# T\r\n\r\n<!--\r\n## Restrições\r\n-->\r\n\r\n- AC-01: x\r\n';
    const r = repo(t, { 'SPEC.md': spec, 'SPEC.modelo.md': modelo() });
    assert.strictEqual(r.roda('aprovar').code, 0);
    assert.ok(r.le('SPEC.md').startsWith(spec));
    assert.doesNotMatch(r.le('SPEC.md'), /[^\r]\n/);
    assert.strictEqual(r.guarda(MIGRATION, CREATE), '');
});

test('worktree nova usa a aprovação que está na SPEC.md dela', t => {
    const r = repo(t, { 'SPEC.modelo.md': modelo() });
    r.roda('aprovar');
    fs.rmSync(path.join(r.dir, '.git/espectro-modelo.json'));
    assert.strictEqual(r.guarda(MIGRATION, CREATE), '');
});

test('dispensar pede motivo e libera o banco', t => {
    const r = repo(t);
    assert.strictEqual(r.roda('dispensar').code, 2);
    assert.strictEqual(r.le('SPEC.md'), SPEC);
    assert.strictEqual(r.roda('dispensar', '--motivo=só um índice.').code, 0);
    assert.match(r.le('SPEC.md'), /- Modelo de dados: dispensado em \d{4}-\d\d-\d\d: só um índice\.\n/);
    assert.strictEqual(r.guarda(MIGRATION, CREATE), '');
});

test('o gancho segura só o que muda o banco, dentro do repositório', t => {
    const r = repo(t);
    assert.match(r.guarda(MIGRATION, CREATE), /V2__reserva\.sql muda o banco e a tarefa não tem modelo de dados aprovado/);
    assert.strictEqual(r.guarda('src/Soma.java', { content: 'class Soma {}\n' }), '');
    assert.strictEqual(r.guarda('../fora/V1__x.sql', CREATE), '');
    r.grava('src/Sala.java', '@Entity\nclass Sala {\n    public String nome;\n}\n');
    assert.match(r.guarda('src/Sala.java', { old_string: '    public String nome;', new_string: '    public String nome;\n    public Integer lugares;' }), /muda o banco/);
    assert.match(r.guarda('src/Sala.java', { old_string: 'String', new_string: 'Long' }), /muda o banco/, 'troca só de um pedaço da linha');
    fs.symlinkSync(r.dir, `${r.dir}-atalho`);
    t.after(() => fs.rmSync(`${r.dir}-atalho`));
    assert.match(r.guarda(`../${path.basename(r.dir)}-atalho/${MIGRATION}`, CREATE), /muda o banco/);
    assert.strictEqual(r.guarda('src/Sala.java', { old_string: '    public String nome;', new_string: '    public String nome;\n    String rotulo() { return nome; }' }), '');
    for (const lixo of ['', '{', '{}']) assert.strictEqual(spawnSync(process.execPath, [SCRIPT, 'guarda'], { cwd: r.dir, input: lixo }).status, 0);
});

test('o que conta como mudança no banco', () => {
    for (const [arquivo, antes, depois, esperado] of [
        ['db/migration/V3__x.sql', '', 'ALTER TABLE sala ADD lugares int;', true],
        ['db/migration/V3__x.sql', 'CREATE TABLE s (\n  id int\n);', 'CREATE TABLE s (\n  id int,\n  nome text\n);', true],
        ['db/migration/V3__x.sql', '', '-- carga\nINSERT INTO sala VALUES (1);', false],
        ['consultas/agenda.sql', '', 'SELECT * FROM sala;', false],
        ['banco/estrutura.sql', '', 'create unique index u on sala (nome);', true],
        ['src/Sala.java', '@Column(name = "a")\nint a;\n// x', '@Column(name = "a")\nint a;\n// y', false],
        ['src/Sala.java', '@Column(name = "a")\nint a;', '@Column(name = "b")\nint a;', true],
        ['src/test/java/SalaTest.java', '', '@Entity class X {}', false],
        ['prisma/schema.prisma', '', 'model Sala {}', true],
        ['src/db/schema.ts', '', "export const sala = pgTable('sala', {});", true],
        ['db/changelog/db.changelog-2.xml', '', '<createTable/>', true],
        ['db/migration/V1__x.sql', 'CREATE TABLE s (id int);', null, true],
        ['src/Sala.ts', '@Entity()\nclass Sala {\n  @Column()\n  nome: string;\n}', '@Entity()\nclass Sala {\n  @Column()\n  nome: string;\n  @Column()\n  lugares: number;\n}', true],
        ['src/db/schema.ts', "export const s = pgTable('s', {\n  id: serial('id'),\n});", "export const s = pgTable('s', {\n  id: serial('id'),\n  nome: text('nome'),\n});", true],
        ['db/schema.sql', 'CREATE TABLE s (\n  id int\n);', 'CREATE TABLE s (\n  id int,\n  nome text\n);', true],
        ['src/main/resources/db/changeLog.xml', '', '<databaseChangeLog/>', true],
        ['src/Sala.java', '@Entity\nclass Sala {\n    String nome;\n}', '@Entity\nclass Sala {\n    String nome;\n    Integer lugares;\n}', true],
        ['src/Sala.kt', '@Entity\nclass Sala {\n}', '@Entity\nclass Sala {\n    var nome: String? = null\n}', true],
        ['src/Sala.java', '@Entity\nclass Sala {\n  String nome;\n}', '@Entity\nclass Sala {\n    String nome;\n    // recuo novo\n}', false],
        ['src/Contest.java', '', '@Entity class Contest {}', true],
        ['src/main/java/br/test/Sala.java', '', '@Entity class Sala {}', true],
        ['src/criar.js', '', "db.exec('CREATE TABLE sala (id int)');", true],
        ['src/pages/changelog/index.ts', '', 'export const x = 1;', false],
        ['db/migration/V4__x.sql', '', 'BEGIN;\nINSERT INTO sala VALUES (1);\nCOMMIT;', false],
        ['docs/changelog/2026.md', '', 'create table', false],
        ['src/Mesa.js', '', "document.createElement('table');", false],
    ]) assert.strictEqual(mexeNoBanco(arquivo, antes, depois), esperado, `${arquivo}: ${depois}`);
});

test('a conferência recusa banco mudado sem modelo e aponta o modelo aprovado', t => {
    const r = repo(t, { [MIGRATION]: CREATE.content, 'SPEC.modelo.md': modelo() });
    const sem = r.confere('abrir');
    assert.strictEqual(sem.code, 2, sem.texto);
    assert.match(sem.texto, /muda o banco \(db\/migration\/V2__reserva\.sql\) e a spec não tem modelo de dados aprovado/);
    r.roda('aprovar');
    const com = r.confere('abrir');
    assert.strictEqual(com.code, 0, com.texto);
    assert.match(com.texto, /Modelo de dados aprovado: .*SPEC\.modelo\.md/);
    r.grava('SPEC.modelo.md', modelo({ indices: '- `reserva (inicio)`: outra' }));
    assert.match(r.confere('abrir').texto, /mudou depois da aprovação/);
});

test('a aprovação de uma tarefa não vale para a próxima, e só a conferência dela a encerra', t => {
    const r = repo(t, { [MIGRATION]: CREATE.content, 'A.md': SPEC, 'A.modelo.md': modelo(), 'B.md': `${SPEC}- Modelo de dados: dispensado em 2026-12-27: só carga.\n` });
    const passa = spec => {
        const { code, texto } = r.confere('abrir', spec);
        assert.strictEqual(code, 0, texto);
        r.grava('.espectro/relatorios/r.xml', '<testsuites><testcase name="soma" classname="test"/></testsuites>');
        r.grava('.espectro/matriz.json', '{"AC-01":{"resultado":"PASS","testes":["soma"]}}');
        assert.strictEqual(r.confere('fechar').code, 0);
        return texto;
    };
    r.roda('aprovar', 'A.md');
    assert.strictEqual(r.confere('abrir', 'SPEC.md').code, 2, 'a conferência lê a spec da tarefa');
    assert.match(passa('B.md'), /Modelo de dados dispensado: só carga/);
    assert.strictEqual(r.guarda('db/migration/V3__y.sql', CREATE), '', 'a de A continua');
    passa('A.md');
    assert.match(r.guarda('db/migration/V3__y.sql', CREATE), /não tem modelo de dados aprovado/);
});

test('uso errado não grava nada', t => {
    const r = repo(t, { 'SPEC.modelo.md': modelo() });
    for (const args of [[], ['aprova'], ['aprovar', '--motivo=x'], ['desenhar', 'a.md', 'b.md'], ['aprovar', 'NAO.md'], ['desenhar', '--x']]) assert.strictEqual(r.roda(...args).code, 2, args.join(' '));
    fs.rmSync(path.join(r.dir, 'SPEC.modelo.md'));
    assert.match(r.roda('desenhar').texto, /Modelo não encontrado/);
    assert.strictEqual(r.le('SPEC.md'), SPEC);
});
