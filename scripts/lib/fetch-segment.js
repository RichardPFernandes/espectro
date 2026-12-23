'use strict';
// Despacho do ticket novo: comandos e nota do segmento fetch_ticket + plan, ou, na Run Leve
// (F2.10), fetch_ticket + entrega. Texto puro; quem decide o segmento e despacha é o watcher.
const specValidator = require('./spec-validator');

// Pendências de uma spec aceita viram avisos do context.md (erros + recomendações).
function acceptedAsWarnings(result) {
    return { valid: true, errors: [], warnings: [...(result.errors || []), ...(result.warnings || [])] };
}

function planOnlyNote({ id, prismaRoot }) {
    return (
        'Ao terminar o /plan, o handoff.md já deve estar escrito (é o último passo do próprio comando /plan). ' +
        `Assim que o /fetch-ticket terminar de escrever memory/spec/${id}-spec.md — antes do /plan, e independente ` +
        'do resultado do spec-validator abaixo —, rode `node ' + prismaRoot + '/scripts/lib/spec-enricher.js ' +
        `memory/spec/${id}-spec.md <task-id que acabou de gerar>\`: acrescenta (só APPEND, idempotente) uma seção ` +
        '"## Contexto Histórico" com o que memory/knowledge-graph.json e memory/patterns.md já sabem sobre os ' +
        'arquivos citados na spec (regra inviolável, retrabalho anterior, padrões conhecidos). É best-effort — ' +
        'sempre sai 0, nunca bloqueia o ciclo, não precisa conferir o resultado antes de seguir. '
    );
}

/** @param input {id, light, base, prismaRoot, specCheck: resultado de runTicketSpecGate} */
function fetchSegment({ id, light, specCheck, base, prismaRoot }) {
    const next = light ? '/implement-leve' : '/plan';
    const extraNote = (light ? `Run Leve: base do diff origin/${base}. ` : planOnlyNote({ id, prismaRoot })) +
        (specCheck.approvedRepair
            ? `O watcher já gravou ${specCheck.approvedRepair.specRel} com a descrição do ticket + as seções ` +
              `${specCheck.approvedRepair.merged.join(', ')} sugeridas por IA e APROVADAS no Redmine por ` +
              `${specCheck.approvedRepair.by}. No passo 5 do /fetch-ticket, ao reorganizar esse arquivo no formato do ` +
              'template, preserve literalmente o conteúdo dessas seções aprovadas (não resuma nem reescreva). '
            : '') +
        (specCheck.completedBy
            ? `A descrição do ticket está incompleta, mas a spec foi COMPLETADA num comentário (${specCheck.completedBy}) ` +
              'em resposta ao pedido do watcher — use esse comentário como fonte de Problema/Solução/Critérios de Aceite ' +
              'ao gravar memory/spec/ (além da descrição). '
            : '') +
        (specCheck.accepted
            ? 'A spec deste ticket está incompleta mas foi ACEITA pelo usuário assim mesmo — não pare por causa ' +
              'do spec-validator e não invente conteúdo pras seções que faltam. '
            : `Entre o /fetch-ticket e o ${next}, rode \`node ${prismaRoot}/scripts/lib/spec-validator.js memory/spec/${id}-spec.md\`: ` +
              `se sair com código 1, NÃO rode o ${next} — grave status="spec-invalid" no state.json da task e pare (o ` +
              'orquestrador pede aceite no Redmine no próximo tick; nunca "conserte" a spec inventando conteúdo). ') +
        (!light && (specCheck.accepted || specCheck.result.warnings.length)
            ? 'Inclua no context.md, literalmente, este bloco de avisos:\n' +
              specValidator.formatContextWarnings(
                  specCheck.accepted ? acceptedAsWarnings(specCheck.result) : specCheck.result,
                  { sourceLabel: specCheck.sourceLabel, accepted: specCheck.accepted }) + '\n'
            : '');
    return { commands: [`/fetch-ticket ${id}`, `${next} (use o task-id que acabou de gerar)`], extraNote };
}

module.exports = { fetchSegment, acceptedAsWarnings };
