#!/usr/bin/env node
'use strict';
// A parte da conferência que não pede julgamento. O agente aponta a prova; quem decide é este script,
// lendo os relatórios de teste em disco.
//   node conferencia.js abrir [spec]
//   node conferencia.js fechar [--falha="…"]
// Saída: 0 = PASS (ou aberta), 1 = FAIL, 2 = uso, 3 = FORMA (matriz ou relatório a corrigir).
// Tudo fica em .espectro/, que se ignora sozinha no git.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 });
const tenta = f => { try { return f(); } catch { return null; } };
const sair = (codigo, texto) => { (codigo ? console.error : console.log)(texto); process.exit(codigo); };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

const RAIZ = tenta(() => git(process.cwd(), 'rev-parse', '--show-toplevel').trim()) || sair(2, 'Rode dentro de um repositório git.');
const PASTA = path.join(RAIZ, '.espectro');
const ARQ = Object.fromEntries(Object.entries({ conferencia: 'conferencia.json', matriz: 'matriz.json', relatorios: 'relatorios', resultado: 'resultado.json', relatorio: 'relatorio.md' }).map(([k, v]) => [k, path.join(PASTA, v)]));

/** Commit de onde a entrega partiu: o ponto em comum com a branch principal do remoto, ou o HEAD. */
function baseDaEntrega() {
    for (const ref of ['origin/HEAD', 'origin/main', 'origin/master']) {
        const base = tenta(() => git(RAIZ, 'merge-base', 'HEAD', ref).trim());
        if (base) return base;
    }
    return git(RAIZ, 'rev-parse', 'HEAD').trim();
}

function arquivosDaEntrega(base, spec) {
    const nomes = [...git(RAIZ, 'diff', '--name-only', '-z', '--no-renames', base).split('\0'), ...git(RAIZ, 'ls-files', '-o', '--exclude-standard', '-z').split('\0')];
    return [...new Set(nomes)].filter(f => f && f !== spec && !f.startsWith('.espectro/')).sort();
}

function impressao(arquivos) {
    return sha(arquivos.map(f => {
        const st = fs.lstatSync(path.join(RAIZ, f), { throwIfNoEntry: false });
        const dado = !st ? 'ausente' : st.isSymbolicLink() ? `link ${fs.readlinkSync(path.join(RAIZ, f))}` : st.isFile() ? `${st.mode & 0o111 ? 'x' : '-'}${sha(fs.readFileSync(path.join(RAIZ, f)))}` : 'outro';
        return `${f}\0${dado}\0`;
    }).join(''));
}

const criterios = texto => [...new Set([...texto.replace(/<!--[\s\S]*?-->/g, '').matchAll(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?[*_`]*(AC-\d+)[*_`]*\s*[:—–-]/gm)].map(m => m[1]))];

function abrir(arg) {
    const abs = path.resolve(arg || path.join(RAIZ, 'SPEC.md'));
    if (!fs.existsSync(abs)) sair(2, `Spec não encontrada: ${abs}`);
    const texto = fs.readFileSync(abs, 'utf8');
    const acs = criterios(texto);
    if (!acs.length) sair(2, 'A spec não tem critério numerado (AC-01: …). Sem isso não há o que conferir.');
    const spec = path.relative(RAIZ, fs.realpathSync(abs));
    const base = baseDaEntrega();
    const arquivos = arquivosDaEntrega(base, spec);
    if (!arquivos.length) sair(2, `Nada mudou desde ${base.slice(0, 10)}: não há entrega para conferir.`);
    fs.rmSync(PASTA, { recursive: true, force: true });
    fs.mkdirSync(ARQ.relatorios, { recursive: true });
    fs.writeFileSync(path.join(PASTA, '.gitignore'), '*\n');
    fs.writeFileSync(ARQ.conferencia, JSON.stringify({ aberta_em: new Date().toISOString(), spec: abs, spec_sha: sha(texto), acs, base, arquivos, impressao: impressao(arquivos) }, null, 2));
    const novos = new Set(git(RAIZ, 'ls-files', '-o', '--exclude-standard', '-z').split('\0'));
    console.log(`Critérios: ${acs.join(', ')}\nComparar com: git diff ${base}\nArquivos da entrega:\n${arquivos.map(f => `  ${f}${novos.has(f) ? ' (novo)' : ''}`).join('\n')}`);
}

// Leitor de JUnit do Espectro (scripts/lib/acceptance-evidence.js, com a correção do PR 249).
const semEscape = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const atributo = (tag, nome) => { const m = new RegExp(`\\s${nome}="([^"]*)"`).exec(tag); return m ? semEscape(m[1]) : ''; };
function lerJUnit(xml) {
    const re = /<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
    const limpo = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<(system-out|system-err)\b[^>]*(?<!\/)>[\s\S]*?<\/\1>/g, '');
    return [...limpo.matchAll(re)].map(m => ({
        classe: atributo(m[1], 'classname'), nome: atributo(m[1], 'name').replace(/&quot;/g, '"'),
        saida: /<(failure|error)\b/.test(m[3] || '') ? 'FAIL' : /<skipped\b/.test(m[3] || '') ? 'PULADO' : 'PASS',
    }));
}
const casa = (c, alvo) => c.nome === alvo || (alvo.includes('#') && (() => {
    const [cls, ...resto] = alvo.split('#'); const nome = resto.join('#');
    return (c.classe === cls || c.classe.split('.').pop() === cls) && (c.nome === nome || c.nome.startsWith(`${nome}(`) || c.nome.startsWith(`${nome}[`));
})());

