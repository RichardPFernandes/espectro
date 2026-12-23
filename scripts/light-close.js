'use strict';
// Fechamento da Run Leve (F2.10, parte 2), sem LLM: commit, push, PR em draft com o recibo,
// ticket em "Ag Merge" e arquivamento, com os scripts que o /commit já usa. Efeito externo só
// sob o Attempt DOM06 do nó commit.
//
// Pode rodar de novo a qualquer momento: commit já feito não se repete, o push do mesmo commit
// não muda nada e o PR aberto é reaproveitado. Falha para a Run em `blocked`, com o motivo.
// Nada é escrito na memória do consumidor além da pasta da Run.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const stateWriter = require('./state-writer');
const dom06 = require('./lib/dom06-attempt');
const lightRun = require('./light-run');
const specVersion = require('./lib/spec-version');
const { buildReceipt } = require('./lib/light-receipt');

const SCRIPTS = __dirname;
const AG_MERGE = 20;
const CREDENTIALS = ['BITBUCKET_WORKSPACE', 'BITBUCKET_API_TOKEN', 'BITBUCKET_EMAIL'];

/** Processo sem shell; `input` vai ao stdin. Rejeita com o stderr na mensagem. */
function exec(cmd, args, { cwd, env = process.env, input = '', timeout = 10 * 60 * 1000 } = {}) {
    return new Promise((resolve, reject) => {
        const child = execFile(cmd, args, { cwd, env, timeout, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
            if (err) reject(new Error((stderr || stdout || err.message).trim().slice(-1500)));
            else resolve(stdout);
        });
        child.stdin.on('error', () => { /* processo que não lê o stdin */ });
        child.stdin.end(input);
    });
}

async function commitDelivery({ state, worktreePath, taskId, title, run, onCommit }) {
    const { files, digest } = state.light.delivery;
    const git = (...args) => run('git', ['--literal-pathspecs', ...args], { cwd: worktreePath });
    const list = async (...args) => (await git('-c', 'core.quotepath=false', ...args)).split('\0').filter(f => f && !/^memory(\/|$)/.test(f));
    // Mudança contra o último commit, que pode ser o de um fechamento anterior: inclui desfazer o que ele levou.
    const pending = async () => [
        ...await list('diff', '--name-only', '-z', '--no-renames', 'HEAD'),
        // Sem --exclude-standard: arquivo ignorado que a entrega pôs com `git add -f` foi conferido e vai junto.
        ...(files.length ? await list('ls-files', '--others', '-z', '--', ...files) : []),
    ];
    await git('reset', '-q');
    const toCommit = await pending();
    if (toCommit.length) {
        await git('add', '-A', '-f', '--', ...toCommit);
        await git('commit', '-q', '-m', specVersion.commitMessage(state, title));
        // Antes das conferências abaixo: se uma falhar, o commit continua reconhecido como do fechamento.
        onCommit((await git('rev-parse', 'HEAD')).trim());
    }
    // Hook de commit pode reescrever arquivo: o que entrou tem de ser o que foi conferido.
    if (lightRun.deliveryChanged(worktreePath, state.light.delivery) || (await pending()).length) {
        throw new Error(`o commit de ${taskId} não ficou igual ao que foi conferido (impressão ${digest.slice(0, 12)}); veja se um hook de commit mudou arquivos`);
    }
    const committed = (await list('diff', '--name-only', '-z', '--no-renames', state.light.delivery.merge_base, 'HEAD')).sort();
    if (committed.join('\0') !== files.join('\0')) {
        const missing = files.filter(f => !committed.includes(f));
        throw new Error(`o commit de ${taskId} não tem os mesmos arquivos da conferência (${missing.length ? `faltou ${missing.join(', ')}; está no .gitignore?` : `sobrou ${committed.filter(f => !files.includes(f)).join(', ')}`})`);
    }
    return (await git('rev-parse', 'HEAD')).trim();
}

