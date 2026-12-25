'use strict';
// Run Leve (F2.10, parte 2), lado do watcher: escolhe o caminho no ticket novo e, a cada nó de
// uma Run Leve, decide sem LLM se ela continua leve, qual comando roda e quando fecha.
// Só com WATCHER_RUN_LEVEL=on; desligada, toda função aqui devolve null e nada é gravado.
// Os passos de estado estão em light-run.js e o fechamento em light-close.js.

const runLevel = require('./lib/run-level');
const observe = require('./lib/run-level-observe');
const lightRun = require('./light-run');
const { messageHash } = require('./lib/human-input-intent');
const { closeLightRun } = require('./light-close');

function mode() {
    try { return runLevel.runLevelMode(); } catch (e) {
        console.error(`[nivel] ${e.message}: segue como desligada.`);
        return 'off';
    }
}

/** Ticket novo: o segmento é fetch_ticket + entrega leve? */
function startsLight(ticket, isRecusaQA, gate, hasSiblingWorktree = () => false) {
    // Com worktree de repo irmão o diff inteiro não é lido: sairia Completo depois da entrega paga.
    return mode() === 'on' && !hasSiblingWorktree() && observe.ticketReasonsOf(ticket, isRecusaQA, gate).length === 0;
}

/** Marca de recusa de QA no gate file, gravada antes de a sessão tirar o ticket desse status. */
function gateFields(isRecusaQA) {
    return isRecusaQA && mode() !== 'off' ? { run_level_qa: true } : {};
}

const isTest = f => /(^|\/)(tests?|__tests__|spec)\//i.test(f) || /([._-](test|spec)\.\w+|Tests?\.\w+)$/.test(f);

function deliveryNote(state, base) {
    const failure = state.light.last_failure;
    return `Run Leve: base do diff origin/${base}. ` +
        (failure ? `A conferência reprovou a entrega anterior; o código dela está no worktree. Corrija só isto:\n- ${failure.reasons.join('\n- ')}\n` : '') +
        (state.light.question ? `${lightRun.answerNote(state)}. Não pergunte de novo. ` : '');
}

// Só a spec, o diff e o caminho dos testes: nada do que a entrega relatou.
function conferenceNote({ specPath, delivery, sensitiveTerm = false }) {
    const tests = delivery.files.filter(isTest);
    return `Conferência da Run Leve. Spec: ${specPath}. Diff: compare o worktree com ${delivery.merge_base} ` +
        `(${delivery.files.length} arquivo(s): ${delivery.files.join(', ')}). ` +
        `Testes no diff: ${tests.length ? tests.join(', ') : 'nenhum'}. ` +
        (delivery.ignored ? `Ficam fora do commit, pelo .gitignore: ${delivery.ignored.join(', ')}. Se a entrega ou um teste depende de um deles, reprove com --fail. ` : '') +
        (sensitiveTerm ? 'O ticket cita termo sensível (permissão, senha, token e afins). Confira com cuidado extra o que o diff muda em permissão, segredo e dado pessoal: o que o ticket pediu não reprova por isso; o que passa do pedido ou está errado, sim, com --fail. ' : '');
}

/**
 * Um passo da Run no caminho leve. Devolve null quando o despacho é o de sempre.
 * @returns {Promise<null | {result: object} | {node, commands, note} | {note}>}
 *   result = o tick termina aqui; commands = comando do nó; só note = nota para o /plan que assume.
 */
