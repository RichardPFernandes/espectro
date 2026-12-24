'use strict';
// Como o plugin lê os critérios de uma spec ou ticket. Um lugar só: o que a `planejar` aprova é o que a
// `conferir` vai aceitar.
const semComentario = texto => texto.replace(/<!--[\s\S]*?-->/g, '');
const criterios = texto => [...new Set([...semComentario(texto).matchAll(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?[*_`]*(AC-\d+)[*_`]*\s*[:—–-]/gm)].map(m => m[1]))];
/** Critério citado que não está escrito como critério: sumiria calado da conferência. */
function criteriosSoltos(texto) {
    const acs = criterios(texto);
    return [...new Set(semComentario(texto).match(/\bAC-\d+\b/g))].filter(id => !acs.includes(id));
}
module.exports = { semComentario, criterios, criteriosSoltos };