async function repoSlug(worktreePath, repoPath, run) {
    let url = '';
    try { url = (await run('git', ['remote', 'get-url', 'origin'], { cwd: worktreePath })).trim(); } catch { /* sem remoto: nome da pasta */ }
    return path.basename(url.replace(/[/\\]+$/, '').replace(/^.*:(?!\/\/)/, '')).replace(/\.git$/, '') || path.basename(repoPath);
}

// "Ag Merge" pode exigir campo obrigatório vazio (422 com o nome do campo): "0", como no commit.md.
function requiredFields(ticket, responseBody) {
    let errors = [];
    try { errors = JSON.parse(responseBody).errors || []; } catch { return []; }
    return (ticket.custom_fields || [])
        .filter(f => f.id && f.name && !String(f.value ?? '').trim() && errors.some(e => String(e).includes(f.name)))
        .map(f => ({ id: f.id, value: '0' }));
}

async function moveTicket({ ticket, attemptFile, env, fetchImpl }) {
    const url = `${env.REDMINE_URL}/issues/${ticket.id}.json`;
    const put = issue => dom06.redmineEffect(attemptFile, { url, body: JSON.stringify({ issue }), obligationId: 'redmine_status', env, fetchImpl });
    let res = await put({ status_id: AG_MERGE });
    if (!res.ok && res.status === 422) {
        const fields = requiredFields(ticket, res.body);
        if (fields.length) res = await put({ status_id: AG_MERGE, custom_fields: fields });
    }
    if (!res.ok && !res.duplicate) throw new Error(`Redmine não aceitou "Ag Merge" (${res.status ? `HTTP ${res.status}` : res.error}): ${String(res.body || '').slice(0, 300)}`);
}

// Campo "Apontamentos Desenvolvedor" do ticket. Falha aqui não segura a entrega.
async function writeNotes({ ticket, attemptFile, env, fetchImpl, receipt, warn }) {
    const field = (ticket.custom_fields || []).find(f => f.name === 'Apontamentos Desenvolvedor');
    if (!field?.id) return;
    const url = `${env.REDMINE_URL}/issues/${ticket.id}.json`;
    const res = await dom06.redmineEffect(attemptFile, {
        url, body: JSON.stringify({ issue: { custom_fields: [{ id: field.id, value: receipt }] } }), obligationId: 'redmine_notes', env, fetchImpl,
    });
    if (!res.ok && !res.duplicate) warn(`apontamentos do ticket não gravados (${res.status || res.error})`);
}

/**
 * @param input {ticket, taskId, state, dir, worktreePath, base, repoPath, save(), appendEvent(event), sanitize(text)}
 * @returns resultado do tick: dispatched (fechou) ou skip (parou ou voltou à entrega).
 */
