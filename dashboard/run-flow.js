'use strict';
// Rotas das telas Run, Decisão e Gates (public/flow.js), só leitura, atrás de PRISMA_RUN_FLOW=on
// (padrão desligada). O server.js injeta os leitores dele e o ac-registry.
const path = require('path');
const fs = require('fs');
const { readPlan, planSteps, planSignature, scorePlan } = require('../scripts/plan-reader');

// AC retirado por SPEC_CHANGE fica na spec com a marca "(removido em …)" (REMOVED_MARK, scripts/lib/spec-authority.js).
const REMOVED = /\((removid|cancelad|descontinuad)[oa]\s+em\b/i;

// Caminho absoluto da máquina não sai na resposta: ficam os dois últimos trechos.
// Rota de API ("GET /data/…") e caminho relativo ("./data/…") ficam inteiros. Nome de usuário pode ter espaço.
const TAIL = '[^\\s`\'"()<>,;]*', FREE = '(?<![\\w./\\\\-])', NAME = '[^\\s\\\\/`\'"()<>,;]';
const ABSOLUTE = new RegExp([
    `file:\\/\\/(?=\\/(?:Users|home)\\/)|file:\\/\\/${TAIL}`,
    `(?:${FREE}|(?<=file:\\/\\/))(?:[A-Za-z]:|\\/[a-z])?[\\\\/]+(?:Users|home)[\\\\/]+(?:${NAME}+(?: (?:d[aeo]s?|e|[A-ZÀ-Ý]${NAME}*)){1,5}(?=[\\\\/\`'"),;]|$))?${TAIL}`,
    `(?<!\\b(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) )${FREE}\\/+(?:root|private|tmp|var|opt|mnt|srv|usr|etc|data|builds|github|__w|Volumes|Applications|Library|workspaces?)\\/${TAIL}`,
    `${FREE}(?:[A-Za-z]:[\\\\/]|\\\\\\\\)${TAIL}`,
].join('|'), 'gm');
const short = p => {
    const parts = p.replace(/^file:\/\//, '').split(/[\\/]/).filter(x => x && !/^[A-Za-z]:$/.test(x)), user = parts.findIndex(x => /^(?:Users|home)$/.test(x));
    return parts.length ? ['…', ...parts.slice(user === 0 || user === 1 ? user + 2 : 0).slice(-2)].join('/') : '';
};
const noAbs = text => String(text ?? '').replace(ABSOLUTE, short);
// Pasta do projeto fora das raízes comuns: sai de todo texto da resposta.
function noRoot(value, root) {
    if (typeof value === 'string') return value.split(root).join('…');
    if (Array.isArray(value)) return value.map(v => noRoot(v, root));
    return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, noRoot(v, root)])) : value;
}
const rootOf = run => path.resolve(run.root.dir, '..', '..');
const LEVELS = ['unit', 'integration', 'e2e'];

// O que o /verify conferiu por critério, sem o hash da spec.
function verificationOf(v) {
    if (!v || typeof v !== 'object') return null;
    const results = v.results && typeof v.results === 'object' ? v.results : {};
    return {
        verifiedAt: v.verified_at || null, verdict: v.verdict || null,
        results: Object.fromEntries(Object.entries(results).map(([id, r]) => [id, { verdict: r?.verdict || null, problems: (Array.isArray(r?.problems) ? r.problems : []).map(noAbs) }])),
    };
}

