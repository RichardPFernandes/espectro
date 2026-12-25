#!/usr/bin/env node
'use strict';
// Run Leve (F2.10, parte 2): os passos de estado do caminho leve, sem LLM.
// SPEC: tasks/f2-10-nivel-da-run/SPEC.md.
//
// A Run Leve usa os nós implement, verify e commit com outros comandos: /implement-leve
// (entrega), /verify-leve (conferência, em sessão limpa) e light-close.js (fechamento).
// `state.light` marca a Run que está nesse caminho; `light.ended_at` diz que ela saiu dele.
// Quem despacha é o watcher (light-dispatch.js); os agentes chamam só a CLI do fim do arquivo.
//
// O veredito da conferência não é o que o agente declara: `conclude` confere a matriz contra
// os relatórios em disco (acceptance-evidence.js), e o fechamento repete a conferência.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const cas = require('./cas');
const invalidate = require('./invalidate');
const stateWriter = require('./state-writer');
const acceptance = require('./lib/acceptance-evidence');
const runLevel = require('./lib/run-level');
const specAuthority = require('./lib/spec-authority');
const specVersion = require('./lib/spec-version');
const { gitZ, changedFilesSince, ignoredSince } = require('./lib/ticket-diff');

const MAX_FAILURES = 2; // reprovou, volta à entrega uma vez; na segunda, chama a pessoa

const isLight = state => !!state?.light && !state.light.ended_at;
const iso = () => new Date().toISOString();
const inMemory = file => /^memory(\/|$)/.test(file);

/** Só o fetch_ticket rodou e nada mudou a rota: a entrega leve pode assumir a Run no `plan`. */
function canStart(state) {
    const history = Array.isArray(state?.history) ? state.history : [];
    return !!state && state.node === 'plan' && !state.light && history.every(n => n === 'fetch_ticket')
        && state.run_level !== runLevel.COMPLETO && !state.replayOf && !state.spec_change_pending;
}

/**
 * Sela a spec e põe a Run no implement (muda `state`). Sem AC numerado não há o que conferir:
 * a Run fica Completa no `plan`.
 * @returns {{ok: boolean, reason?: string}}
 */
function startLight(state, { root, taskId, now = iso() }) {
    const specPath = specAuthority.specRelFor({ ...state, spec_path: undefined }, taskId);
    const content = specAuthority.readSpec(root, specPath);
    const spec = content == null ? null : specAuthority.specAcs(content);
    if (!spec || !spec.hasIds || spec.errors.length || !spec.acs.some(a => a.active)) {
        Object.assign(state, { run_level: runLevel.COMPLETO, run_level_reasons: [runLevel.REASONS.SEM_AC], updated_at: now });
        return { ok: false, reason: runLevel.REASONS.SEM_AC };
    }
    let head = null; // commit que a pessoa já tinha na branch não é da entrega
    try { head = gitZ(root, ['rev-parse', 'HEAD'])[0].trim(); } catch { /* sem git: a conferência acusa */ }
    specAuthority.applyBaseline(state, { root, specPath, by: 'implement-leve', now, taskId });
    Object.assign(state, {
        node: 'implement', ac_ids: spec.acs.map(a => a.id), light: { started_at: now, ...(head ? { head } : {}) },
        run_level: runLevel.LEVE, run_level_reasons: [], updated_at: now,
    });
    return { ok: true };
}

/** A Run deixa o caminho leve e vira Completa no `plan`; o diff do worktree fica como está. */
function leaveLight(state, reasons, now = iso()) {
    const previous = state.run_level === runLevel.COMPLETO && Array.isArray(state.run_level_reasons) ? state.run_level_reasons : [];
    Object.assign(state, {
        node: 'plan', run_level: runLevel.COMPLETO, run_level_reasons: [...new Set([...previous, ...reasons])],
        light: { ...state.light, ended_at: now }, updated_at: now,
    });
}

// ── Diff entregue ────────────────────────────────────────────────────────────────

const deliveryFiles = (worktreePath, mergeBase) => changedFilesSince(worktreePath, mergeBase).filter(f => !inMemory(f)).sort();

