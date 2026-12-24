#!/usr/bin/env node
'use strict';
// A parte da `planejar` que não pede julgamento: lê o desenho exportado e confere se o ticket fala de
// todas as partes dele, em forma que a `conferir` aceita.
//   node ticket.js desenho <arquivo.html>
//   node ticket.js conferir <TICKET.md>
// Saída: 0 = ok, 1 = ticket a corrigir, 2 = uso ou arquivo que falta. Não grava nada.
const fs = require('fs');
const path = require('path');
const { semComentario, criterios, criteriosSoltos } = require('./criterios');

const sair = (codigo, texto) => { (codigo ? console.error : console.log)(texto); process.exit(codigo); };
const SEM_FIM = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ehArquivo = f => !!fs.statSync(f, { throwIfNoEntry: false })?.isFile();
const semEscape = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const atributo = (tag, nome) => { const m = new RegExp(`\\s${nome}=(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? semEscape(m[1] ?? m[2]) : ''; };

/** Partes do desenho (`data-parte`) com os textos de cada uma; cada texto fica na parte mais de dentro. */
function partesDoDesenho(html) {
    const limpo = html.replace(/<!--[\s\S]*?-->|<![^>]*>/g, '').replace(/<svg\b[^>]*\/>/gi, '').replace(/<(style|script|svg|title)\b[\s\S]*?<\/\1>/gi, '');
    const partes = new Map(); const pilha = []; let total = 0;
    const anota = texto => {
        const t = semEscape(texto).replace(/\s+/g, ' ').trim();
        if (!t) return;
        const parte = pilha.findLast(p => p.parte)?.parte || '(fora das partes)';
        if (!partes.has(parte)) partes.set(parte, []);
        partes.get(parte).push(t); total++;
    };
    for (const m of limpo.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g)) {
        const [, fecha, tag, attrs, texto] = m;
        if (texto !== undefined) { anota(texto); continue; }
        const nome = tag.toLowerCase();
        if (fecha) {
            const i = pilha.findLastIndex(p => p.nome === nome);
            if (i < 0) continue;
            // Botão só com ícone não tem texto: o nome dele está no aria-label ou no title.
            const { rotulo, textos } = pilha[i];
            if (rotulo && textos === total) anota(`[botão: ${rotulo}]`);
            pilha.length = i; continue;
        }
        const parte = atributo(attrs, 'data-parte');
        if (parte && !partes.has(parte)) partes.set(parte, []);
        if (atributo(attrs, 'placeholder')) anota(`[campo: ${atributo(attrs, 'placeholder')}]`);
        if (!SEM_FIM.has(nome) && !attrs.endsWith('/')) pilha.push({ nome, parte, textos: total, rotulo: /^(a|button)$/.test(nome) && (atributo(attrs, 'aria-label') || atributo(attrs, 'title')) });
    }
    return partes;
}

/** Versão do canvas gravada junto do desenho. `null`: não há origem.json. */
function versaoDoDesenho(html) {
    const arq = path.join(path.dirname(html), 'origem.json');
    if (!fs.existsSync(arq)) return null;
    let dado; try { dado = JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return sair(2, `${arq} não é um JSON válido.`); }
    return dado?.versao ? String(dado.versao) : sair(2, `${arq} não diz a versão do canvas (campo "versao").`);
}

function desenho(arg) {
    if (!/\.html?$/i.test(arg) || !ehArquivo(arg)) sair(2, `Desenho não encontrado, ou não é .html: ${arg}`);
    const partes = partesDoDesenho(fs.readFileSync(arg, 'utf8'));
    const nomes = [...partes.keys()].filter(p => p !== '(fora das partes)');
    console.log(`Versão do canvas: ${versaoDoDesenho(arg) || 'sem origem.json'}`);
    console.log(nomes.length ? `Partes: ${nomes.join(', ')}` : 'O desenho não marca partes (data-parte): divida você, pela imagem.');
    for (const [parte, textos] of partes) console.log(`\n## ${parte}\n${textos.join(' | ') || '(sem texto)'}`);
}

const CRITERIO = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?[*_`]*(AC-\d+)[*_`]*\s*[:—–-](.*)$/gm;
const TITULOS = { criterios: 'Critérios de Aceite', partes: 'Do desenho para o código', falta: 'O que ainda não é gravado' };
function secao(texto, titulo) {
    const linhas = texto.split('\n');
    const i = linhas.findIndex(l => /^##\s/.test(l) && l.replace(/^##\s+/, '').trim() === titulo);
    if (i < 0) return null;
    const fim = linhas.findIndex((l, j) => j > i && /^##?\s/.test(l));
    return linhas.slice(i + 1, fim < 0 ? undefined : fim).join('\n').trim();
}
/** Linhas de dados da primeira tabela Markdown, sem cabeçalho nem a linha de traços. */
function tabela(texto) {
    const todas = texto.split('\n').map(l => l.trim());
    const i = todas.findIndex(l => l.startsWith('|'));
    const fim = todas.findIndex((l, j) => j > i && !l.startsWith('|'));
    const linhas = (i < 0 ? [] : todas.slice(i, fim < 0 ? undefined : fim))
        .map(l => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim()));
    return linhas.length > 2 ? linhas.slice(2) : [];
}

/** Links do Markdown para arquivo, com `<…>` e título opcionais. */
function linksLocais(texto) {
    return [...texto.matchAll(/(!?)\[[^\]]*\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+["'][^\n]*?["'])?\s*\)/g)].map(m => {
        const cru = m[2] ?? m[3];
        let alvo = cru; try { alvo = decodeURI(cru); } catch { /* % solto: vale o texto como está */ }
        return { imagem: !!m[1], alvo };
    }).filter(l => !/^(\w+:|#)/.test(l.alvo));
}

function conferir(arg) {
    if (!ehArquivo(arg)) sair(2, `Ticket não encontrado: ${arg}`);
    const texto = semComentario(fs.readFileSync(arg, 'utf8'));
    const erros = [];
    const acs = criterios(texto);
    if (!acs.length) erros.push('nenhum critério em item de lista (- AC-01: …)');
    const soltos = criteriosSoltos(texto);
    if (soltos.length) erros.push(`cita ${soltos.join(', ')}, que não é critério deste ticket: a conferência recusaria. Se é texto do desenho, escreva de outro jeito`);

    const repetidos = [...texto.matchAll(CRITERIO)].map(m => m[1]).filter((id, i, l) => l.indexOf(id) !== i);
    if (repetidos.length) erros.push(`${[...new Set(repetidos)].join(', ')} aparece como critério mais de uma vez`);
    const naSecao = criterios(secao(texto, TITULOS.criterios) || '');
    const fora = acs.filter(id => !naSecao.includes(id));
    if (fora.length) erros.push(`${fora.join(', ')} está escrito como critério fora de "## ${TITULOS.criterios}"`);
    for (const m of texto.matchAll(CRITERIO)) if (!m[2].replace(/[*_`\s]/g, '')) erros.push(`${m[1]} está sem texto`);
    if (/<[^<>\n]*(…|motivo|o que falta e onde|o que não pode mudar|arquivo ou rota|data-parte|versão do canvas)[^<>\n]*>|<tela>/.test(texto)) erros.push('sobrou texto do modelo, entre < e >');

    const links = linksLocais(texto);
    const local = l => path.resolve(path.dirname(arg), l.alvo);
    // O desenho é o .html que está ao lado de uma imagem do ticket; link para o código do projeto não entra aqui.
    const imagens = links.filter(l => l.imagem);
    for (const l of imagens) if (!ehArquivo(local(l))) erros.push(`o arquivo ${l.alvo} não existe`);
    if (!imagens.length) erros.push('falta a imagem do desenho: ![Desenho](referencia/<tela>.png)');
    const pastas = new Set(imagens.map(l => path.dirname(local(l))));
    const desenhos = links.filter(l => !l.imagem && /\.html?$/i.test(l.alvo) && pastas.has(path.dirname(local(l))));
    if (!desenhos.length) erros.push('falta o link do desenho, na mesma pasta da imagem: [<tela>](referencia/<tela>.html)');

    const mapa = secao(texto, TITULOS.partes);
    const linhas = mapa === null ? [] : tabela(mapa);
    if (!linhas.length) erros.push(`falta a tabela em "## ${TITULOS.partes}"`);
    for (const l of linhas) {
        if (l.length < 4 || l.some(c => !c)) { erros.push(`parte ${l[0] || 'sem nome'}: tem coluna vazia`); continue; }
        const destino = l.at(-1);
        const citados = destino.match(/\bAC-\d+\b/g);
        if (!citados && !/^fora:\s*\S/i.test(destino)) erros.push(`parte ${l[0]}: a última coluna diz o critério (AC-01) ou "fora: <motivo>"`);
    }
    const nomes = new Set(linhas.map(l => l[0].replace(/[`*]/g, '').trim()));
    for (const l of desenhos) {
        if (!ehArquivo(local(l))) { erros.push(`o arquivo ${l.alvo} não existe`); continue; }
        if (!imagens.some(i => path.parse(local(i)).name === path.parse(local(l)).name)) erros.push(`a imagem não é a do desenho ${l.alvo}: use o .png de mesmo nome`);
        const faltam = [...partesDoDesenho(fs.readFileSync(local(l), 'utf8')).keys()].filter(p => p !== '(fora das partes)' && !nomes.has(p));
        if (faltam.length) erros.push(`partes do desenho sem linha própria na tabela: ${faltam.join(', ')}. Uma linha por parte, só com o nome na primeira coluna`);
        const versao = versaoDoDesenho(local(l));
        if (!versao) erros.push(`falta o origem.json ao lado de ${l.alvo}: sem ele não se sabe qual versão foi aprovada`);
        else if (!texto.split(/[^\w.-]+/).some(p => p.replace(/\.$/, '') === versao)) erros.push(`o ticket não diz a versão do canvas do desenho (${versao})`);
    }

    const falta = secao(texto, TITULOS.falta);
    const lacunas = falta === null ? [] : tabela(falta);
    if (!lacunas.length && !/^[*_]*Nada[*_]*\s*[:,(—–-][*_]*\s*\S/.test(falta || '')) erros.push(`falta a lista em "## ${TITULOS.falta}"; se tudo já é gravado, escreva "Nada: <o que você verificou>"`);
    for (const l of lacunas) if (l.length < 3 || l.some(c => !c)) erros.push(`"${l[0] || 'linha sem nome'}", em "${TITULOS.falta}", tem coluna vazia`);

    if (erros.length) sair(1, `A corrigir no ticket:\n- ${erros.join('\n- ')}`);
    console.log(`Ticket em ordem: ${acs.length} critérios, ${linhas.length} partes do desenho, ${lacunas.length} dado(s) que ainda não são gravados.`);
}

const [cmd, arg, ...resto] = process.argv.slice(2);
if (cmd === 'desenho' && arg && !resto.length) desenho(arg);
else if (cmd === 'conferir' && arg && !resto.length) conferir(arg);
else sair(2, 'Uso: ticket.js desenho <arquivo.html> | conferir <TICKET.md>');
