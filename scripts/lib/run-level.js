// Nível da Run (F2.10): Leve ou Completo, sem LLM. SPEC: tasks/f2-10-nivel-da-run/SPEC.md.
//
// Funções puras: quem lê ticket, git e disco é o watcher. Em `observe` o nível só é gravado e
// mostrado no weekly; em `on` ele também escolhe o caminho da Run (light-dispatch.js).
// Regra de ouro: entrada ausente ou ilegível dá Completo, nunca Leve.

const { kindOfPath, isFlowArtifact, mentionsSensitiveTerm, DEFAULT_POLICY } = require('./plan-signals');
const { normPath } = require('./plan-paths');
const { findRegraFor } = require('./spec-enricher');

const LEVE = 'leve';
const COMPLETO = 'completo';

// Motivos de Completo. São códigos, sem caminho nem texto do ticket: vão ao state.json e ao dashboard.
const REASONS = Object.freeze({
    PEDIDO: 'PEDIDO_DA_PESSOA',
    RECUSA_QA: 'RECUSA_QA',
    TERMO: 'TERMO_SENSIVEL',
    SENSIVEL: 'DIFF_SENSIVEL',
    SCHEMA: 'DIFF_SCHEMA',
    COMPORTAMENTO: 'DIFF_COMPORTAMENTO',
    CONFIG: 'DIFF_CONFIG',
    REGRA: 'REGRA_INVIOLAVEL',
    SEM_TICKET: 'TICKET_NAO_LIDO',
    SEM_DIFF: 'DIFF_NAO_LIDO',
    SEM_REGRAS: 'REGRAS_NAO_LIDAS',
    ANTERIOR: 'JA_ERA_COMPLETO',
    FORA_DO_CAMINHO: 'SAIU_DO_CAMINHO_LEVE',
    FLAG: 'FLAG_DESLIGADA',
    SEM_AC: 'SPEC_SEM_AC',
});
const RISK_KINDS = Object.freeze({
    sensitive: REASONS.SENSIVEL, schema: REASONS.SCHEMA, behavior: REASONS.COMPORTAMENTO, config: REASONS.CONFIG,
});

// A lista dos sinais não casa "autenticação" nem "autorização"; mudá-la mexeria na PRI-222.
const LEVEL_TERMS = ['autentic', 'autoriza'];
// Só no caminho do arquivo: código costuma ter nome em inglês. `role` pede fronteira, senão casa "controle" e "controller".
const PATH_TERMS = ['password', 'passwd', 'secret', 'crypt', 'credential', 'credencia'];
const ROLE_IN_PATH = /(?:^|[^A-Za-z])(?:[Rr]ole|ROLE)[sS]?(?![a-z])|[a-z0-9]Roles?(?![a-z])/;

// WATCHER_RUN_LEVEL: off (padrão), observe (classifica e grava sem mudar o caminho) ou on
// (a Run Leve segue o caminho leve).
function runLevelMode(env = process.env) {
    const mode = (env.WATCHER_RUN_LEVEL || 'off').toLowerCase();
    if (!['off', 'observe', 'on'].includes(mode)) {
        throw new Error(`WATCHER_RUN_LEVEL deve ser on, observe ou off (veio "${env.WATCHER_RUN_LEVEL}")`);
    }
    return mode;
}

// A pessoa pede a Run Completa com uma linha "Nível da Run: completo" no ticket.
function requestedLevel(text) {
    return /^[\s*_>-]*n[ií]vel da run[\s*_]*:[\s*_]*complet[oa]\b/mi.test(String(text || '').normalize('NFC')) ? COMPLETO : null;
}

const levelTerms = policy => [...policy.sensitive_terms, ...LEVEL_TERMS];

/** O ticket cita termo sensível? Sozinho é aviso, não motivo: quem decide é o diff (diffReasons). */
function citesSensitiveTerm(ticketText, policy = DEFAULT_POLICY) {
    return mentionsSensitiveTerm(ticketText, levelTerms(policy));
}