async function closeLightRun({ ticket, taskId, state, dir, worktreePath, base, repoPath, save, appendEvent = () => {}, sanitize = t => t, env = process.env, run = exec, fetchImpl = null }) {
    const skip = (reason, extra = {}) => ({ action: 'skip', reason, taskId, node: state.node, ...extra });
    // A conferência vale para o que está no disco agora, não para o que estava quando ela passou.
    const check = lightRun.checkConference(dir, state);
    if (check.failures.length) {
        lightRun.applyVerdict(state, check, { runDir: dir });
        save();
        console.warn(`Task ${taskId}: fechamento recusado: ${check.failures.map(f => f.code).join(', ')}.`);
        return skip('conferencia_nao_vale_mais');
    }

    const admission = dom06.prepareDispatch({ runDir: dir, node: 'commit', ticketId: ticket.id, baseBranch: base, specHash: state.spec_hash, state });
    if (!admission.dispatch) return skip(`dom06_${String(admission.attempt.result).toLowerCase()}`);
    const attemptFile = admission.attemptFile;
    const effectEnv = { ...env, REPO_PATH: repoPath, DOM06_ATTEMPT_FILE: attemptFile, DOM06_AUTHORIZE_BIN: path.join(__dirname, 'lib', 'dom06-attempt.js') };
    const warn = text => console.warn(`Task ${taskId}: ${sanitize(text)}.`);
    appendEvent({ type: 'node_start', node: 'commit', agent: 'watcher', detail: 'Fechamento da Run Leve por script' });

    try {
        const t = state.redmine_ticket || {};
        const subject = t.subject || ticket.subject;
        const sha = await commitDelivery({ state, worktreePath, taskId, title: `${ticket.id} - ${subject}`, run, onCommit: c => { state.light.commit = c; save(); } });

        const receipt = sanitize(buildReceipt({ state, matrix: check.matrix }));
        fs.writeFileSync(path.join(dir, 'recibo.md'), receipt);

        const missing = CREDENTIALS.filter(k => !String(env[k] || '').trim());
        if (missing.length) {
            warn(`commit local ${sha.slice(0, 12)} feito; sem ${missing.join(', ')}, não há push nem PR. Recibo em ${path.join(dir, 'recibo.md')}`);
        } else {
            const branch = (await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: worktreePath })).trim();
            await run(path.join(SCRIPTS, 'git-push-effect.sh'), ['push', '-u', 'origin', branch], { cwd: worktreePath, env: effectEnv });
            const slug = await repoSlug(worktreePath, repoPath, run);
            const title = `${t.tracker || ticket.tracker?.name || 'Ticket'} #${ticket.id} - ${subject}`;
            const out = await run(path.join(SCRIPTS, 'bitbucket-open-pr.sh'), [slug, branch, t.base_branch || base, title], { cwd: worktreePath, env: effectEnv, input: receipt });
            const url = out.trim().split('\n').at(-1);
            const id = Number(/\/pull-requests\/(\d+)/.exec(url)?.[1]) || null;
            const spec = specVersion.prSpecRef(state);
            Object.assign(state, {
                pull_request: { [slug]: { url, ...(id ? { id } : {}), opened_at: new Date().toISOString(), ...(spec ? { spec_version: spec.spec_version, spec_hash: spec.spec_hash } : {}) } },
                pr_status: 'draft', ...(id ? { pr_id: id } : {}),
            });
            save();
            await moveTicket({ ticket, attemptFile, env, fetchImpl });
            await writeNotes({ ticket, attemptFile, env, fetchImpl, receipt, warn });
        }
        try {
            await run(process.execPath, [path.join(SCRIPTS, 'sync-redmine-hours-live.js'), dir, '--apply'], { cwd: worktreePath, env: { ...env, REPO_PATH: repoPath } });
        } catch (e) { warn(`horas não lançadas no ticket: ${e.message}`); }
    } catch (e) {
        const reason = `Fechamento da Run Leve parou: ${sanitize(e.message)}`;
        const at = new Date().toISOString();
        Object.assign(state, { status: 'blocked', blocked_reason: reason, updated_at: at });
        lightRun.note(state, 'commit', reason, at, 'watcher');
        save();
        appendEvent({ type: 'node_error', node: 'commit', agent: 'watcher', exit_code: 1, detail: reason });
        console.error(`Task ${taskId}: ${reason}`);
        return skip('fechamento_leve_parou', { status: 'blocked' });
    }

    appendEvent({ type: 'node_end', node: 'commit', agent: 'watcher', exit_code: 0, detail: 'Fechamento da Run Leve concluído, sem LLM' });
    stateWriter.archive(dir, path.join(path.dirname(dir), '_archive', taskId), {
        operation: 'archive', actor: 'watcher',
        expect: (s => ({ expected_node: 'commit', expected_state_version: require('./cas').effectiveVersion(s), execution_id: s.execution_id ?? null }))(stateWriter.read(dir)),
        mutator: s => { Object.assign(s, { status: 'committed', history: [...(s.history || []), 'commit'], updated_at: new Date().toISOString() }); },
    });
    console.log(`Task ${taskId}: Run Leve fechada${state.pull_request ? `, PR em draft: ${Object.values(state.pull_request)[0].url}` : ' com commit local'}.`);
    return { action: 'dispatched', taskId, node: 'commit' };
}

module.exports = { closeLightRun, requiredFields };
