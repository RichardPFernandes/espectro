// Nível da Run (F2.10, parte 1), só com WATCHER_RUN_LEVEL=observe: classifica o ticket no
// despacho do implement e o diff no fim dele. Quem grava run_level no state.json é o
// watcher. Nada lê esse campo para decidir o caminho; com a flag desligada, estado e ledger
// ficam como antes. Best-effort: falha aqui deixa a Run sem nível e nunca derruba o custo.
const fs = require('fs');
const path = require('path');
const runLevel = require('./run-level');
const { changedFilesSince } = require('./ticket-diff');
const { readRegrasInvioláveis } = require('./spec-enricher');

// Vai no ledger do despacho (signal_ctx): só os códigos, nunca o texto do ticket.
function ticketPart(ticket, isRecusaQA) {
    try {
        if (runLevel.runLevelMode() === 'off') return {};
        const ticketText = typeof ticket.description === 'string' ? `${ticket.subject || ''}\n${ticket.description}` : null;
        return { run_level_ticket: runLevel.ticketReasons({ isRecusaQA, ticketText }) };
    } catch (e) {
        console.error(`[nivel] #${ticket?.id}: falha lendo o ticket (Run fica sem nível):`, e.message);
        return {};
    }
}

// Sem memory/project.yaml o projeto não declarou regra ([]); arquivo ilegível é null (Completo).
function readRegras(repoPath) {
    try {
        fs.accessSync(path.join(repoPath, 'memory', 'project.yaml'), fs.constants.R_OK);
    } catch (e) {
        return e.code === 'ENOENT' ? [] : null;
    }
    return readRegrasInvioláveis(repoPath);
}

/**
 * Campos do state.json: { run_level, run_level_reasons }, ou {} quando a Run fica sem nível
 * (flag desligada no despacho, sessão que saiu com erro, ou falha aqui).
 * @param input {run, state, outcome, repoPath, findMergeBase(worktree, base), hasSiblingWorktree()}
 */
function stateFields({ run, state, outcome = {}, repoPath, findMergeBase, hasSiblingWorktree }) {
    const ctx = run.signal_ctx;
    if (!ctx?.run_level_ticket || (outcome.exitCode !== undefined && outcome.exitCode !== 0)) return {};
    try {
        let changedFiles = null;
        try {
            // Repo irmão com worktree do ticket: o diff dele não é lido aqui, então o nível é Completo.
            const mergeBase = hasSiblingWorktree() ? null : findMergeBase(ctx.worktree_path, ctx.base);
            if (mergeBase) changedFiles = changedFilesSince(ctx.worktree_path, mergeBase);
        } catch { /* diff não lido: Completo */ }
        const qaRefused = state.qa_retry_count > 0 || (Array.isArray(state.qa_rejections) && state.qa_rejections.length > 0);
        const { level, reasons } = runLevel.decideRunLevel({
            ticket: [...ctx.run_level_ticket, ...(qaRefused ? [runLevel.REASONS.RECUSA_QA] : [])],
            diff: runLevel.diffReasons({ changedFiles, regras: readRegras(repoPath) }),
            previous: state.run_level ? { level: state.run_level, reasons: state.run_level_reasons } : null,
        });
        return { run_level: level, run_level_reasons: reasons };
    } catch (e) {
        console.error('[nivel] falha classificando (Run fica sem nível):', e.message);
        return {};
    }
}

module.exports = { ticketPart, stateFields };