const pathHasSensitiveTerm = (file, policy) => mentionsSensitiveTerm(file, [...levelTerms(policy), ...PATH_TERMS]) || ROLE_IN_PATH.test(file);

/** Motivos que saem do ticket, antes de qualquer código. @param input {requested?, isRecusaQA, ticketText} */
function ticketReasons({ requested = null, isRecusaQA, ticketText } = {}) {
    const out = [];
    if (requested === COMPLETO) out.push(REASONS.PEDIDO);
    if (isRecusaQA === true) out.push(REASONS.RECUSA_QA);
    if (typeof isRecusaQA !== 'boolean' || typeof ticketText !== 'string' || !ticketText.trim()) out.push(REASONS.SEM_TICKET);
    return out;
}

/**
 * Motivos que saem do diff real. "Viola regra inviolável" é lido de forma conservadora: o diff
 * toca um arquivo que uma regra do consumidor cita. Diff sem nenhum arquivo não prova entrega.
 * Todo `.java` é candidato a schema pelo caminho; `isPlainJava(arquivo)` diz se o conteúdo, antes
 * e depois, não tem marca de persistência. Sem ela, ou se ela não responder true, conta como schema.
 * Com `citesTerm` (o ticket cita termo sensível), arquivo com um desses termos no caminho também é risco:
 * pega o `UserPermission.js` fora das pastas de `sensitive_globs`.
 * @param input {changedFiles: string[]|null, regras: string[]|null, citesTerm?: boolean, isPlainJava?: (file) => boolean}
 */
function diffReasons({ changedFiles, regras, citesTerm = false, isPlainJava = () => false } = {}, policy = DEFAULT_POLICY) {
    const out = [];
    const files = Array.isArray(changedFiles)
        ? changedFiles.map(normPath).filter(f => f && !isFlowArtifact(f)) : [];
    if (!files.length) out.push(REASONS.SEM_DIFF);
    const kindOf = f => {
        const kind = kindOfPath(f, policy);
        // Sem a extensão o caminho deixa de ser candidato a schema e segue nas outras listas.
        return kind === 'schema' && /\.java$/i.test(f) && isPlainJava(f) === true ? kindOfPath(f.replace(/\.java$/i, ''), policy) : kind;
    };
    const kinds = new Set(files.map(kindOf));
    for (const [kind, reason] of Object.entries(RISK_KINDS)) if (kinds.has(kind)) out.push(reason);
    if (citesTerm && files.some(f => pathHasSensitiveTerm(f, policy))) out.push(REASONS.TERMO);
    if (!Array.isArray(regras)) out.push(REASONS.SEM_REGRAS);
    else if (files.some(f => findRegraFor(f, regras))) out.push(REASONS.REGRA);
    return out;
}

/**
 * Nível final. Uma Run que já foi Completa continua Completa e guarda os motivos que teve.
 * @param input {ticket: string[]|null, diff: string[]|null, previous?: {level, reasons}|null}
 * @returns {{level: 'leve'|'completo', reasons: string[]}}
 */
function decideRunLevel({ ticket, diff, previous = null } = {}) {
    const wasCompleto = previous?.level === COMPLETO;
    const reasons = [
        ...(wasCompleto && Array.isArray(previous.reasons) ? previous.reasons : []),
        ...(Array.isArray(ticket) ? ticket : [REASONS.SEM_TICKET]),
        ...(Array.isArray(diff) ? diff : [REASONS.SEM_DIFF]),
    ];
    if (wasCompleto && !reasons.length) reasons.push(REASONS.ANTERIOR);
    return { level: reasons.length ? COMPLETO : LEVE, reasons: [...new Set(reasons)] };
}

module.exports = { LEVE, COMPLETO, REASONS, runLevelMode, requestedLevel, citesSensitiveTerm, ticketReasons, diffReasons, decideRunLevel };