function fechar(rejeicoes) {
    if (!fs.existsSync(ARQ.conferencia)) sair(2, 'Conferência não aberta: rode `abrir` antes.');
    if (fs.existsSync(ARQ.resultado)) sair(2, 'Esta conferência já foi fechada.');
    const c = JSON.parse(fs.readFileSync(ARQ.conferencia, 'utf8'));
    const forma = []; const falhas = rejeicoes.map(r => `Reprovado: ${r}`);
    const matriz = tenta(() => JSON.parse(fs.readFileSync(ARQ.matriz, 'utf8')));
    if (!matriz || typeof matriz !== 'object' || Array.isArray(matriz)) sair(3, 'FORMA: .espectro/matriz.json não existe ou não é um objeto JSON.');
    const xmls = fs.readdirSync(ARQ.relatorios, { recursive: true }).filter(f => /\.xml$/i.test(f));
    const casos = xmls.flatMap(f => lerJUnit(fs.readFileSync(path.join(ARQ.relatorios, f), 'utf8')));
    if (!casos.length && Object.values(matriz).some(m => m?.resultado === 'PASS')) forma.push('nenhum teste lido em .espectro/relatorios/*.xml');

    for (const id of Object.keys(matriz)) if (!c.acs.includes(id)) forma.push(`${id} não está na spec`);
    let provados = 0;
    for (const id of c.acs) {
        const m = matriz[id];
        if (!m) { forma.push(`${id} não está na matriz`); continue; }
        if (m.resultado === 'FAIL') falhas.push(`${id}: ${m.motivo || 'sem motivo escrito'}`);
        else if (m.resultado === 'NAO_AUTOMATIZADO') { if (!m.motivo) forma.push(`${id} é NAO_AUTOMATIZADO sem motivo`); }
        else if (m.resultado === 'PASS') {
            const testes = Array.isArray(m.testes) ? m.testes.filter(t => typeof t === 'string' && t) : [];
            if (!testes.length) { forma.push(`${id} é PASS sem teste apontado`); continue; }
            for (const t of testes) {
                const achados = casos.filter(x => casa(x, t));
                if (!achados.length) forma.push(`${id}: o teste "${t}" não está nos relatórios`);
                else if (achados.every(x => x.saida === 'PULADO')) forma.push(`${id}: o teste "${t}" foi pulado`);
            }
            provados++;
        } else forma.push(`${id}: resultado "${m.resultado}" não existe (PASS, FAIL ou NAO_AUTOMATIZADO)`);
    }
    if (forma.length) sair(3, `FORMA:\n- ${forma.join('\n- ')}`);

    const quebrados = [...new Set(casos.filter(x => x.saida === 'FAIL').map(x => x.nome))];
    if (quebrados.length) falhas.push(`Teste falhou na conferência: ${quebrados.join('; ')}`);
    if (!provados && !falhas.length) falhas.push('Nenhum critério tem prova de teste.');
    if (sha(fs.readFileSync(c.spec, 'utf8')) !== c.spec_sha) falhas.push('A spec mudou durante a conferência.');
    // Arquivo novo fora do git (sobra de teste) não conta; arquivo seguido pelo git, ou da entrega, conta.
    const seguidos = git(RAIZ, 'diff', '--name-only', '-z', '--no-renames', c.base).split('\0').filter(f => f && f !== path.relative(RAIZ, fs.realpathSync(c.spec)));
    const extras = seguidos.filter(f => !c.arquivos.includes(f));
    if (extras.length || impressao(c.arquivos) !== c.impressao) falhas.push(`A entrega mudou durante a conferência; o que foi conferido não é o que ficou (${extras.join(', ') || 'conteúdo alterado'}).`);

    const veredito = falhas.length ? 'FAIL' : 'PASS';
    const manuais = c.acs.filter(id => matriz[id].resultado === 'NAO_AUTOMATIZADO').map(id => `${id}: ${matriz[id].motivo}`);
    fs.writeFileSync(ARQ.resultado, JSON.stringify({ veredito, falhas, manuais, em: new Date().toISOString(), base: c.base, impressao: c.impressao }, null, 2));
    fs.writeFileSync(ARQ.relatorio, `# Conferência: ${veredito}\n${falhas.length ? `\n## O que corrigir\n\n${falhas.map(f => `- ${f}`).join('\n')}\n` : ''}\n## Critérios\n\n${c.acs.map(id => `- ${id}: ${matriz[id].resultado}${matriz[id].testes?.length ? ` (${matriz[id].testes.join('; ')})` : ''}`).join('\n')}\n${manuais.length ? `\n## Validar à mão\n\n${manuais.map(f => `- ${f}`).join('\n')}\n` : ''}`);
    sair(falhas.length ? 1 : 0, `${veredito}${falhas.length ? `\n- ${falhas.join('\n- ')}` : ''}\nRelatório em .espectro/relatorio.md`);
}

const [cmd, ...resto] = process.argv.slice(2);
if (cmd === 'abrir' && resto.length <= 1) abrir(resto[0]);
else if (cmd === 'fechar' && resto.every(a => /^--falha=\s*\S/.test(a))) fechar(resto.map(a => a.slice(8).trim()));
else sair(2, 'Uso: conferencia.js abrir [spec] | fechar [--falha="…"]. Nada foi gravado.');
