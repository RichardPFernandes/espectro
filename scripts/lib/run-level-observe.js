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

// O /fetch-ticket tira o ticket de "Recusa QA" antes do implement; a origem é gravada no
// despacho em que ela ainda aparece e chega ao estado quando essa sessão fecha.
function qaPart(signalContext) {
    try {
        return signalContext?.isRecusaQA === true && runLevel.runLevelMode() !== 'off' ? { run_level_qa: true } : {};
    } catch { return {}; } // valor inválido da flag: ticketPart avisa no implement
}

// [] = o projeto não declarou regra (sem project.yaml, sem a chave, ou lista vazia escrita).
// null = há arquivo ou chave que não se conseguiu ler: Completo.
function readRegras(repoPath) {
    let text;
    try { text = fs.readFileSync(path.join(repoPath, 'memory', 'project.yaml'), 'utf8'); } catch (e) {
        return e.code === 'ENOENT' ? [] : null;
    }
    if (/[\0\uFFFD]/.test(text)) return null;
    const nfc = text.normalize('NFC');
    const key = /^\s*["']?regras_inviol[aá]veis["']?\s*:(.*)$/mi.exec(nfc);
    if (!key) return /regras_inviol/i.test(nfc) ? null : []; // citada em outra forma: não lida
    if (/^\s*\[\s*\]\s*(#.*)?$/.test(key[1])) return [];
    const regras = readRegrasInvioláveis(repoPath);
    return regras.length ? regras : null;
}

/**
 * Campos do state.json: { run_level, run_level_reasons }, ou {} quando a Run fica sem nível
 * (flag desligada no despacho, sessão que se sabe ter saído com erro, ou falha aqui).
 * Sem --follow o código de saída não é conhecido: vale o diff que a sessão deixou.
 * @param input {run, state, outcome, repoPath, findMergeBase(worktree, base), hasSiblingWorktree()}
 */
function stateFields({ run, state, outcome = {}, repoPath, findMergeBase, hasSiblingWorktree }) {
    const ctx = run.signal_ctx;
    const previous = state.run_level ? { level: state.run_level, reasons: state.run_level_reasons } : null;
    const fields = ({ level, reasons }) => ({ run_level: level, run_level_reasons: reasons });
    if (run.run_level_qa) return fields(runLevel.decideRunLevel({ ticket: [runLevel.REASONS.RECUSA_QA], diff: [], previous }));
    if (!ctx?.run_level_ticket || (outcome.exitCode !== undefined && outcome.exitCode !== 0)) return {};
    try {
        let changedFiles = null;
        try {
            // Repo irmão com worktree do ticket: o diff dele não é lido aqui, então o nível é Completo.
            const mergeBase = hasSiblingWorktree() ? null : findMergeBase(ctx.worktree_path, ctx.base);
            if (mergeBase) changedFiles = changedFilesSince(ctx.worktree_path, mergeBase);
        } catch { /* diff não lido: Completo */ }
        const qaRefused = state.qa_retry_count > 0 || (Array.isArray(state.qa_rejections) && state.qa_rejections.length > 0);
        return fields(runLevel.decideRunLevel({
            ticket: [...ctx.run_level_ticket, ...(qaRefused ? [runLevel.REASONS.RECUSA_QA] : [])],
            diff: runLevel.diffReasons({ changedFiles, regras: readRegras(repoPath) }),
            previous,
        }));
    } catch (e) {
        console.error('[nivel] falha classificando (Run fica sem nível):', e.message);
        return {};
    }
}

module.exports = { ticketPart, qaPart, readRegras, stateFields };
