'use strict';
// Rotas das telas Run, Decisão e Gates (public/flow.js), só leitura, atrás de PRISMA_RUN_FLOW=on
// (padrão desligada). O server.js injeta os leitores dele e o ac-registry.
const path = require('path');

// AC retirado por SPEC_CHANGE fica na spec com a marca "(removido em …)" (REMOVED_MARK, scripts/lib/spec-authority.js).
const REMOVED = /\((removid|cancelad|descontinuad)[oa]\s+em\b/i;

// Texto dos critérios ativos da spec + matriz do /test (acceptance-evidence.json). Sem matriz,
// status null: a tela diz "sem prova ainda".
function acceptance(taskId, parsed, matrix) {
    const coverage = matrix?.coverage && typeof matrix.coverage === 'object' ? matrix.coverage : {};
    return {
        taskId,
        stale: matrix?.validity?.status === 'STALE',
        generatedAt: matrix?.generated_at || null,
        acs: parsed.acIds.map((id, i) => ({ id, text: parsed.criteria[i] })).filter(a => !REMOVED.test(a.text)).map(a => ({
            ...a, status: coverage[a.id]?.status || null, justification: coverage[a.id]?.justification || null,
            evidence: (Array.isArray(coverage[a.id]?.evidence) ? coverage[a.id].evidence : [])
                .map(e => ({ description: e?.description || '', type: e?.type || null, result: e?.result || null })),
        })),
    };
}

function register(app, { env, withRun, readSpec, readRunState, readJson, redactDeep, acRegistry }) {
    const on = () => env.PRISMA_RUN_FLOW === 'on';
    // A página pergunta a cada carga: desligada, responde 200 `{enabled:false}` (um 4xx reprovaria o /verify-ui).
    app.get('/api/run-flow', (req, res) => res.json({ enabled: on(), shell: env.PRISMA_NEW_SHELL !== 'off' }));
    app.get('/api/runs/:taskId/acceptance', (req, res) => {
        if (!on()) return res.status(404).json({ error: 'not found' });
        const run = withRun(req, res);
        if (!run) return;
        const spec = run.pretask ? null : readSpec(run, readRunState(run));
        const parsed = spec ? acRegistry.extractACs(spec, run.taskId) : { acIds: [], criteria: [] };
        res.json(redactDeep(acceptance(run.taskId, parsed, run.pretask ? null : readJson(path.join(run.dir, 'acceptance-evidence.json')))));
    });
}

module.exports = { register, acceptance };
