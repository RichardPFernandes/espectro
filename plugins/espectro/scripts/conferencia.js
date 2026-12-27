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
const { criterios, criteriosSoltos } = require('./criterios');
const { aprovacao, podeMexer, mexeNoBanco, esquecer } = require('./modelo');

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
    // Sem remoto: a branch principal local, se a entrega já foi commitada em outra branch.
    const head = tenta(() => git(RAIZ, 'rev-parse', 'HEAD').trim()) || sair(2, 'O repositório ainda não tem commit: não há com o que comparar.');
    for (const ref of ['refs/heads/main', 'refs/heads/master']) {
        const base = tenta(() => git(RAIZ, 'merge-base', 'HEAD', ref).trim());
        if (base && base !== head) return base;
    }
    return head;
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

/** Arquivos da entrega que mudam tabela, coluna, relação ou índice. */
const mudamOBanco = (base, arquivos) => arquivos.filter(f => podeMexer(f) && mexeNoBanco(f,
    tenta(() => git(RAIZ, 'show', `${base}:${f}`)), tenta(() => fs.readFileSync(path.join(RAIZ, f), 'utf8'))));

function abrir(arg) {
    const abs = path.resolve(arg || path.join(RAIZ, 'SPEC.md'));
    if (!fs.existsSync(abs)) sair(2, `Spec não encontrada: ${abs}`);
    const texto = fs.readFileSync(abs, 'utf8');
    const acs = criterios(texto);
    if (!acs.length) sair(2, 'A spec não tem critério numerado, em item de lista (- AC-01: …). Sem isso não há o que conferir.');
    // Critério escrito de outra forma não pode sumir calado: a entrega passaria sem ele.
    const soltos = criteriosSoltos(texto);
    if (soltos.length) sair(2, `A spec cita ${soltos.join(', ')}, que não está escrito como critério (- AC-01: …). Acerte a forma, ou tire a citação se for de outra tarefa.`);
    const spec = path.relative(RAIZ, fs.realpathSync(abs));
    const base = baseDaEntrega();
    const arquivos = arquivosDaEntrega(base, spec);
    if (!arquivos.length) sair(2, `Nada mudou desde ${base.slice(0, 10)}: não há entrega para conferir.`);
    // Mudança no banco só passa com o modelo que a pessoa aprovou, ou dispensou (/espectro:modelar).
    const modelo = aprovacao(abs);
    const banco = mudamOBanco(base, arquivos);
    if (banco.length && !['aprovado', 'dispensado'].includes(modelo.estado)) sair(2, `A entrega muda o banco (${banco.join(', ')}) e ${modelo.estado === 'mudou' ? 'o modelo de dados mudou depois da aprovação' : 'a spec não tem modelo de dados aprovado'}. Rode /espectro:modelar.`);
    // Só apaga a pasta que ele mesmo criou.
    if (spec.startsWith('.espectro/')) sair(2, 'A spec está em .espectro/, que a conferência limpa ao abrir. Ponha em outro lugar.');
    if (fs.existsSync(PASTA) && !fs.existsSync(ARQ.conferencia)) sair(2, 'Já existe uma .espectro/ que não é de uma conferência. Mova o conteúdo dela antes.');
    for (const arq of Object.values(ARQ)) fs.rmSync(arq, { recursive: true, force: true });
    fs.mkdirSync(ARQ.relatorios, { recursive: true });
    fs.writeFileSync(path.join(PASTA, '.gitignore'), '*\n');
    fs.writeFileSync(ARQ.conferencia, JSON.stringify({ aberta_em: new Date().toISOString(), spec: abs, spec_sha: sha(texto), acs, base, arquivos, impressao: impressao(arquivos) }, null, 2));
    const novos = new Set(git(RAIZ, 'ls-files', '-o', '--exclude-standard', '-z').split('\0'));
    console.log(`Critérios: ${acs.join(', ')}\nComparar com: git diff ${base}\nArquivos da entrega:\n${arquivos.map(f => `  ${f}${novos.has(f) ? ' (novo)' : ''}`).join('\n')}`);
    if (modelo.estado === 'aprovado') console.log(`Modelo de dados aprovado: ${modelo.modelo}\nConfira tabela, coluna, tipo, nulo, relação e índice contra ele. O que falta e o que sobra é restrição quebrada.`);
    if (banco.length && modelo.estado === 'dispensado') console.log(`Modelo de dados dispensado: ${modelo.motivo}`);
    if (tenta(() => git(RAIZ, 'diff', '--name-only', base, '--', spec).trim())) console.log('ATENÇÃO: a spec também mudou desde esse commit. Confira se algum critério foi afrouxado.');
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
/** Falhas que o relatório conta e não diz de quem são: no node, o teste pai que falha com subteste passando. */
function falhasSemNome(xml, casos) {
    const contadas = [...xml.matchAll(/^\s*<!-- (?:fail|cancelled) (\d+) -->\s*$/gm)].reduce((n, m) => n + Number(m[1]), 0);
    return Math.max(0, contadas - casos.filter(x => x.saida === 'FAIL').length);
}
const inteiro = xml => /(<\/testsuites?>|<testsuites?\b[^>]*\/>)\s*(<!--[\s\S]*?-->\s*)*$/.test(xml);
const casa = (c, alvo) => c.nome === alvo || (alvo.includes('#') && (() => {
    const [cls, ...resto] = alvo.split('#'); const nome = resto.join('#');
    return (c.classe === cls || c.classe.split('.').pop() === cls) && (c.nome === nome || c.nome.startsWith(`${nome}(`) || c.nome.startsWith(`${nome}[`));
})());

function fechar(rejeicoes) {
    if (!fs.existsSync(ARQ.conferencia)) sair(2, 'Conferência não aberta: rode `abrir` antes.');
    if (fs.existsSync(ARQ.resultado)) sair(2, 'Esta conferência já foi fechada.');
    const c = JSON.parse(fs.readFileSync(ARQ.conferencia, 'utf8'));
    const forma = []; const falhas = rejeicoes.map(r => `Reprovado: ${r}`);
    // Quem corrige a forma roda `fechar` de novo: a rejeição não pode se perder no caminho.
    const repetir = rejeicoes.length ? `\nAo rodar de novo, repita: ${rejeicoes.map(x => `--falha="${x}"`).join(' ')}` : '';
    const bruta = tenta(() => fs.readFileSync(ARQ.matriz, 'utf8')) || '';
    const matriz = tenta(() => JSON.parse(bruta));
    if (!matriz || typeof matriz !== 'object' || Array.isArray(matriz)) sair(3, 'FORMA: .espectro/matriz.json não existe ou não é um objeto JSON.' + repetir);
    const chaves = [...bruta.matchAll(/"(AC-\d+)"\s*:/g)].map(m => m[1]);
    for (const id of new Set(chaves.filter((id, i) => chaves.indexOf(id) !== i))) forma.push(`${id} aparece mais de uma vez na matriz`);
    const casos = [];
    for (const f of fs.readdirSync(ARQ.relatorios, { recursive: true }).sort()) {
        const abs = path.join(ARQ.relatorios, f);
        if (!fs.statSync(abs).isFile()) continue;
        if (!/\.xml$/i.test(f)) { forma.push(`relatorios/${f} não é .xml e não seria lido: grave em JUnit XML ou tire dali`); continue; }
        const xml = fs.readFileSync(abs, 'utf8');
        if (!inteiro(xml)) { forma.push(`relatorios/${f} está incompleto: rode o teste de novo`); continue; }
        const lidos = lerJUnit(xml);
        casos.push(...lidos);
        const semNome = falhasSemNome(xml, lidos);
        if (semNome) falhas.push(`relatorios/${f} conta ${semNome} falha(s) sem dizer o teste (no node, um teste pai que falhou).`);
    }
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
    if (forma.length) sair(3, `FORMA:\n- ${forma.join('\n- ')}${repetir}`);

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
    if (!falhas.length) esquecer(RAIZ, c.spec);
    sair(falhas.length ? 1 : 0, `${veredito}${falhas.length ? `\n- ${falhas.join('\n- ')}` : ''}\nRelatório em .espectro/relatorio.md`);
}

const [cmd, ...resto] = process.argv.slice(2);
if (cmd === 'abrir' && resto.length <= 1) abrir(resto[0]);
else if (cmd === 'fechar' && resto.every(a => /^--falha=\s*\S/.test(a))) fechar(resto.map(a => a.slice(8).trim()));
else sair(2, 'Uso: conferencia.js abrir [spec] | fechar [--falha="…"]. Nada foi gravado.');
