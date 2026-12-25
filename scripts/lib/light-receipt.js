'use strict';
// Recibo da Run Leve (F2.10, AC-07): a descrição do PR, montada do estado e da matriz conferida.
// Puro, sem LLM. O que não se sabe aparece como não sabido, nunca como zero ou como aprovado.
const acceptance = require('./acceptance-evidence');
const specVersion = require('./spec-version');

const cell = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
// O texto é da sessão e vai para fora: valor de variável, senha e token saem, mesmo os que o sanitizador
// (que só conhece os segredos do ambiente) não reconhece.
const SECRET = '(?:token|secret|senha|passw(?:or)?d|pwd|credential|(?:api|access|private|secret)[_-]?key|authorization)';
const VALUE = `("[^"]*"|'[^']*'|[^\\s"'\`]+)`;
const mask = s => String(s ?? '')
    .replace(/(:\/\/)[^/\s@]+@/g, '$1[oculto]@')
    .replace(/\b(bearer|basic)\s+[\w.~+/=-]+/gi, '$1 [oculto]')
    .replace(new RegExp(`(${SECRET}[\\w-]*["']?\\s*[=:]\\s*)(?!(?:bearer|basic) \\[)${VALUE}`, 'gi'), '$1[oculto]')
    .replace(new RegExp(`(--?[\\w-]*${SECRET}[\\w-]*\\s+)${VALUE}`, 'gi'), '$1[oculto]')
    .replace(/(\s-u\s*|\s--user[\s=]+)[^\s:]+:\S+/g, '$1[oculto]')
    .replace(/(\bmysql\w*\b.*?\s-p)[^\s"']+/g, '$1[oculto]')
    .replace(/\b(\w*_(?:PASS|PAT|KEY|PWD)=)("[^"]*"|'[^']*'|[^\s"'`]+)/gi, '$1[oculto]')
    .replace(/\b(?:(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_\w{8,}|github_pat_\w+|glpat-[\w-]+|xox[a-z]-[\w-]+|sk-[\w-]{16,})/g, '[oculto]');
const money = v => `US$ ${v.toFixed(2).replace('.', ',')}`;

/** Custo das sessões. Nó sem preço deixa o total desconhecido, mesmo que os outros tenham preço. */
function costText(ct) {
    const nodes = Object.entries(ct?.nodes || {}).filter(([, n]) => (n.runs || 0) > 0);
    if (!nodes.length) return 'desconhecido (nenhuma sessão medida)';
    const useCli = nodes.every(([, n]) => typeof n.cli_cost_usd === 'number' && !n.runs_without_cli_cost);
    const usd = n => (useCli ? n.cli_cost_usd : n.cost_usd);
    const partial = n => !useCli && (n.runs_without_cost > 0 || n.runs_without_tokens > 0);
    const unpriced = nodes.filter(([, n]) => typeof usd(n) !== 'number' || partial(n)).map(([name]) => name);
    const sessions = nodes.reduce((s, [, n]) => s + n.runs, 0);
    if (unpriced.length) return `desconhecido (sem preço em ${unpriced.join(', ')}; ${sessions} sessões)`;
    return `${money(nodes.reduce((s, [, n]) => s + usd(n), 0))} em ${sessions} ${sessions === 1 ? 'sessão' : 'sessões'}`;
}

/** @param input {state, matrix: resultado de acceptance-evidence.checkMatrix} */
function buildReceipt({ state, matrix }) {
    const coverage = matrix?.data?.coverage || {};
    const ids = Object.keys(matrix?.results || {});
    const rows = ids.map(id => {
        const proof = (coverage[id]?.evidence || []).filter(e => e.result === 'PASS' && acceptance.TEST_TYPES.has(e.type))
            .map(e => `${mask(e.description)}${e.command ? ` (\`${mask(e.command)}\`)` : ''}`).join('; ');
        const verdict = matrix.results[id].verdict;
        return `| ${id} | ${verdict === 'NOT_AUTOMATED' ? 'não automatizado' : verdict} | ${cell(proof) || 'sem prova automática'} |`;
    });
    const manual = ids.filter(id => matrix.results[id].verdict === 'NOT_AUTOMATED')
        .map(id => `- ${id}: ${cell(mask(coverage[id]?.justification))}`);
    const rework = Number(state.retries?.verify) || 0;
    const q = state.light?.question;
    return [
        specVersion.prLine(state),
        '',
        '## Recibo da Run',
        '',
        '- Nível: Leve. Motivo: o diff não toca área de risco conhecida (regra sem IA, pelo caminho dos arquivos).',
        ...(state.light?.sensitive_term ? ['- **Atenção:** o ticket cita termo sensível (permissão, senha, token e afins). Confira no diff se ele muda permissão ou trata dado sensível.'] : []),
        `- Conferência: outra sessão, sem ver o relato da entrega${rework ? `; reprovou ${rework} vez antes de passar` : '; passou na primeira'}.`,
        `- Custo das sessões: ${costText(state.cost_tracking)}.`,
        ...(q ? [`- Pergunta feita à pessoa: ${cell(mask(q.text))}`] : []),
        ...(state.light?.message ? [`- Mensagem da pessoa antes do fechamento (o texto não muda o commit nem o PR): ${cell(mask(state.light.message))}`] : []),
        ...(state.light?.delivery?.ignored ? [`- Fora do PR, pelo .gitignore: ${state.light.delivery.ignored.map(f => `\`${cell(f)}\``).join(', ')}.`] : []),
        '',
        '| Critério | Resultado | Prova |',
        '| -- | -- | -- |',
        ...rows,
        '',
        '### Validação manual pendente',
        ...(manual.length ? manual : ['Nenhuma: todos os critérios têm prova automática.']),
        '',
    ].filter(l => l !== null).join('\n');
}

module.exports = { buildReceipt, costText };