/** Impressão do conteúdo dos arquivos entregues: o que foi conferido é o que vai ao commit. */
function digestOf(worktreePath, files) {
    const h = crypto.createHash('sha256');
    for (const file of files) {
        const abs = path.join(worktreePath, file);
        const st = fs.lstatSync(abs, { throwIfNoEntry: false });
        h.update(`${file}\0`);
        if (!st) h.update('ausente');
        else if (st.isSymbolicLink()) h.update(`link ${fs.readlinkSync(abs)}`);
        else if (st.isFile()) h.update(`${st.mode & 0o111 ? 'x' : '-'} ${crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex')}`);
        else h.update('outro');
        h.update('\0');
    }
    return h.digest('hex');
}

/** Foto do diff no despacho da conferência. */
function snapshotDelivery(worktreePath, mergeBase, now = iso(), startedAt = now) {
    const files = deliveryFiles(worktreePath, mergeBase);
    const left = ignoredSince(worktreePath, Date.parse(startedAt)).filter(f => !files.includes(f));
    return { merge_base: mergeBase, files, digest: digestOf(worktreePath, files), at: now, ...(left.length ? { ignored: left } : {}) };
}

/** O diff ainda é o que foi à conferência? Arquivo novo fora do git (relatório de teste) não conta. */
function deliveryChanged(worktreePath, delivery) {
    const tracked = gitZ(worktreePath, ['diff', '--name-only', '-z', '--no-renames', delivery.merge_base]).filter(f => !inMemory(f));
    return tracked.some(f => !delivery.files.includes(f)) || digestOf(worktreePath, delivery.files) !== delivery.digest;
}

// ── Conferência ──────────────────────────────────────────────────────────────────

// Avisos que no ciclo completo passam pelo Review e aqui seriam um PASS sem prova.
const UNPROVEN = new Set(['MANUAL_EVIDENCE_UNVERIFIED', 'RESULT_UNCONFIRMED']);

// AC em PASS precisa de um teste que o relatório confirme; nota, análise ou build não bastam.
function untestedAcs(matrix, { root, runDir }) {
    const confirmed = ev => acceptance.TEST_TYPES.has(ev?.type) && ev.result === 'PASS' && acceptance.checkEvidence(ev, '', { root, runDir }).actual === 'PASS';
    return Object.entries(matrix.results).filter(([id, r]) => r.verdict === 'PASS' && !(matrix.data.coverage[id].evidence || []).some(confirmed))
        .map(([id]) => ({ code: 'NO_TEST_PROOF', message: `${id} está em PASS sem teste confirmado por relatório; aponte o teste ou marque NOT_AUTOMATED, com o motivo.` }));
}

const xmlIn = (dir, recursive = false) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive }).filter(n => /\.xml$/i.test(n)).map(n => path.join(dir, n)) : []);

// Teste que falhou nos relatórios desta conferência reprova, mesmo sem ser de um AC: não há outra revisão depois.
// Entram os de evidence/ e os que estão ao lado de um relatório citado (a pasta do surefire, por exemplo).
function brokenTests(data, { root, runDir, since }) {
    const dirs = new Set();
    for (const c of Object.values(data?.coverage || {})) {
        for (const ev of Array.isArray(c?.evidence) ? c.evidence : []) {
            const abs = artifactPath(ev, { root, runDir });
            if (abs && fs.statSync(abs).isDirectory()) dirs.add(abs);
            else if (abs && /\.xml$/i.test(abs)) dirs.add(path.dirname(abs));
        }
    }
    const files = new Set([...xmlIn(path.join(runDir, 'evidence'), true), ...[...dirs].flatMap(d => xmlIn(d))].filter(f => fs.statSync(f).mtimeMs >= since));
    const broken = [...files].flatMap(f => acceptance.parseJUnitXml(fs.readFileSync(f, 'utf8')))
        .filter(c => c.outcome === 'FAIL').map(c => `${c.classname}#${c.name}`);
    return [...new Set(broken)];
}

