#!/usr/bin/env node
'use strict';
// O modelo de dados de uma tarefa: confere a forma, desenha no terminal e guarda a aprovação da pessoa.
//   node modelo.js desenhar [spec]
//   node modelo.js aprovar [spec]
//   node modelo.js dispensar [spec] --motivo="…"
//   node modelo.js guarda          (gancho PreToolUse da skill `entregar`, com o evento na entrada padrão)
// Saída: 0 = feito, 2 = uso, 3 = FORMA (modelo a corrigir).
// O modelo mora ao lado da spec (SPEC.md → SPEC.modelo.md). A aprovação é uma restrição escrita na spec, com o
// hash do modelo: mudou o modelo, a aprovação cai.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { semComentario } = require('./criterios');

const tenta = f => { try { return f(); } catch { return null; } };
const sair = (codigo, texto) => { (codigo ? console.error : console.log)(texto); process.exit(codigo); };
const ler = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const hash = texto => crypto.createHash('sha256').update(texto).digest('hex').slice(0, 12);
const git = (cwd, o) => tenta(() => execFileSync('git', ['rev-parse', o], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
const raiz = cwd => git(cwd, '--show-toplevel');
// A última spec aprovada neste checkout, para o gancho. Fica em .git, fora da entrega.
const ultima = cwd => { const d = git(cwd, '--absolute-git-dir'); return d && path.join(d, 'espectro-modelo.json'); };
const caminhoDoModelo = spec => path.join(path.dirname(spec), `${path.basename(spec).replace(/\.md$/i, '')}.modelo.md`);

// ---------------------------------------------------------------------------- leitura do modelo

const SITUACOES = ['nova', 'muda', 'existe', 'sai'];
const LADO = { '||': '1', '|o': '0..1', 'o|': '0..1', '}|': '1..N', '|{': '1..N', '}o': '0..N', 'o{': '0..N' };
const muitos = lado => lado.endsWith('N');

const secao = (texto, titulo) => {
    const m = new RegExp(`^## ${titulo}[^\\n]*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(texto);
    return m ? m[1].trim() : '';
};
/** Os itens da seção, com a linha de continuação junto. Texto fora da lista iria sumir do desenho: vira erro. */
function itens(texto, titulo, erros) {
    const lista = [];
    let junta = false;
    for (const linha of secao(texto, titulo).split('\n')) {
        const m = /^\s*(?:[-*+]|\d+[.)])\s+(.*\S)\s*$/.exec(linha);
        if (m) lista.push(m[1]);
        else if (junta && linha.trim()) lista[lista.length - 1] += ` ${linha.trim()}`;
        else if (linha.trim()) erros.push(`"${titulo}" tem texto fora da lista: "${linha.trim()}"`);
        junta = Boolean(linha.trim()) && lista.length > 0;
    }
    return lista;
}

/** O diagrama e as seções. Linha que ele não entende vira erro: o desenho não pode esconder nada. */
function lerModelo(bruto) {
    const texto = semComentario(bruto);
    const erros = [];
    const tabelas = new Map();
    const relacoes = [];
    const blocos = [...texto.matchAll(/^```mermaid[ \t]*\n([\s\S]*?)^```/gm)].map(m => m[1].replace(/%%.*$/gm, '').trim()).filter(b => /^erDiagram\b/m.test(b));
    if (blocos.length !== 1 || !blocos[0].startsWith('erDiagram')) return { erros: [`o modelo precisa de um bloco \`\`\`mermaid que começa com erDiagram (achei ${blocos.length})`], tabelas, relacoes };
    let aberta = null;
    for (const linha of blocos[0].split('\n').slice(1).map(l => l.trim()).filter(Boolean)) {
        if (aberta) {
            if (linha === '}') { aberta = null; continue; }
            const c = /^([A-Za-z][\w()[\]-]*)\s+(\w+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?$/.exec(linha);
            if (!c) { erros.push(`não entendi a coluna "${linha}" em ${aberta.nome} (tipo nome [PK|FK|UK] ["nota"], com o tipo sem vírgula)`); continue; }
            if (aberta.colunas.some(x => x.nome === c[2])) erros.push(`${aberta.nome}.${c[2]} aparece duas vezes`);
            aberta.colunas.push({ tipo: c[1], nome: c[2], chaves: c[3] ? c[3].split(/\s*,\s*/) : [], nota: c[4] || '' });
            continue;
        }
        const t = /^(\w+)\s*\{$/.exec(linha);
        if (t) {
            if (tabelas.has(t[1])) erros.push(`${t[1]} aparece duas vezes`);
            aberta = { nome: t[1], colunas: [] };
            tabelas.set(t[1], aberta);
            continue;
        }
        const r = /^(\w+)\s+(\|\||\|o|\}\||\}o)(?:--|\.\.)(\|\||o\||\|\{|o\{)\s+(\w+)\s*:\s*(?:"([^"]*)"|(\S+))$/.exec(linha);
        if (r) relacoes.push({ de: r[1], ladoDe: LADO[r[2]], ladoPara: LADO[r[3]], para: r[4], nome: r[5] ?? r[6] });
        else erros.push(`não entendi a linha "${linha}" do diagrama`);
    }
    if (aberta) erros.push(`${aberta.nome} não fecha com }`);

    // Cada FK diz para onde aponta, na nota ("sala.id"), e tem a relação desenhada. E o contrário.
    const alvo = c => (/^(\w+)\.(\w+)/.exec(c.nota) || []).slice(1);
    const ligadas = new Map();
    for (const t of tabelas.values()) {
        if (!t.colunas.some(c => c.chaves.includes('PK'))) erros.push(`${t.nome} não tem chave primária (PK)`);
        for (const c of t.colunas.filter(x => x.chaves.includes('FK'))) {
            const [tab, col] = alvo(c);
            if (!tab) { erros.push(`${t.nome}.${c.nome} é FK e a nota não começa com o destino ("tabela.coluna")`); continue; }
            const destino = tabelas.get(tab)?.colunas.find(x => x.nome === col);
            if (!destino) { erros.push(`${t.nome}.${c.nome} aponta para ${tab}.${col}, que não está no diagrama`); continue; }
            if (!destino.chaves.some(k => k !== 'FK')) erros.push(`${t.nome}.${c.nome} aponta para ${tab}.${col}, que não é PK nem UK`);
            c.alvo = `${tab}.${col}`;
            ligadas.set(`${t.nome}>${tab}`, [...(ligadas.get(`${t.nome}>${tab}`) || []), c]);
            if (!relacoes.some(r => (r.de === tab && r.para === t.nome) || (r.de === t.nome && r.para === tab))) erros.push(`${t.nome}.${c.nome} aponta para ${tab}, e a relação não está desenhada`);
        }
    }
    for (const r of relacoes) {
        const falta = [r.de, r.para].filter(n => !tabelas.has(n));
        if (falta.length) { erros.push(`a relação ${r.de} e ${r.para} cita ${falta.join(' e ')}, sem as colunas no diagrama`); continue; }
        if (muitos(r.ladoDe) && muitos(r.ladoPara)) { erros.push(`${r.de} e ${r.para} é N:N: desenhe a tabela de ligação`); continue; }
        // A FK mora do lado N; em 1:1, em qualquer um dos dois.
        const donos = muitos(r.ladoPara) ? [[r.para, r.de]] : muitos(r.ladoDe) ? [[r.de, r.para]] : [[r.para, r.de], [r.de, r.para]];
        if (!donos.some(([dono, pai]) => ligadas.has(`${dono}>${pai}`))) { erros.push(`a relação ${r.de} e ${r.para} não tem a coluna FK em ${donos.map(d => d[0]).join(' nem em ')}`); continue; }
        if (donos.length > 1 && !donos.some(([dono, pai]) => (ligadas.get(`${dono}>${pai}`) || []).some(c => c.chaves.length > 1))) erros.push(`${r.de} e ${r.para} é 1:1: a coluna FK precisa ser também UK ou PK`);
        // Duas FK para a mesma coluna são duas relações. FK composta aponta para colunas diferentes e é uma só.
        const conta = (a, b) => { const n = {}; for (const c of ligadas.get(`${a}>${b}`) || []) n[c.alvo] = (n[c.alvo] || 0) + 1; return Math.max(0, ...Object.values(n)); };
        const fks = conta(r.de, r.para) + (r.de === r.para ? 0 : conta(r.para, r.de));
        const mesmas = relacoes.filter(x => (x.de === r.de && x.para === r.para) || (x.de === r.para && x.para === r.de));
        if (mesmas[0] === r && mesmas.length !== fks) erros.push(`${r.de} e ${r.para}: ${fks} FK e ${mesmas.length} relação(ões) no diagrama; desenhe uma relação para cada FK`);
    }

    const mudancas = itens(texto, 'O que muda', erros).map(l => /^(\w+):\s*`(\w+)`\s*(.*)$/.exec(l) || l);
    for (const m of mudancas) {
        if (typeof m === 'string' || !SITUACOES.includes(m[1])) { erros.push(`"O que muda" pede "- nova|muda|sai|existe: \`tabela\` …" (veio "${typeof m === 'string' ? m : m[0]}")`); continue; }
        const t = tabelas.get(m[2]);
        if (!t) erros.push(`"O que muda" cita ${m[2]}, que não está no diagrama`);
        else if (t.situacao) erros.push(`"O que muda" cita ${m[2]} duas vezes`);
        else if (m[1] === 'muda' && !m[3]) erros.push(`"O que muda" não diz o que muda em ${m[2]}`);
        else t.situacao = m[1];
    }
    for (const t of tabelas.values()) if (!mudancas.some(m => m[2] === t.nome && typeof m !== 'string')) erros.push(`${t.nome} não está em "O que muda"`);
    if (tabelas.size && [...tabelas.values()].every(t => t.situacao === 'existe')) erros.push('nenhuma tabela nova ou mudada: a tarefa não precisa de modelo');
    const indices = itens(texto, 'Índices e restrições', erros);
    if (!indices.length) erros.push('falta a seção "Índices e restrições", em lista');
    if (!secao(texto, 'Decisões')) erros.push('falta a seção "Decisões"');
    return { erros, tabelas, relacoes, indices, perguntas: secao(texto, 'Perguntas') };
}

// ---------------------------------------------------------------------------- desenho no terminal

function caixa(t) {
    const linhas = t.colunas.map(c => {
        const nota = c.alvo ? c.nota.slice(c.alvo.length).replace(/^[\s,;]+/, '') : c.nota;
        return [c.chaves.join(','), c.nome, c.tipo, [c.alvo ? `→ ${c.alvo}` : '', nota].filter(Boolean).join(', ')];
    });
    const larg = [0, 1, 2].map(i => Math.max(...linhas.map(l => l[i].length)));
    const corpo = linhas.map(l => `${l.slice(0, 3).map((x, i) => x.padEnd(larg[i])).join('  ')}  ${l[3]}`.trimEnd());
    const titulo = ` ${t.nome} (${t.situacao}) `;
    const w = Math.max(titulo.length + 1, ...corpo.map(l => l.length + 2));
    return [`┌─${titulo}${'─'.repeat(w - titulo.length - 1)}┐`, ...corpo.map(l => `│ ${l.padEnd(w - 2)} │`), `└${'─'.repeat(w)}┘`].join('\n');
}

/** Item comprido quebra em 100 colunas, alinhado com o texto. */
const quebra = x => x.split(' ').reduce((ls, p) => { const u = ls.length - 1; if (`${ls[u]} ${p}`.length > 96) ls.push(p); else ls[u] += ` ${p}`; return ls; }, ['']).map(l => l.trim()).filter(Boolean).join('\n    ');

function desenho(m) {
    const larg = Math.max(0, ...m.relacoes.map(r => `${r.de} ${r.ladoDe}`.length));
    const relacoes = m.relacoes.map(r => `  ${`${r.de} ${r.ladoDe}`.padStart(larg)} ──── ${r.ladoPara} ${r.para}  (${r.nome})`);
    const lista = (nome, xs) => (xs.length ? `\n\n${nome}\n${xs.map(x => `  - ${quebra(x)}`).join('\n')}` : '');
    return `${[...m.tabelas.values()].map(caixa).join('\n')}${relacoes.length ? `\n\nRelações\n${relacoes.join('\n')}` : ''}${lista('Índices e restrições', m.indices)}`;
}

// ---------------------------------------------------------------------------- aprovação

const LINHA = /^- Modelo de dados: (?:siga `([^`]+)`, aprovado em \d{4}-\d{2}-\d{2} \(sha ([0-9a-f]{12})\)|dispensado em \d{4}-\d{2}-\d{2}: (.+?))\.(?: .*)?$/m;

/** O que a spec diz do modelo: 'sem', 'dispensado', 'aprovado' ou 'mudou' (o modelo não é mais o aprovado). */
function aprovacao(spec) {
    const m = LINHA.exec(semComentario(tenta(() => ler(spec)) || ''));
    if (!m) return { estado: 'sem' };
    if (m[3]) return { estado: 'dispensado', motivo: m[3] };
    const modelo = path.join(path.dirname(spec), m[1]);
    const atual = tenta(() => ler(modelo));
    return { estado: atual !== null && hash(atual) === m[2] ? 'aprovado' : 'mudou', modelo };
}

function escreveNaSpec(spec, linha) {
    const cru = fs.readFileSync(spec, 'utf8');
    const texto = ler(spec);
    // Mesmas posições, sem o que está em comentário: a linha não pode cair dentro de um.
    const visivel = texto.replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ' '));
    const antiga = LINHA.exec(visivel);
    const titulo = /^## Restrições[ \t]*\n+/m.exec(visivel);
    const em = (inicio, fim, novo) => texto.slice(0, inicio) + novo + texto.slice(fim);
    let novo;
    if (antiga) novo = em(antiga.index, antiga.index + antiga[0].length, linha);
    else if (titulo) novo = em(titulo.index + titulo[0].length, titulo.index + titulo[0].length, `${linha}\n`);
    else novo = `${texto.trimEnd()}\n\n## Restrições\n\n${linha}\n`;
    fs.writeFileSync(spec, cru.includes('\r\n') ? novo.replace(/\n/g, '\r\n') : novo);
    const arq = ultima(process.cwd());
    if (arq) fs.writeFileSync(arq, JSON.stringify({ spec: fs.realpathSync(spec) }));
}