// Nome de teste vem do relatório XML e pode trazer a entidade crua (&quot;). A página escapa de novo ao mostrar.
const ENTITY = { quot: '"', apos: "'", '#39': "'", lt: '<', gt: '>', amp: '&' };
const plain = text => noAbs(String(text ?? '').replace(/&(quot|apos|#39|lt|gt|amp);/g, (_, e) => ENTITY[e]));

// Texto dos critérios ativos da spec + matriz do /test (acceptance-evidence.json). Sem matriz,
// status null: a tela diz "sem prova ainda".
function acceptance(taskId, parsed, matrix) {
    const coverage = matrix?.coverage && typeof matrix.coverage === 'object' ? matrix.coverage : {};
    return {
        taskId,
        stale: matrix?.validity?.status === 'STALE',
        generatedAt: matrix?.generated_at || null,
        verification: verificationOf(matrix?.verification),
        acs: parsed.acIds.map((id, i) => ({ id, text: noAbs(parsed.criteria[i]) })).filter(a => !REMOVED.test(a.text)).map(a => ({
            ...a, status: coverage[a.id]?.status || null, justification: coverage[a.id]?.justification ? noAbs(coverage[a.id].justification) : null,
            evidence: (Array.isArray(coverage[a.id]?.evidence) ? coverage[a.id].evidence : [])
                .map(e => ({ description: plain(e?.description), type: e?.type || null, result: e?.result || null,
                    test: e?.test ? plain(e.test) : null, artifact: e?.artifact ? noAbs(e.artifact) : null, level: LEVELS.includes(e?.level) ? e.level : null })),
        })),
    };
}

const META = /^\s*[-*]?\s*(?:arquivos?|crit[ée]rios?|acs?|verifica[çc][ãa]o|valida[çc][ãa]o)\s*:/i;
function planStep({ step, paths, acs }) {
    const lines = step.split('\n');
    const check = lines.find(l => /^\s*[-*]?\s*verifica[çc][ãa]o\s*:/i.test(l));
    return {
        title: noAbs(lines[0]), text: noAbs(lines.slice(1).filter(l => !META.test(l)).map(l => l.replace(/^\s*[-*]\s+/, '')).join('\n')),
        // declaredPaths tira a barra inicial: sem ela, noAbs não reconhece o caminho da máquina.
        files: paths.map(p => (new RegExp(`(?<![\\w.~-])/+${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(step) ? short(p) : noAbs(p))), acs,
        check: check ? noAbs(check.replace(/^[^:]*:\s*/, '')) : null,
    };
}
// A nota por item não é gravada: só aparece quando a conta refeita é do mesmo plano e dá o mesmo total.
function plan(taskId, state, dir, spec) {
    const { file, text } = readPlan(dir), steps = planSteps(text);
    const total = typeof state?.planScore === 'number' ? state.planScore : null;
    const samePlan = !!state?.planSignature && planSignature(text) === state.planSignature;
    const again = total != null && samePlan && spec ? scorePlan(text, spec, { threshold: state.planScoreThreshold }) : null;
    return {
        taskId, file: steps.length ? file : null, steps: steps.map(planStep), total, samePlan,
        threshold: typeof state?.planScoreThreshold === 'number' ? state.planScoreThreshold : null,
        items: again && again.score === total ? again.criteria : null,
        feedback: (Array.isArray(state?.planFeedback) ? state.planFeedback : []).map(noAbs),
        replans: Number.isInteger(state?.planAttempts) ? state.planAttempts : null,
        accepted: !!state?.planAccepted?.signature && state.planAccepted.signature === state.planSignature,
    };
}

// Versões da spec, do changelog que mora ao lado dela. O critério muda quando o hash dele muda.
function specVersions(taskId, state, log) {
    const list = (Array.isArray(log?.versions) ? log.versions : []).filter(v => v && Number.isInteger(v.version)).sort((a, b) => a.version - b.version);
    // Sem o changelog, a run ainda sabe por quais versões passou: ficam a data e o resumo, sem o que mudou em cada critério.
    if (!list.length) for (const e of Array.isArray(state?.events) ? state.events : []) {
        const m = e?.type === 'spec_version_init' ? /\bv(\d+)/.exec(e.detail || '') : e?.type === 'spec_version_bumped' ? /→ v(\d+) \((.*?) aprovada; (.*)\) · hash/.exec(e.detail || '') : null;
        if (m && !list.some(v => v.version === +m[1])) list.push({ version: +m[1], created_at: e.at || e.ts, reason: m[2] || 'initial', diff_summary: m[3], run_id: taskId });
    }
    const rebased = Array.isArray(log?.rebaselines) ? log.rebaselines : [];
    return {
        taskId, partial: !Array.isArray(log?.versions) || !log.versions.length, current: Number.isInteger(state?.spec?.version) ? state.spec.version : null,
        versions: list.map((v, i) => {
            // Correção no texto sem versão nova (rebaseline) conta para a versão que estava valendo.
            const last = list[i - 1], now = v.fingerprint?.acs, before = (rebased.filter(r => r?.version === last?.version && r.fingerprint?.acs).at(-1) || last)?.fingerprint?.acs;
            const removed = new Set(Array.isArray(v.fingerprint?.removed) ? v.fingerprint.removed : []);
            return {
                version: v.version, at: v.created_at || null, by: v.created_by || null, approvedBy: v.approved_by || null,
                reason: v.reason === 'initial' ? null : noAbs(v.reason), summary: v.diff_summary ? noAbs(v.diff_summary) : null, thisRun: v.run_id === taskId,
                // Sem a versão anterior para comparar, só a primeira versão sabe dizer que o critério entrou.
                acs: now && typeof now === 'object' ? Object.fromEntries(Object.keys(now).map(id => [id, removed.has(id) ? 'saiu'
                    : i === 0 ? (v.version === 1 ? 'entrou' : null) : !before ? null : !(id in before) ? 'entrou' : before[id] === now[id] ? 'igual' : 'mudou'])) : null,
            };
        }),
    };
}

// Ticket parado antes da run, que /api/runs não mostra: spec recusada na conferência ou pergunta do agente
// (gravadas pelo watcher e pelo /fetch-ticket ao lado das runs). Os textos são da tela Início.
const PENDING_FILE = /^(\d+)-(pretask-question\.md|spec-gate\.json)$/;
const MISSING = {
    MISSING_REQUIRED_SECTION: s => `falta a parte “${s}”`, MISSING_SECTION: s => `falta a parte “${s}”`,
    SECTION_NOT_FILLED: s => `a parte “${s}” está sem texto`, EMPTY_SECTION: s => `a parte “${s}” está sem texto`,
    NO_ACCEPTANCE_CRITERIA: () => 'faltam critérios de aceite', INSUFFICIENT_ACCEPTANCE_CRITERIA: () => 'faltam critérios de aceite',
    AC_IDS_MISSING: () => 'os critérios de aceite precisam de número (AC-01, AC-02)', TOO_SHORT: () => 'o texto está curto demais',
    TEMPLATE_COMMENTS_PRESENT: () => 'sobraram instruções do modelo no texto', UNSUPPORTED_TEMPLATE_VERSION: () => 'a versão do modelo da spec não é conhecida',
};
const missingOf = errors => [...new Set((Array.isArray(errors) ? errors : []).map(e => (MISSING[e?.code] && (e.section || MISSING[e.code].length === 0)
    ? MISSING[e.code](String(e.section || '').replace(/^#+\s*/, '')) : 'um ponto da spec não passou na conferência')))];
// A mesma regra do watcher (pretaskAnswerPending): pendente é ter a seção "## Resposta" e ela estar vazia.
function pendingQuestion(text) {
    const at = text.indexOf('## Resposta'), line = text.indexOf('\n', at);
    if (at < 0 || (line >= 0 && text.slice(line + 1).trim())) return null;
    return text.slice(0, at).replace(/^\s*##[^\n]*\n/, '').trim();
}
function readTicket(dir, id, names, dispatching) {
    const read = name => (names.has(name) ? fs.readFileSync(path.join(dir, name), 'utf8') : null);
    const gateText = read(`${id}-spec-gate.json`), noted = (() => { try { return JSON.parse(gateText || 'null'); } catch { return undefined; } })();
    const since = kind => { try { const at = JSON.parse(read(`${id}-${kind}.notified.json`))?.notified_at; return Number.isFinite(Date.parse(at)) ? at : null; } catch { return null; } };
    const base = { ticketId: id, subject: typeof noted?.subject === 'string' ? noAbs(noted.subject) : null };
    const text = read(`${id}-pretask-question.md`), question = text == null ? null : pendingQuestion(text);
    // O watcher não refaz o aviso de uma segunda pergunta: aviso mais velho que o arquivo é de outra.
    if (question != null) {
        const asked = since('pretask-question'), born = fs.statSync(path.join(dir, `${id}-pretask-question.md`)).birthtimeMs || 0;
        return { ...base, kind: 'question', since: asked && Date.parse(asked) >= Math.floor(born) ? asked : null, question: noAbs(question), missing: [], file: `memory/runs/${id}-pretask-question.md` };
    }
    if (noted === undefined) throw new Error('spec-gate ilegível');
    if (noted?.status !== 'spec-invalid' || noted.accepted_at || dispatching(noted)) return null;
    return { ...base, kind: 'spec', since: since('spec-gate'), question: null, missing: missingOf(noted.errors), file: noted.source === 'generated_spec' ? `memory/spec/${id}-spec.md` : null };
}
// { tickets, unreadable }: o arquivo ruim de um ticket vira o número dele em `unreadable`, sem derrubar os outros.
function pendingTickets(dir, { withRun = new Set(), dispatching = () => false } = {}) {
    let list;
    try { list = fs.readdirSync(dir); } catch (e) { if (e.code === 'ENOENT') return { tickets: [], unreadable: [] }; throw e; }
    const names = new Set(list), tickets = [], unreadable = [];
    for (const id of new Set(list.map(n => PENDING_FILE.exec(n)?.[1]).filter(Boolean).map(Number))) {
        if (withRun.has(id)) continue;
        try { const t = readTicket(dir, id, names, dispatching); if (t) tickets.push(noRoot(t, path.resolve(dir, '..', '..'))); } catch { unreadable.push(id); }
    }
    return { tickets, unreadable };
}

function register(app, { env, withRun, readSpec, readRunState, readJson, redactDeep, acRegistry, ticketIdOf, memoryDir, ticketsWithRun, issueStatus, unchecked, dispatching }) {
    const on = () => env.PRISMA_RUN_FLOW === 'on';
    // A página pergunta a cada carga: desligada, responde 200 `{enabled:false}` (um 4xx reprovaria o /verify-ui).
    app.get('/api/run-flow', (req, res) => res.json({ enabled: on(), shell: env.PRISMA_NEW_SHELL !== 'off' }));
    app.get('/api/runs/:taskId/acceptance', (req, res) => {
        if (!on()) return res.status(404).json({ error: 'not found' });
        const run = withRun(req, res);
        if (!run) return;
        const spec = run.pretask ? null : readSpec(run, readRunState(run));
        const parsed = spec ? acRegistry.extractACs(spec, run.taskId) : { acIds: [], criteria: [] };
        const file = run.pretask ? null : path.join(run.dir, 'acceptance-evidence.json'), matrix = file ? readJson(file) : null;
        // Matriz ilegível não é "sem prova": o modal diz que não deu para ler.
        res.json(redactDeep({ ...(run.pretask ? acceptance(run.taskId, parsed, matrix) : noRoot(acceptance(run.taskId, parsed, matrix), rootOf(run))), unreadable: !!file && !matrix && fs.existsSync(file) }));
    });
    // Início (public/home.js). Ticket fechado no Redmine sai; sem resposta dele em 2 s, o ticket fica.
    app.get('/api/pending-tickets', async (req, res) => {
        if (!on()) return res.status(404).json({ error: 'not found' });
        try {
            const { tickets, unreadable } = pendingTickets(memoryDir, { withRun: ticketsWithRun(), dispatching });
            const slow = new Promise(r => { setTimeout(r, 2000, null).unref(); });
            const closed = await Promise.all(tickets.map(t => Promise.race([issueStatus(t.ticketId).catch(() => null), slow]).then(s => !!s?.closed)));
            res.json(redactDeep({ tickets: tickets.filter((t, i) => !closed[i]), unreadable, unchecked: unchecked() }));
        } catch (e) { res.status(500).json({ error: noAbs(e.message) }); }
    });
    // Modal das etapas (public/flow-stage.js): só arquivo da própria run e o changelog da spec dela.
    const stageRoute = (name, build) => app.get(`/api/runs/:taskId/${name}`, (req, res) => {
        if (!on()) return res.status(404).json({ error: 'not found' });
        const run = withRun(req, res);
        if (!run) return;
        if (run.pretask) return res.status(404).json({ error: 'ticket ainda sem run' });
        let body;
        try { body = build(run, readRunState(run)); } catch (e) { return res.status(500).json({ error: noAbs(e.message) }); }
        res.json(redactDeep(noRoot(body, rootOf(run))));
    });
    stageRoute('plan', (run, state) => plan(run.taskId, state, run.dir, readSpec(run, state)));
    stageRoute('spec-versions', (run, state) => {
        const ids = [ticketIdOf(run.taskId, state), run.taskId].filter(id => id != null && /^[\w.-]+$/.test(String(id)));
        const file = ids.map(id => path.join(run.root.dir, '..', 'spec', `${id}-spec-changelog.json`)).find(f => fs.existsSync(f));
        const log = file ? readJson(file) : null;
        if (file && !log) throw new Error('o histórico de versões da spec está ilegível');
        return specVersions(run.taskId, state, log);
    });
}

module.exports = { register, pendingTickets, acceptance, plan, specVersions, noAbs };