/** Commits da branch que não são do fechamento: o conteúdo deles não foi conferido e iria no push. */
function strayCommits(worktreePath, { delivery, commit, head }) {
    return gitZ(worktreePath, ['log', '--format=%h', '-z', 'HEAD', `^${delivery.merge_base}`, ...[commit, head].filter(Boolean).map(c => `^${c}`)]);
}

function artifactPath(ev, { root, runDir }) {
    if (typeof ev?.artifact !== 'string' || !ev.artifact.trim()) return null;
    const rel = ev.artifact.trim().replace(/(#L\d+|:\d+)$/, '');
    return [path.resolve(root, rel), path.resolve(runDir, rel)].find(p => fs.existsSync(p)) || null;
}

// Relatório anterior à conferência é o da entrega: não prova que o teste rodou de novo.
function oldArtifacts(data, { root, runDir, since }) {
    const out = [];
    // Pasta de relatórios: vale o mais antigo, senão um XML velho passaria ao lado de um novo.
    const oldest = abs => (fs.statSync(abs).isDirectory()
        ? Math.min(...xmlIn(abs).map(f => fs.statSync(f).mtimeMs)) : fs.statSync(abs).mtimeMs);
    for (const [id, c] of Object.entries(data?.coverage || {})) {
        for (const ev of Array.isArray(c?.evidence) ? c.evidence : []) {
            const abs = artifactPath(ev, { root, runDir });
            if (abs && oldest(abs) < since) out.push({ code: 'EVIDENCE_OLD', message: `${id}: ${ev.artifact} tem relatório de antes desta conferência; rode o teste de novo e aponte o arquivo novo.` });
        }
    }
    return out;
}

/**
 * A Run pode ir ao commit? Só com todo AC ativo provado, sobre a spec selada e o diff entregue.
 * @returns {{failures: {code, message}[], matrix: object|null, specHash: string|null}}
 */
function checkConference(runDir, state) {
    const root = specAuthority.rootOfRunDir(runDir);
    const taskId = path.basename(runDir);
    const failures = [];
    const fail = (code, message) => failures.push({ code, message });
    const pending = invalidate.guardPending(state, runDir);
    if (pending) failures.push(pending);
    const drift = specAuthority.checkDrift(state, { root, taskId });
    const content = specAuthority.readSpec(root, drift.specPath);
    if (content == null) return { failures: [...failures, { code: 'SPEC_MISSING', message: `${drift.specPath} não encontrada.` }], matrix: null, specHash: null };
    if (!drift.ok) fail('SPEC_DRIFT', `Spec mudou depois do início da Run: ${drift.reason}.`);
    const specHash = specAuthority.specHashFor(state, content);
    for (const d of specAuthority.decisionEntries(content)) {
        if (d.taskId && d.taskId !== taskId) continue;
        for (const impact of d.impacts.filter(specAuthority.impactChangesAc)) {
            fail('BEHAVIOR_CHANGE_WITHOUT_APPROVAL', `Decisão "${d.header}" muda um critério ("${impact}") sem aprovação.`);
        }
    }

    const delivery = state.light?.delivery;
    if (!delivery) fail('DELIVERY_MISSING', 'Sem a foto do diff que foi à conferência.');
    else if (deliveryChanged(root, delivery)) fail('CODE_CHANGED', 'O código mudou depois que a conferência começou; o que foi conferido não é o que iria ao commit.');
    if (delivery) {
        const stray = strayCommits(root, state.light);
        if (stray.length) fail('COMMIT_OUTSIDE_CLOSE', `A branch tem commit que não é do fechamento (${stray.join(', ')}): desfaça com git reset ${state.light.commit || state.light.head || delivery.merge_base}, que mantém os arquivos.`);
    }

    const file = path.join(runDir, acceptance.FILE);
    if (!fs.existsSync(file)) {
        fail('EVIDENCE_MISSING', `${acceptance.FILE} não foi escrita: nenhum AC tem prova.`);
        return { failures, matrix: null, specHash };
    }
    const acs = specAuthority.specAcs(content).acs;
    const matrix = acceptance.checkMatrix({
        raw: fs.readFileSync(file, 'utf8'), activeAcs: acs.filter(a => a.active).map(a => a.id), knownAcs: acs.map(a => a.id),
        specHash, specVersion: specVersion.versionOf(state), root, runDir, state, checkPending: false,
    });
    failures.push(...matrix.failures, ...matrix.warnings.filter(w => UNPROVEN.has(w.code)));
    if (matrix.data && !Object.values(matrix.results).some(r => r.verdict === 'PASS')) fail('NOTHING_PROVEN', 'Nenhum AC tem prova de teste ou de execução.');
    if (matrix.data) failures.push(...untestedAcs(matrix, { root, runDir }));
    const broken = brokenTests(matrix.data, { root, runDir, since: Date.parse(delivery?.at || 0) });
    if (broken.length) fail('TEST_BROKEN', `Teste falhou na conferência: ${broken.join(', ')}.`);
    if (delivery) failures.push(...oldArtifacts(matrix.data, { root, runDir, since: Date.parse(delivery.at) }));
    return { failures, matrix, specHash };
}

/** Grava o desfecho da conferência no estado (muda `state`). PASS vai ao commit; FAIL volta à entrega. */
function applyVerdict(state, { failures, matrix, specHash }, { runDir, now = iso() }) {
    const passed = failures.length === 0;
    const lines = failures.map(f => `${f.code}: ${f.message}`);
    state.spec_conformance = {
        verdict: passed ? 'PASS' : 'FAIL', checked_at: now, spec_path: state.spec_path,
        spec_version: specVersion.versionOf(state) ?? null, spec_hash: specHash, failures: lines,
        warnings: (matrix?.warnings || []).map(w => `${w.code}: ${w.message}`),
        ...(matrix?.summary ? { acceptance: { ...matrix.summary, verified: Object.fromEntries(Object.entries(matrix.results).map(([id, r]) => [id, r.verdict])) } } : {}),
    };
    invalidate.stampProduced(state, 'verify', { specHash, specVersion: specVersion.versionOf(state) ?? null, at: now, runDir });
    state.history = [...(state.history || []), 'verify'];
    state.updated_at = now;
    if (passed) {
        Object.assign(state, { node: 'commit', risk_level: 'low', risk_reason: 'Run Leve: o diff não toca área de risco (scripts/lib/run-level.js).' });
        delete state.light.last_failure;
        return 'PASS';
    }
    const count = (Number(state.retries?.verify) || 0) + 1;
    state.retries = { ...(state.retries || {}), verify: count };
    state.light.last_failure = { at: now, reasons: lines };
    if (count >= MAX_FAILURES) {
        state.status = 'escalated';
        note(state, 'verify', `A conferência da Run Leve reprovou ${count} vezes. Motivos: ${lines.join(' ')}`, now);
        return 'ESCALATED';
    }
    state.node = 'implement';
    return 'FAIL';
}

function note(state, node, text, at = iso(), agent = 'claude') {
    state.agent_log = [...(Array.isArray(state.agent_log) ? state.agent_log : []), { agent, nodes: [node], at, note: text }];
}

// ── Passos da CLI (chamados pelos agentes) ───────────────────────────────────────

const REFUSED = Symbol('refused');

/** Uma escrita com CAS: relê sob o lock e só aplica se a Run ainda está no nó esperado. */
function step(runDir, operation, mutate) {
    let refusal = null;
    const expect = process.env.STATE_EXECUTION_ID ? { execution_id: process.env.STATE_EXECUTION_ID } : null;
    const written = stateWriter.update(runDir, s => {
        const out = mutate(s);
        if (out && out[REFUSED]) { refusal = out[REFUSED]; return cas.SKIP; }
        return undefined;
    }, { operation, actor: 'agent', expect });
    if (refusal) return { ok: false, message: refusal };
    return written ? { ok: true, state: stateWriter.read(runDir) } : { ok: false, message: 'state.json ausente ou ilegível.' };
}
const refuse = message => ({ [REFUSED]: message });

function cliStart(runDir) {
    const root = specAuthority.rootOfRunDir(runDir);
    const taskId = path.basename(runDir);
    let started = { ok: true };
    const res = step(runDir, 'light_start', s => {
        if (isLight(s) && s.node === 'implement') return refuse('');
        if (!canStart(s)) return refuse(`A Run não pode seguir como Leve (nó ${s.node}, nível ${s.run_level || 'sem nível'}).`);
        started = startLight(s, { root, taskId });
        return undefined;
    });
    if (!res.ok) return res.message === '' ? { ok: true, message: 'Run Leve em andamento: siga com a entrega.' } : res;
    if (!started.ok) return { ok: false, message: 'A spec não tem critério numerado (AC-01…) para conferir: a Run virou Completa. Pare aqui.' };
    const prov = specAuthority.recordBaselineProvenance(res.state, { root, taskId, specPath: res.state.spec_path });
    if (prov?.error) console.error(`[ac-provenance] não registrada: ${prov.error}`);
    return { ok: true, message: `Run Leve iniciada. Critérios: ${res.state.ac_ids.join(', ')}.` };
}

function cliDeliver(runDir) {
    const res = step(runDir, 'light_deliver', s => {
        if (!isLight(s) || s.node !== 'implement') return refuse(`A Run não está na entrega leve (nó ${s.node}).`);
        if (!['in_progress', 'running'].includes(s.status)) return refuse(`A Run está parada (status ${s.status}).`);
        const at = iso();
        invalidate.stampProduced(s, 'implement', { specHash: s.spec_hash, specVersion: specVersion.versionOf(s) ?? null, at, runDir });
        Object.assign(s, { node: 'verify', history: [...(s.history || []), 'implement'], current_agent: 'claude', updated_at: at });
        return undefined;
    });
    return res.ok ? { ok: true, message: 'Entrega registrada. Pare aqui: outra sessão confere.' } : res;
}

// Uma pergunta por Run. Com resposta, a mesma ou outra pergunta não para a Run de novo.
function cliQuestion(runDir, { question, options }) {
    if (!question || options.length < 2) return { ok: false, message: 'Informe --question="…" e pelo menos duas --option="…".' };
    const res = step(runDir, 'light_question', s => {
        if (!isLight(s) || s.node !== 'implement') return refuse(`A Run não está na entrega leve (nó ${s.node}).`);
        if (s.light.question) return refuse(`Esta Run já perguntou: "${s.light.question.text}". ${answerNote(s)}. Siga a resposta; não pergunte de novo.`);
        const at = iso();
        s.light.question = { text: question, options, asked_at: at };
        const text = `${question}\nOpções:\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
        Object.assign(s, { status: 'blocked', blocked_reason: text, updated_at: at });
        note(s, 'implement', text, at);
        return undefined;
    });
    return res.ok ? { ok: true, message: 'Pergunta registrada. Pare aqui: a Run continua quando a pessoa responder.' } : res;
}

/** Texto da pergunta já feita e do que a pessoa respondeu, para a entrega não perguntar outra vez. */
function answerNote(state) {
    const q = state.light?.question;
    if (!q) return '';
    const since = Date.parse(q.asked_at);
    const after = (list, key) => (Array.isArray(list) ? list : []).filter(e => Date.parse(e[key]) >= since);
    const inputs = after(state.human_inputs, 'timestamp').map(e => e.content);
    const understood = after(state.human_input_interpretations, 'at').filter(e => e.action === 'resume')
        .map(e => [e.understood, e.instructions].filter(Boolean).join(' '));
    const answers = [...new Set([...inputs, ...understood])];
    return `Pergunta já feita nesta Run: "${q.text}" (opções: ${q.options.join(' | ')}). ` +
        (answers.length ? `Resposta da pessoa: ${answers.join(' / ').replace(/\.+$/, '')}` : 'A Run foi retomada pela pessoa sem resposta escrita');
}

const failLines = failures => failures.map(f => `[FAIL] ${f.code}: ${f.message}`).join('\n');

/** Carimba a spec na matriz. Devolve a recusa, se a Run não está na conferência. */
function finalizeMatrix(runDir) {
    const before = stateWriter.read(runDir);
    if (!isLight(before) || before.node !== 'verify') return { ok: false, message: `A Run não está na conferência leve (nó ${before?.node}).` };
    if (fs.existsSync(path.join(runDir, acceptance.FILE))) {
        // finalize carimba a spec na matriz; se ele recusar, a conferência abaixo diz por quê.
        try { execFileSync(process.execPath, [path.join(__dirname, 'lib', 'acceptance-evidence.js'), 'finalize', runDir], { stdio: 'ignore' }); } catch { /* matriz inválida */ }
    }
    return null;
}

// Prévia do veredito, sem gravar: erro de forma na matriz não deve custar uma volta à entrega.
function cliCheck(runDir) {
    const refused = finalizeMatrix(runDir);
    if (refused) return refused;
    const { failures } = checkConference(runDir, stateWriter.read(runDir));
    return failures.length ? { ok: false, message: failLines(failures) } : { ok: true, message: 'A matriz se sustenta: rode conclude.' };
}

// `rejected`: o que reprova e não cabe num AC (restrição quebrada, teste antigo enfraquecido).
function cliConclude(runDir, { rejected = [] } = {}) {
    const refused = finalizeMatrix(runDir);
    if (refused) return refused;
    let verdict = null;
    let failures = [];
    const res = step(runDir, 'light_conclude', s => {
        if (!isLight(s) || s.node !== 'verify') return refuse(`A Run saiu da conferência leve (nó ${s.node}).`);
        const check = checkConference(runDir, s);
        check.failures.push(...rejected.map(message => ({ code: 'REJECTED', message })));
        failures = check.failures;
        verdict = applyVerdict(s, check, { runDir });
        return undefined;
    });
    if (!res.ok) return res;
    if (verdict === 'PASS') return { ok: true, message: 'PASS. Pare aqui: o fechamento é do watcher.' };
    return { ok: true, message: `${failLines(failures)}\n${verdict === 'FAIL' ? 'FAIL: a Run volta à entrega.' : 'FAIL pela segunda vez: a Run para e chama a pessoa.'} Pare aqui.` };
}

module.exports = {
    MAX_FAILURES, isLight, canStart, startLight, leaveLight, snapshotDelivery, deliveryChanged, digestOf,
    checkConference, applyVerdict, answerNote, note, cliStart, cliDeliver, cliQuestion, cliCheck, cliConclude,
};

if (require.main === module) {
    const [cmd, target, ...rest] = process.argv.slice(2);
    const values = name => rest.filter(a => a.startsWith(`--${name}=`)).map(a => a.slice(name.length + 3).trim()).filter(Boolean);
    const commands = {
        start: cliStart, deliver: cliDeliver, check: cliCheck, conclude: dir => cliConclude(dir, { rejected: values('fail') }),
        question: dir => cliQuestion(dir, { question: values('question')[0], options: values('option') }),
    };
    if (!Object.hasOwn(commands, cmd || '') || !target) {
        console.error('Uso: node scripts/light-run.js start | deliver | check | conclude <run-dir> [--fail="…"]\n     node scripts/light-run.js question <run-dir> --question="…" --option="…" --option="…"');
        process.exit(2);
    }
    // Argumento que não se entende não pode virar aprovação: um --fail perdido passaria a Run.
    const allowed = { conclude: /^--fail=\s*\S/, question: /^--(question|option)=\s*\S/ }[cmd];
    const unknown = rest.filter(a => !allowed?.test(a));
    if (unknown.length) {
        console.error(`Argumento inválido: ${unknown.join(' ')}. Use a forma --nome="texto". Nada foi gravado.`);
        process.exit(2);
    }
    let out;
    try { out = commands[cmd](path.resolve(target)); } catch (e) {
        if (!cas.isConflict(e)) throw e;
        console.error(`${e.message} Pare sem gravar mais nada.`);
        process.exit(3);
    }
    (out.ok ? console.log : console.error)(out.message);
    process.exit(out.ok ? 0 : 1);
}