const lerUltima = cwd => tenta(() => JSON.parse(fs.readFileSync(ultima(cwd), 'utf8')).spec);
/** A tarefa terminou: a aprovação dela não vale para a próxima. */
const esquecer = (cwd, spec) => { if (lerUltima(cwd) === tenta(() => fs.realpathSync(spec))) fs.rmSync(ultima(cwd), { force: true }); };

// ---------------------------------------------------------------------------- a mudança mexe no banco?

const TESTE = /(^|\/)(tests?|__tests__)\/|[._-](test|spec)\.\w+$|(Test|Tests|IT)\.(java|kt)$/;
const MIGRACAO = /(^|\/)(migrations?|alembic\/versions)\/.*\.(sql|xml|ya?ml|json|[cm]?[jt]s|py|php|rb|java|kt)$|(^|\/)db\/.*change-?log.*\.(sql|xml|ya?ml|json)$|(^|\/)[VUR]\d*[\d._]*__[^/]+\.sql$|(^|\/)schema\.prisma$/i;
const CANDIDATO = /\.(sql|xml|java|kt|[cm]?[jt]sx?)$/i;
const SQL = /\b(create|alter|drop)\s+(unlogged\s+|temp(orary)?\s+)?(table|((unique|clustered|nonclustered)\s+)*index|type)\b/i;
const SO_DADOS = /^\s*(insert|update|delete|select|set|begin|commit)\b/i;
const MAPA = /@(Entity|Table|Index|UniqueConstraint|Column|JoinColumn|JoinTable|OneToOne|OneToMany|ManyToOne|ManyToMany|MappedSuperclass|Embeddable)\b|\b(pg|mysql|sqlite)Table\s*\(|\.(createTable|alterTable|dropTable)\s*\(|\b(create|alter|drop)\s+table\b/i;
const DECLARA = /@(Entity|MappedSuperclass|Embeddable)\b|\b(pg|mysql|sqlite)Table\s*\(/;
// Linha de campo: Java com modificador ou sem valor, Kotlin, TypeScript e coluna do Drizzle.
const CAMPO = /^(?!(?:return|import|package|throw|const|let|static|export|case|type)\b)(?:(?:(?:public|private|protected|final|transient|lateinit)\s+)+(?!static\b|class\b|enum\b|record\b|interface\b)[\w<>,.?[\] ]+\s\w+\s*(?:=[^;]*)?;|[\w<>,.?[\]]+\s+\w+\s*;|(?:(?:public|private|protected|override|lateinit|readonly)\s+)*(?:va[lr]\s+)?\w+[!?]?\s*:\s*[\w'"].*)/;

/** O arquivo pode dizer como é o banco? Pelo caminho só, para não ler o resto. */
const podeMexer = arquivo => {
    const f = String(arquivo).replace(/\\/g, '/');
    return (/(^|\/)src\/main\//.test(f) || !TESTE.test(f)) && (MIGRACAO.test(f) || CANDIDATO.test(f));
};

/** As linhas que entraram ou saíram, sem olhar recuo. */
function linhasMudadas(antes, depois) {
    const conta = new Map();
    const linhas = t => String(t || '').split('\n').map(l => l.trim()).filter(Boolean);
    for (const l of linhas(antes)) conta.set(l, (conta.get(l) || 0) - 1);
    for (const l of linhas(depois)) conta.set(l, (conta.get(l) || 0) + 1);
    return [...conta].filter(([, n]) => n).map(([l]) => l);
}

/** `antes` e `depois` são o arquivo inteiro. Mexer num método da entidade não é mexer no banco; num campo, é. */
function mexeNoBanco(arquivo, antes, depois) {
    if (!podeMexer(arquivo)) return false;
    const f = String(arquivo).replace(/\\/g, '/');
    const inteiro = `${antes || ''}\n${depois || ''}`;
    const mudou = linhasMudadas(antes, depois).filter(l => !/^(--|\/\/|\/?\*|#)/.test(l));
    if (!mudou.length) return false;
    if (/\.sql$/i.test(f)) {
        const resto = mudou.filter(l => !/^(begin|commit)\s*;?$/i.test(l)).join('\n');
        return SQL.test(resto) || ((MIGRACAO.test(f) || SQL.test(inteiro)) && Boolean(resto) && !SO_DADOS.test(resto));
    }
    if (MIGRACAO.test(f)) return true;
    if (/\.xml$/i.test(f)) return /<databaseChangeLog\b/.test(inteiro);
    return mudou.some(l => MAPA.test(l)) || (DECLARA.test(inteiro) && mudou.some(l => CAMPO.test(l)));
}

/** Caminho real, mesmo que o arquivo ainda não exista (no macOS, /tmp é um atalho). */
function real(p) {
    return tenta(() => fs.realpathSync(p)) || (path.dirname(p) === p ? p : path.join(real(path.dirname(p)), path.basename(p)));
}

function guarda() {
    const e = tenta(() => JSON.parse(fs.readFileSync(0, 'utf8')));
    const i = e?.tool_input;
    if (!i?.file_path) return;
    const cwd = e.cwd || process.cwd();
    const abs = real(path.resolve(cwd, i.file_path));
    const r = raiz(cwd);
    const rel = r && path.relative(real(r), abs);
    // Fora do repositório não é a entrega.
    if (!r || rel.startsWith('..') || !podeMexer(rel)) return;
    const antes = tenta(() => ler(abs)) || '';
    const { old_string: velho = '', new_string: novo = '' } = i;
    const depois = typeof i.content === 'string' ? i.content : i.replace_all ? antes.split(velho).join(novo) : antes.replace(velho, () => novo);
    if (!mexeNoBanco(rel, antes, depois)) return;
    // O gancho não sabe a spec da sessão: vale a última aprovada neste checkout, ou a SPEC.md da raiz.
    const estados = [lerUltima(cwd), path.join(r, 'SPEC.md')].filter(Boolean).map(x => aprovacao(x).estado);
    if (estados.some(x => x === 'aprovado' || x === 'dispensado')) return;
    const porque = estados.includes('mudou') ? 'o modelo de dados mudou depois da aprovação' : 'a tarefa não tem modelo de dados aprovado';
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `${rel} muda o banco e ${porque}. Não contorne por outro caminho e não siga com o resto do código: pare e termine com a linha "FALTA MODELO: /espectro:modelar <spec>". A pessoa aprova o modelo, ou o dispensa, antes do código.` } }));
}

// ---------------------------------------------------------------------------- linha de comando

function acharSpec(arg) {
    const abs = path.resolve(arg || path.join(raiz(process.cwd()) || '.', 'SPEC.md'));
    if (!tenta(() => fs.statSync(abs).isFile())) sair(2, `Spec não encontrada: ${abs}`);
    return abs;
}

function abrirModelo(spec) {
    const arq = caminhoDoModelo(spec);
    const texto = tenta(() => ler(arq));
    if (texto === null) sair(2, `Modelo não encontrado: ${arq}. Escreva com /espectro:modelar.`);
    const m = lerModelo(texto);
    if (m.erros.length) sair(3, `FORMA (${path.basename(arq)}):\n- ${m.erros.join('\n- ')}`);
    return { arq, texto, m };
}

function main([cmd, ...resto]) {
    if (cmd === 'guarda') return guarda();
    const motivo = (resto.find(a => a.startsWith('--motivo=')) || '').slice(9).replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
    const livres = resto.filter(a => !a.startsWith('--motivo='));
    if (!['desenhar', 'aprovar', 'dispensar'].includes(cmd) || livres.length > 1 || livres.some(a => a.startsWith('--')) || (cmd !== 'dispensar' && resto.length !== livres.length)) {
        sair(2, 'Uso: modelo.js desenhar [spec] | aprovar [spec] | dispensar [spec] --motivo="…". Nada foi gravado.');
    }
    const spec = acharSpec(livres[0]);
    const hoje = new Date().toLocaleDateString('sv-SE');
    if (cmd === 'dispensar') {
        if (!motivo) sair(2, 'Diga o motivo: --motivo="…". Nada foi gravado.');
        escreveNaSpec(spec, `- Modelo de dados: dispensado em ${hoje}: ${motivo}.`);
        return console.log(`Modelo dispensado em ${spec}.`);
    }
    const { arq, texto, m } = abrirModelo(spec);
    if (cmd === 'desenhar') return console.log(desenho(m));
    if (m.perguntas) sair(3, `FORMA: responda antes de aprovar, e tire a seção "Perguntas":\n${m.perguntas}`);
    escreveNaSpec(spec, `- Modelo de dados: siga \`${path.basename(arq)}\`, aprovado em ${hoje} (sha ${hash(texto)}). Tabela, coluna, relação ou índice fora dele não entra.`);
    console.log(`Modelo aprovado em ${spec}.`);
}

module.exports = { aprovacao, podeMexer, mexeNoBanco, esquecer };
if (require.main === module) main(process.argv.slice(2));
