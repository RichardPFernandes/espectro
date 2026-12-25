'use strict';
// Comparação de aparência entre uma tela do código e a referência do canvas, sem navegador.
// Recebe as medidas das duas (scripts/comparar-telas.js) e devolve as diferenças, da referência para o
// código: texto e número do canvas são exemplo, então conta cor, tamanho, largura e vazio, nunca conteúdo.

const LIMITES = { canal: 8, corMinima: 0.01, letraMinima: 0.05, letraPx: 0.25, largura: 0.10, vazio: 0.15 };
const COM_VAZIO = ['miolo', 'lateral'];
// Folga de conta com ponto flutuante: 15,000000001 pontos ainda são 15.
const FOLGA = 1e-9;

const rgb = c => `rgb(${c.join(', ')})`;
const pct = v => `${(v * 100).toFixed(1).replace('.', ',')}%`;
const px = v => `${String(Math.round(v * 100) / 100).replace('.', ',')} px`;
const perto = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= LIMITES.canal);
const total = lista => lista.reduce((a, x) => a + x.n, 0) || 1;

// Medidas: { partes: { <parte>: { largura, fundo: [r,g,b], cores: [{ cor: [r,g,b], n }], letras: [{ px, n }], vazio } } }
function comparar(canvas, codigo) {
    const out = [];
    for (const [parte, a] of Object.entries(canvas.partes)) {
        const b = codigo.partes[parte];
        const add = (medida, x, y) => out.push({ parte, medida, canvas: x, codigo: y });
        if (!b) { add('presença', 'existe', 'não existe'); continue; }
        if (!perto(a.fundo, b.fundo)) add('fundo', rgb(a.fundo), rgb(b.fundo));
        const ta = total(a.cores), tb = total(b.cores);
        const usadas = b.cores.filter(x => x.n / tb >= LIMITES.corMinima);
        for (const { cor, n } of a.cores) {
            if (n / ta < LIMITES.corMinima || usadas.some(x => perto(cor, x.cor))) continue;
            const rara = b.cores.filter(x => perto(cor, x.cor)).reduce((s, x) => s + x.n, 0);
            add('cor de texto', `${rgb(cor)} em ${pct(n / ta)} do texto`, rara ? `só ${pct(rara / tb)}` : 'não aparece');
        }
        const la = total(a.letras);
        for (const { px: tam, n } of a.letras) {
            if (n / la < LIMITES.letraMinima || b.letras.some(x => Math.abs(x.px - tam) <= LIMITES.letraPx)) continue;
            add('tamanho de letra', `${px(tam)} em ${pct(n / la)} do texto`, `não aparece (tem ${b.letras.map(x => px(x.px)).join(', ') || 'nenhum texto'})`);
        }
        if (Math.abs(b.largura - a.largura) > a.largura * LIMITES.largura + FOLGA) add('largura', px(a.largura), px(b.largura));
        if (COM_VAZIO.includes(parte) && b.vazio - a.vazio > LIMITES.vazio + FOLGA) add('espaço vazio', pct(a.vazio), pct(b.vazio));
    }
    return out;
}

const MEDIDAS = ['presença', 'fundo', 'cor de texto', 'tamanho de letra', 'largura', 'espaço vazio'];

// Lista de exceções: { tela, parte, medida, motivo } e, para valer só para um valor, `canvas` (o começo
// do valor no canvas, como "rgb(76, 183, 130)"). Devolve o primeiro erro ou null.
function erroNasExcecoes(lista, telas) {
    if (!Array.isArray(lista)) return 'o arquivo precisa ser uma lista';
    for (const [i, e] of lista.entries()) {
        const onde = `exceção ${i + 1}`;
        for (const campo of ['tela', 'parte', 'medida', 'motivo']) {
            if (typeof e?.[campo] !== 'string' || !e[campo].trim()) return `${onde}: falta ${campo}`;
        }
        if (!telas.includes(e.tela)) return `${onde}: tela "${e.tela}" não existe (use ${telas.join(', ')})`;
        if (!MEDIDAS.includes(e.medida)) return `${onde}: medida "${e.medida}" não existe (use ${MEDIDAS.join(', ')})`;
        if ('canvas' in e && (typeof e.canvas !== 'string' || !e.canvas.trim())) return `${onde}: "canvas" vazio`;
    }
    return null;
}

// Separa o que é defeito do que ficou de fora de propósito, e acha a exceção que não serve mais.
function aplicarExcecoes(tela, diferencas, lista) {
    const minhas = lista.filter(e => e.tela === tela);
    const vale = (e, d) => e.parte === d.parte && e.medida === d.medida && (!e.canvas || d.canvas.startsWith(e.canvas));
    const abertas = [], deFora = [];
    for (const d of diferencas) {
        const e = minhas.find(x => vale(x, d));
        if (e) deFora.push({ ...d, motivo: e.motivo }); else abertas.push(d);
    }
    return { abertas, deFora, sobrando: minhas.filter(e => !diferencas.some(d => vale(e, d))) };
}

module.exports = { comparar, aplicarExcecoes, erroNasExcecoes, LIMITES };