async function lightStep({ ticket, taskId, state, dir, worktreePath, base, isRecusaQA, gate = null, repoPath, writeState, findMergeBase, hasSiblingWorktree, humanInput, closeDeps }) {
    const at = new Date().toISOString();
    const save = () => writeState(dir, state, 'light_run');
    const flag = mode();
    if (!state.light) {
        // Run que parou no /fetch-ticket (spec aguardando aceite, sessão que caiu) e segue agora.
        if (flag !== 'on' || !lightRun.canStart(state) || hasSiblingWorktree() || observe.qaRefusedBefore(state)
            || observe.ticketReasonsOf(ticket, isRecusaQA, gate).length) return null;
        const started = lightRun.startLight(state, { root: worktreePath, taskId, now: at });
        save();
        if (!started.ok) return null;
        console.log(`Task ${taskId}: Run Leve, entrega e conferência em duas sessões.`);
    }
    if (!lightRun.isLight(state)) {
        return state.node === 'plan' ? { note: ' Esta Run começou Leve e virou Completa' +
            ` (${(state.run_level_reasons || []).join(', ')}). O diff da entrega leve está no worktree e fica: planeje sobre ele, sem desfazer. Se o context.md trouxer recusa de QA, ela é o critério principal. ` } : null;
    }

    const leave = reasons => {
        lightRun.leaveLight(state, reasons, at);
        save();
        console.warn(`Task ${taskId}: Run Leve virou Completa (${state.run_level_reasons.join(', ')}); vai ao plan com o diff preservado.`);
        return { result: { action: 'skip', reason: 'run_level_completo', taskId, node: 'plan', reasons: state.run_level_reasons } };
    };
    if (flag !== 'on') return leave([runLevel.REASONS.FLAG]);
    if (!['implement', 'verify', 'commit'].includes(state.node)) return leave([runLevel.REASONS.FORA_DO_CAMINHO]);

    const ticketPart = [...observe.ticketReasonsOf(ticket, isRecusaQA, gate), ...(observe.qaRefusedBefore(state) ? [runLevel.REASONS.RECUSA_QA] : [])];
    const delivering = state.node === 'implement';
    const citesTerm = observe.citesTermOf(ticket);
    if (citesTerm) state.light.sensitive_term = true; // vai à conferência e ao recibo
    const diff = delivering ? { reasons: [] } : observe.readDiff({ worktreePath, citesTerm, base, repoPath, findMergeBase, hasSiblingWorktree });
    const { level, reasons } = runLevel.decideRunLevel({
        ticket: ticketPart, diff: diff.reasons, previous: { level: state.run_level, reasons: state.run_level_reasons },
    });
    if (level === runLevel.COMPLETO) return leave(reasons);

    if (delivering) return { node: 'implement', commands: [`/implement-leve ${taskId}`], note: deliveryNote(state, base) };
    if (state.node === 'verify') {
        state.light.delivery = lightRun.snapshotDelivery(worktreePath, diff.mergeBase, at, state.light.started_at);
        save();
        return { node: 'verify', commands: [`/verify-leve ${taskId}`], note: conferenceNote({ specPath: state.spec_path, delivery: state.light.delivery, sensitiveTerm: state.light.sensitive_term === true }) };
    }
    // Mensagem da pessoa antes do fechamento: nenhum agente a leria. A Run para, o watcher interpreta a
    // mensagem como a de qualquer Run parada, e só volta aqui se ela mandar seguir.
    const message = humanInput?.peek();
    if (message) {
        const last = (state.human_input_interpretations || []).at(-1);
        if (last?.action !== 'resume' || last.message_hash !== messageHash(message)) {
            const reason = 'Chegou uma mensagem sua antes do fechamento. O commit e o PR esperam. Responda se é para fechar como está ou para voltar à entrega, e o que mudar nela.';
            Object.assign(state, { status: 'blocked', blocked_reason: reason, updated_at: at });
            lightRun.note(state, 'commit', reason, at, 'watcher');
            save();
            return { result: { action: 'skip', reason: 'mensagem_antes_do_fechamento', status: 'blocked', taskId, node: 'commit' } };
        }
        humanInput.consume();
        state.light.message = message; // vai ao recibo
        save();
    }
    return { result: await closeLightRun({ ticket, taskId, state, dir, worktreePath, base, repoPath, save, ...closeDeps }) };
}

module.exports = { startsLight, gateFields, lightStep, conferenceNote, deliveryNote };
