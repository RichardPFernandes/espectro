// flow-model.js — contas das telas Run, Decisão e Gates (flow.js, PRISMA_RUN_FLOW), sem DOM.
// Lê só o read model de /api/runs. O que o Espectro não grava volta null e a tela escreve
// "sem medição": nada de zero, previsão ou recomendação inventada.
// Script clássico (window.FlowModel) e módulo CommonJS (flow-model.test.js).
(root => {
  'use strict';
  const DAY = 86400000;

  // Ordem real do grafo (.graph/graph.yaml): a Revisão roda antes dos Testes.
  const STATIONS = [
    { node: 'fetch_ticket', label: 'Spec', does: 'Lê o ticket e confere a spec' },
    { node: 'plan', label: 'Plano', does: 'Lê a spec e escreve o plano' },
    { node: 'implement', label: 'Implementação', does: 'Escreve o código do plano' },
    { node: 'review', label: 'Revisão', does: 'Confere o código contra a spec' },
    { node: 'test', label: 'Testes', does: 'Escreve e roda os testes' },
    { node: 'verify', label: 'Verificação', does: 'Confere cada critério de aceite' },
    { node: 'commit', label: 'Merge', does: 'Abre o PR; o merge é seu' },
  ];
  const INDEX = Object.fromEntries(STATIONS.map((s, i) => [s.node, i]));

  // Portões que o watcher já tem hoje. `after`: fica entre esta estação e a próxima; `during`:
  // dentro da estação; nenhum dos dois: pode parar em qualquer etapa.
  const GATES = [
    // unlogged: o watcher não grava evento quando este portão para; depois da resposta não há medida.
    { id: 'spec', code: 'G-Spec', name: 'Spec completa', after: 0, unlogged: true, statuses: ['spec-invalid', 'spec-draft', 'spec-pending-approval'],
      when: 'A spec não tem problema, solução ou critérios de aceite', value: 'Seções obrigatórias da spec',
      then: 'A run para antes do plano. O Espectro sugere o que falta e você aprova', change: 'SPEC_DRAFT_AUTOGEN e SPEC_AUTO_REPAIR no .env' },
    { id: 'plan', code: 'G-Plano', name: 'Nota mínima do plano', after: 1, statuses: ['plan-escalation'],
      when: 'O plano fica abaixo da nota mínima depois das novas tentativas automáticas', value: 'Nota de 0 a 100',
      then: 'A run para antes de escrever código', change: 'PLAN_SCORE_THRESHOLD no .env' },
    { id: 'build', code: 'G-Build', name: 'Base compila', after: 1, statuses: ['pre-build-failed'],
      when: 'O projeto já não compila antes de o agente mexer nele', value: 'Compilação sem erro',
      then: 'A run para antes de escrever código', change: 'SKIP_PRE_BUILD_VALIDATION no .env' },
    { id: 'spec-change', code: 'G-SpecChange', name: 'Mudança de regra', during: 2, locked: true, statuses: ['spec-change-pending-approval', 'spec-change-rejected'],
      when: 'O agente descobre que precisa mudar um critério da spec', value: 'Qualquer mudança de critério',
      then: 'A run para. Só uma pessoa muda a regra', change: 'Regra fixa do Espectro: não desliga' },
    { id: 'churn', code: 'G-Retrabalho', name: 'Retrabalho repetido', during: 2, statuses: ['churn-escalation'],
      when: 'O mesmo arquivo é refeito em várias rodadas sem fechar', value: 'Rodadas no mesmo arquivo',
      then: 'A run para antes de mais uma rodada', change: 'CHURN_THRESHOLD no .env' },
    { id: 'drift', code: 'G-SpecMudou', name: 'Spec alterada no meio', during: 2, locked: true, statuses: ['spec-drift'],
      when: 'O arquivo da spec muda depois do plano, sem aprovação', value: 'Spec igual à que o plano leu',
      then: 'A run para até a mudança ser aprovada ou desfeita', change: 'Regra fixa do Espectro: não desliga' },
    { id: 'sql', code: 'G-Banco', name: 'SQL em banco compartilhado', locked: true, statuses: ['authorization-pending'],
      when: 'O agente precisa aplicar SQL em um banco compartilhado', value: 'Qualquer SQL desse tipo',
      then: 'A run para. O SQL só roda se você aprovar', change: 'Regra fixa do Espectro: não desliga' },
    { id: 'agent', code: 'G-Pergunta', name: 'O agente precisa de você', statuses: ['blocked', 'escalated', 'needs_human_review'],
      when: 'O agente trava, esgota as tentativas ou tem uma pergunta', value: 'Tentativas de cada etapa',
      then: 'A run para e espera a sua resposta', change: 'max_retries em .graph/graph.yaml' },
    { id: 'session', code: 'G-Sessão', name: 'Sessão interrompida', locked: true, statuses: ['session_limit', 'interrupted', 'state_corrupted'],
      when: 'A conversa do agente enche, o Espectro é desligado no meio ou o arquivo da run fica inválido', value: 'Qualquer interrupção',
      then: 'A run para e espera você retomar', change: 'Regra fixa do Espectro: não desliga' },
    { id: 'merge', code: 'G-Merge', name: 'Merge do PR', after: 5, locked: true, statuses: [],
      when: 'O PR está aberto', value: 'Sempre', then: 'O PR espera você: o agente nunca faz merge', change: 'Regra fixa do Espectro: não desliga' },
  ];
  const gateById = id => GATES.find(g => g.id === id) || null;
  const gateOfStatus = status => GATES.find(g => g.statuses.includes(status)) || null;

  const ms = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };
  const stateOf = r => r?.state || {};
  const lightOf = r => { const l = stateOf(r).light; return !!l && !l.ended_at; };
  // O status gravado vem antes do kind: run com PR que parou de novo (session_limit) espera você, e
  // state_corrupted chega como "pending" no resumo.
  const isDone = r => !gateOfStatus(stateOf(r).status) && (r.status === 'committed' || r.kind === 'completed' || r.kind === 'has_pr');
  const isWaiting = r => !!gateOfStatus(stateOf(r).status) || (!isDone(r) && ['needs_human_review', 'failed', 'awaiting_approval'].includes(r.status));

  // Recusa do QA sem pedido de correção, ou com o pedido barrado pelo watcher (qa_retry_blocked). A run já tinha
  // terminado, por isso isWaiting não a vê: conta à parte.
  const QA_BLOCKED = { destino_ocupado: 'a pasta desta run está ocupada por outra cópia dela', spec_ausente: 'a spec do ticket não foi encontrada', changelog_invalido: 'o histórico de versões da spec está inválido',
    state_fora_schema: 'o arquivo da run está fora do formato esperado', ticket_ausente: 'o ticket não foi encontrado no Redmine', worktree_ausente: 'não há pasta de trabalho para este ticket' };
  const qaStuck = r => !!r?.qaRetryPending && !!r.qaRetryBlocked;
  const qaWaiting = r => !!r && !isWaiting(r) && (qaStuck(r) || (!!r.qaRejected && !r.qaRetryPending && r.status !== 'running' && stateOf(r).status !== 'running'));
  // Só a recusa pendente: state.qa_rejection pode ser a anterior, já corrigida. Com o pedido feito e barrado, é dela mesma.
  const qaRefusal = r => r.qaCycles?.pending || (qaStuck(r) ? stateOf(r).qa_rejection : null);
  const qaSince = r => (qaStuck(r) ? ms(r.qaRetryBlocked.at) : null) ?? ms(qaRefusal(r)?.rejected_at);
  // O que a tela Decisão sabe responder ou explicar: portões, falhas e recusa do QA.
  const asksYou = r => isWaiting(r) || qaWaiting(r);
  // Sua mensagem já está na fila e é ela que destrava a parada (HUMAN_INPUT_RESUMABLE_STATUSES do watcher): falta
  // só o Espectro ler. Se ele leu e ficou na dúvida, a parada continua pedindo você.
  const replyQueued = r => !!r?.pendingHumanInput && ['blocked', 'escalated', 'spec-change-rejected'].includes(stateOf(r).status)
    && (stateOf(r).human_input_interpretations?.at?.(-1)?.action ?? 'resume') === 'resume';

  // ------------------------------------------------------------------ espera por você
  const OPENERS = { spec_change_proposed: 'spec-change', plan_escalation: 'plan', churn_escalation: 'churn', pre_build_failed: 'build',
    authorization_requested: 'sql', spec_drift: 'drift', escalation: 'agent' };
  const CLOSERS = new Set(['node_start', 'spec_change_approved', 'spec_change_rejected', 'churn_accepted', 'authorization_approved',
    'authorization_manual', 'authorization_rejected', 'spec_change_accepted', 'spec_drift_resolved', 'spec_drift_replan', 'resolved']);
  // Rejeitar responde ao portão, mas a run segue parada: começa outra espera.
  const REOPENS = { spec_change_rejected: 'spec-change', authorization_rejected: 'agent' };

  function openerOf(e) {
    // PRs irmãos divergentes (pr-status-poll.js) é aviso em run já entregue, não parada.
    if (e.type === 'escalation' && /^PR inconsist/.test(String(e.detail || ''))) return null;
    if (e.type === 'session_stopped') return 'session';
    if (OPENERS[e.type]) return OPENERS[e.type];
    if (e.type !== 'checkpoint') return null;
    const detail = String(e.detail || '');
    const status = (detail.match(/status: ([\w-]+)/) || [])[1];
    if (status) return gateOfStatus(status)?.id || null;
    return /NOT_STARTED|: blocked \(/.test(detail) ? 'agent' : null;
  }
  const closes = e => CLOSERS.has(e.type) || (e.type === 'human_input_interpreted' && /^resume\b/.test(String(e.detail || '')));

  // Respostas que o estado grava sem evento próprio.
  function resolutions(s) {
    return [s.unblocked?.at, s.planAccepted?.at, s.preBuildAccepted?.at, s.churnAccepted?.at, s.resumed_at]
      .filter(at => ms(at) != null).map(at => ({ type: 'resolved', at }));
  }

  // Interrupção de sessão também só fica em campo do estado.
  const interruptions = s => [s.interrupted_at, s.interruptedAt].filter(at => ms(at) != null).map(at => ({ type: 'session_stopped', at }));

  // Identifica a parada atual: muda quando a run para de novo no mesmo status.
  function stopKey(r) {
    const s = stateOf(r), opened = (Array.isArray(s.events) ? s.events : []).filter(e => e && openerOf(e)).at(-1);
    return [s.status, r.preBuild?.at, s.interrupted_at, s.interruptedAt, s.churnReport?.detectedAt, s.spec_change_pending?.id, s.spec_change_rejected?.rejected_at,
      s.spec_draft?.since, s.spec_pending_approval?.posted_at, s.pending_authorization?.id, s.light?.question?.asked_at, opened?.ts || opened?.at,
      (s.human_input_interpretations || []).at(-1)?.at, r.qaCycles?.pending?.rejected_at, r.qaRetryPending ? r.qaRetryBlocked?.at : ''].map(v => v || '').join('|');
  }

  // Quando a parada atual começou, para o portão que não grava evento.
  function stoppedSince(r) {
    const s = stateOf(r);
    const at = { 'spec-draft': s.spec_draft?.since, 'spec-pending-approval': s.spec_pending_approval?.posted_at,
      'spec-change-pending-approval': s.spec_change_pending?.timestamp, 'spec-change-rejected': s.spec_change_rejected?.rejected_at,
      session_limit: s.interrupted_at, interrupted: s.interruptedAt }[s.status]
      || (s.status === 'blocked' ? s.light?.question?.asked_at : null);
    return ms(at) ?? ms(r.updatedAt);
  }

  // Cada parada: { gate, from, to, ms }. `to: null` = ainda esperando. Parada sem fim gravado fica
  // com ms null e não entra em soma nem mediana. É tempo corrido (noite e fim de semana contam).
  function waits(r, now = Date.now()) {
    const s = stateOf(r);
    const list = [...(Array.isArray(s.events) ? s.events.filter(e => e && typeof e === 'object') : []), ...resolutions(s), ...interruptions(s)]
      .map((e, i) => ({ e, i, t: ms(e.ts || e.at) })).filter(x => x.t != null)
      .sort((a, b) => a.t - b.t || a.i - b.i);
    const out = [];
    let open = null;
    const close = t => { out.push({ gate: open.gate, from: open.from, to: t, ms: t - open.from }); open = null; };
    for (const { e, t } of list) {
      if (open && closes(e)) close(t);
      const gate = REOPENS[e.type] || openerOf(e);
      if (!gate || open?.gate === gate) continue;
      if (open) close(t);
      open = { gate, from: t };
    }
    const current = isWaiting(r) ? gateOfStatus(s.status)?.id || null : null;
    if (current) {
      if (open && open.gate !== current) { close(Math.max(open.from, Math.min(now, stoppedSince(r) ?? now))); }
      const from = open ? open.from : stoppedSince(r);
      out.push({ gate: current, from, to: null, ms: from == null ? null : Math.max(0, now - from) });
    } else if (open) out.push({ gate: open.gate, from: open.from, to: null, ms: null, unknownEnd: true });
    return out;
  }
  const waitingNow = (r, now) => waits(r, now).find(w => w.to == null && !w.unknownEnd) || null;

  function median(xs) {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Tempo por portão numa janela (7 dias). total só conta a parte dentro da janela; a mediana usa
  // as paradas já respondidas que começaram nela.
  function yourTime(runs, now = Date.now(), days = 7) {
    const since = now - days * DAY;
    const all = [];
    for (const r of runs) for (const w of waits(r, now)) all.push({ ...w, run: r });
    const inWindow = all.filter(w => w.from != null && w.from <= now && (w.to ?? now) >= since && (!w.unknownEnd || w.from >= since));
    const spent = w => (w.ms == null ? 0 : (w.to ?? now) - Math.max(w.from, since));
    const rows = GATES.filter(g => g.id !== 'merge').map(g => {
      const mine = inWindow.filter(w => w.gate === g.id);
      // Sem parada vista em portão que não grava evento, não dá para dizer que foram zero.
      return { gate: g, stops: g.unlogged && !mine.length ? null : mine.length, open: mine.filter(w => w.to == null && !w.unknownEnd).length,
        total: mine.some(w => w.ms != null) ? mine.reduce((a, w) => a + spent(w), 0) : null,
        median: median(mine.filter(w => w.to != null && w.from >= since).map(w => w.ms)) };
    });
    const measured = rows.filter(x => x.total != null);
    const by = key => [...rows].filter(x => x[key]).sort((a, b) => b[key] - a[key])[0] || null;
    return { days, rows, stops: inWindow.length, total: measured.length ? measured.reduce((a, x) => a + x.total, 0) : null,
      slowest: by('median'), most: by('stops'), recent: [...inWindow].sort((a, b) => b.from - a.from) };
  }

  // Run da prévia de Gates aberta pelo menu: a mais recente que está rodando ou esperando. null sem nenhuma.
  const previewRun = runs => runs.filter(r => isWaiting(r) || (r.status === 'running' && !isDone(r))).sort((a, b) => (ms(b.updatedAt) || 0) - (ms(a.updatedAt) || 0))[0] || null;

  // Fila "Decidir": quem espera há mais tempo primeiro.
  function queue(runs, now = Date.now()) {
    return runs.filter(isWaiting).map(run => { const w = waitingNow(run, now); return { run, gate: w ? gateById(w.gate) : null, since: w?.from ?? stoppedSince(run) }; })
      .sort((a, b) => (a.since ?? now) - (b.since ?? now));
  }

  // Tudo o que a tela Decisão responde: a fila acima e as recusas do QA, também de run arquivada.
  function asks(runs, now = Date.now()) {
    return [...queue(runs.filter(r => !r.archived), now), ...runs.filter(qaWaiting).map(run => ({ run, gate: null, since: qaSince(run) }))]
      .sort((a, b) => (a.since ?? now) - (b.since ?? now));
  }

  // ------------------------------------------------------------------ trilha
  // Mesmos formatos que extractPrs() de server.js aceita: um PR só, ou um por repositório.
  const prOf = (repo, x) => {
    const v = typeof x === 'string' ? { url: x } : x || {}, url = v.url || v.pr_url || v.links?.html?.href || null;
    return { repo: repo || v.repo || '', url, id: v.id ?? v.number ?? (/\/pull(?:-requests?)?\/(\d+)/.exec(url || '') || [])[1] ?? null, status: String(v.status || v.state || '').toUpperCase() || null, openedAt: v.opened_at || null, checkedAt: v.last_checked_at || null };
  };
  function prEntries(s) {
    const pr = s.pull_request;
    if (typeof pr === 'string') return [['', { url: pr }]];
    if (!pr || typeof pr !== 'object') return [];
    const flat = pr.links || ['url', 'pr_url', 'number', 'id'].some(k => k in pr && typeof pr[k] !== 'object');
    return flat ? [['', pr]] : Object.entries(pr);
  }
  const pullRequests = s => prEntries(s).map(([repo, x]) => prOf(repo, x)).filter(p => p.url || p.id);
  // Os de agora e os que cada tentativa anterior abriu.
  function prHistory(s) {
    const seen = new Set(), list = v => (Array.isArray(v) ? v : []);
    return [...prEntries(s).flatMap(([repo, x]) => [prOf(repo, x), ...list(x?.previous).map(p => prOf(repo, p))]), ...list(s.pull_request_history).map(p => prOf('', p))]
      .filter(p => { const k = p.url || `${p.repo}#${p.id}`; return (p.url || p.id) && !seen.has(k) && seen.add(k); });
  }
  // merged | handed_back | declined (todos fechados sem merge) | open | null
  function prState(r) {
    const s = stateOf(r);
    if (s.status === 'fully_merged') return 'merged';
    if (s.status === 'handed_back_qa') return 'handed_back';
    if (r.status !== 'committed' || !(r.pr_url || s.pull_request)) return null;
    const list = pullRequests(s), closed = p => ['DECLINED', 'SUPERSEDED'].includes(p.status);
    return list.some(closed) && list.every(p => closed(p) || p.status === 'MERGED') ? 'declined' : 'open';
  }
  function currentIndex(r) {
    if (r.status === 'committed') return STATIONS.length - 1;
    if (r.node in INDEX) return INDEX[r.node];
    const last = [...(stateOf(r).history || [])].reverse().find(n => n in INDEX);
    return last ? INDEX[last] : 0;
  }

  // { stations: [{ node, label, state }], gates: [{ ...gate, state }], at, stopped }
  // estação: done | now | next | waiting (parou aqui) | skipped (Run Leve não roda)
  // portão: passed | armed | stopped | skipped | declined (só o G-Merge: PR fechado sem merge)
  // Sem run (null): o caminho que toda run faz, sem marca nenhuma.
  function trail(r) {
    if (!r) return { stations: STATIONS.map((st, i) => ({ ...st, index: i, state: 'next' })), gates: GATES.map(g => ({ ...g, state: 'armed' })), at: 0, stopped: null, light: false };
    const s = stateOf(r), pr = prState(r), waiting = isWaiting(r);
    const stopped = waiting ? gateOfStatus(s.status) : pr === 'open' ? gateById('merge') : null;
    const cur = currentIndex(r);
    const between = waiting && stopped && stopped.after != null && stopped.id !== 'spec';
    const light = lightOf(r);
    const stations = STATIONS.map((st, i) => {
      let state = i < cur ? 'done' : 'next';
      if (light && (st.node === 'plan' || st.node === 'review')) state = 'skipped';
      else if (pr === 'merged') state = 'done';
      else if (between) state = i <= stopped.after ? 'done' : 'next';
      else if (i === cur) state = pr === 'open' || pr === 'declined' ? 'waiting' : pr === 'handed_back' ? 'done' : waiting ? 'waiting' : r.status === 'running' ? 'now' : r.status === 'committed' ? 'done' : 'next';
      return { ...st, index: i, state };
    });
    const past = new Set(waits(r).filter(w => w.to != null).map(w => w.gate));
    const gates = GATES.map(g => {
      const edge = g.after ?? g.during;
      let state = 'armed';
      if (stopped?.id === g.id) state = 'stopped';
      else if (edge == null) state = past.has(g.id) ? 'passed' : 'armed';
      else if (stations[Math.min(edge + 1, 6)].state !== 'next' && stations[edge].state === 'done') state = 'passed';
      else if (stopped && between && g.after != null && g.after < stopped.after) state = 'passed';
      if (light && g.id === 'plan') state = 'skipped';
      // Merge só passou com o PR mesclado; run devolvida ao QA não tem PR.
      if (g.id === 'merge' && state !== 'stopped') state = pr === 'merged' ? 'passed' : pr === 'handed_back' ? 'skipped' : pr === 'declined' ? 'declined' : 'armed';
      return { ...g, state };
    });
    // stopped sai da lista com o estado, como os outros portões: a tela Gates mostra os dois.
    return { stations, gates, at: cur, stopped: gates.find(g => g.id === stopped?.id) || null, light };
  }

  // Próximo portão à frente da run (só os que têm lugar fixo na trilha).
  function nextGate(r) {
    const t = trail(r);
    if (t.stopped) return t.stopped;
    if (isDone(r)) return null;
    return t.gates.filter(g => g.state === 'armed' && (g.after ?? g.during) >= t.at)
      .sort((a, b) => (a.after ?? a.during - 0.5) - (b.after ?? b.during - 0.5))[0] || null;
  }
  function nextStation(r) {
    const t = trail(r);
    if (isDone(r)) return null;
    return t.stations.find(st => st.state === 'next') || null;
  }

  // Valor real do portão nesta run, quando o Espectro o gravou; senão, o padrão do código.
  function gateValue(g, r) {
    const s = stateOf(r);
    if (g.id === 'plan') {
      const min = typeof s.planScoreThreshold === 'number' ? s.planScoreThreshold : null;
      return { text: `mínimo ${min ?? 60} de 100${min == null ? ' (padrão)' : ''}`, now: typeof s.planScore === 'number' ? `esta run tirou ${Math.round(s.planScore)}` : null };
    }
    if (g.id === 'churn') {
      const n = typeof s.churnReport?.threshold === 'number' ? s.churnReport.threshold : null;
      return { text: `${n ?? 3} rodadas${n == null ? ' (padrão)' : ''}`, now: null };
    }
    if (g.id === 'build' && r?.preBuild) {
      return { text: g.value, now: { passed: 'esta run compilou', failed: `esta run tem ${r.preBuild.errors.length} erro(s)`, skipped: 'pulado nesta run' }[r.preBuild.status] || null };
    }
    return { text: g.value, now: null };
  }

  // Tempo corrido da run: agentes (medido), espera pela pessoa (gravada) e o resto. null sem começo gravado.
  function timeSplit(r, now = Date.now()) {
    const from = ms(stateOf(r).started_at), open = !isDone(r), to = open ? now : ms(r.updatedAt);
    if (from == null || to == null || to <= from) return null;
    const total = to - from, t = stateOf(r).cost_tracking?.totals?.duration_ms;
    // O acumulador nasce em 0: zero aqui é duração que ninguém mediu.
    const work = typeof t === 'number' && t > 0 ? Math.min(t, total) : null;
    const list = waits(r, now), known = Math.min(total - (work || 0), list.reduce((a, w) => a + (w.ms || 0), 0));
    // Uma parada sem fim gravado deixa a sua parte sem medição: o que se sabe dela fica no resto.
    const you = list.some(w => w.ms == null) ? null : known;
    return { total, work, you, rest: work == null ? null : total - work - (you || 0), open };
  }
  // Custo acumulado por tentativa. null se faltar hora ou custo em alguma, ou se a soma não bater com o total.
  function costCurve(r, total) {
    const list = Array.isArray(stateOf(r).transcripts) ? stateOf(r).transcripts : [];
    const pts = list.map(t => ({ t: ms(t?.finishedAt), usd: t?.tokenUsage?.cost_usd }));
    if (pts.length < 3 || !total || pts.some(p => p.t == null || typeof p.usd !== 'number')) return null;
    let sum = 0;
    const out = pts.sort((a, b) => a.t - b.t).map(p => ({ t: p.t, usd: (sum += p.usd) }));
    return Math.abs(sum - total) / total > 0.02 ? null : out;
  }

  // ------------------------------------------------------------------ critérios de aceite
  // data: GET /api/runs/:taskId/acceptance. Sem /test ainda, status null = "sem prova".
  function criteria(data) {
    const acs = Array.isArray(data?.acs) ? data.acs : [];
    const isTest = e => /test$/.test(String(e.type || ''));
    // Cada teste conta uma vez, mesmo provando dois critérios: a mesma conta do modal das etapas.
    const seen = new Map();
    for (const e of acs.flatMap(a => (a.evidence || []).filter(isTest))) { const key = e.test || e.description || e; seen.set(key, (seen.get(key) ?? true) && e.result === 'PASS'); }
    const tests = [...seen.values()];
    return { total: acs.length, proved: acs.filter(a => a.status === 'PASS').length, failed: acs.filter(a => a.status === 'FAIL').length,
      measured: acs.some(a => a.status), stale: data?.stale === true,
      tests: tests.length, testsPassed: tests.filter(Boolean).length };
  }

  // ------------------------------------------------------------------ decisão
  function qaDecision(r) {
    const base = { gate: null, options: [], details: [], note: false, mode: 'choose', steps: [] };
    const quote = String(qaRefusal(r)?.note || '').trim();
    if (qaStuck(r)) {
      return { ...base, mode: 'outside', quote, question: 'O pedido de correção do QA está parado',
        why: `O Espectro não conseguiu começar: ${QA_BLOCKED[r.qaRetryBlocked.reason] || 'o motivo gravado não é conhecido'}.`,
        steps: ['Resolva o que está acima.', 'O Espectro tenta de novo sozinho no próximo ciclo. Não precisa pedir outra vez.'] };
    }
    return { ...base, quote, question: 'O QA recusou a entrega. Mandar corrigir?', why: quote ? 'O comentário do QA está abaixo e vai junto para o agente.' : 'O comentário do QA não está gravado nesta run. Leia no ticket, no Redmine, antes de mandar corrigir.',
      options: [{ id: 'fix', title: 'Mandar corrigir', text: 'O agente volta para a Implementação nesta mesma run, com o comentário do QA.', next: 'O ticket muda na hora no Redmine: sai de Recusa QA e volta para desenvolvimento', action: 'qa' }] };
  }
  // { gate, question, why, options: [{ id, title, tag, text, next, action }], note, mode, details }
  // action: approve | reject | churn | prebuild | aifix | resume | message | qa
  // mode: 'choose' (cartões), 'write' (resposta livre), 'sql' (caixa de autorização) ou 'outside'
  // (não há como responder pelo dashboard: `steps` diz onde).
  function decision(r) {
    const s = stateOf(r);
    if (qaWaiting(r)) return qaDecision(r);
    if (!isWaiting(r)) return null;
    const station = STATIONS[currentIndex(r)].label;
    const base = { gate: gateOfStatus(s.status), options: [], details: [], note: false, mode: 'choose', why: '', steps: [] };
    const last = Array.isArray(s.human_input_interpretations) ? s.human_input_interpretations.at(-1) : null;
    const doubt = last && last.action !== 'resume' ? last.question || last.reply || '' : '';
    switch (s.status) {
      case 'spec-change-pending-approval': {
        const p = s.spec_change_pending || {};
        const acs = (p.ac_affected || []).join(', ');
        return { ...base, note: true, published: !!p.posted_at, details: ['why'],
          question: acs ? `A regra do ${acs} muda ou fica como está?` : 'A regra da spec muda ou fica como está?',
          why: p.rationale || 'O agente encontrou uma decisão que muda a spec e não pode escolher sozinho.',
          options: [
            { id: 'change', title: 'Mudar a regra', tag: 'Proposta do agente', text: p.proposed_behavior || 'O Espectro não gravou o texto da proposta.', next: 'A spec ganha a mudança e a run volta para o Plano', action: 'approve' },
            { id: 'keep', title: 'Manter como está', tag: 'Spec atual', text: p.previous_behavior || 'O critério continua com o texto que está na spec.', next: 'A spec não muda. Escreva na nota como seguir, senão a run continua parada', action: 'reject' },
          ] };
      }
      case 'spec-change-rejected':
        return { ...base, mode: 'write', details: ['why'], question: 'Você manteve a regra. Como a run deve seguir?',
          why: doubt || 'A spec não mudou. A run só volta a andar quando você disser o que fazer.',
          quick: ['Implemente a spec como está.', 'Faça só a parte que cabe na spec atual e anote o que ficou de fora.'] };
      case 'spec-draft':
      case 'spec-pending-approval': {
        const draft = s.status === 'spec-draft';
        return { ...base, details: ['spec'], mustRead: true,
          question: draft ? 'A spec que o Espectro escreveu está certa?' : 'O que o Espectro completou na spec está certo?',
          why: draft ? 'Ela saiu dos campos do ticket. A run só começa depois da sua leitura.' : 'Faltavam partes na spec e a IA escreveu uma sugestão. Leia antes de aprovar.',
          options: [
            { id: 'ok', title: 'Está certa', text: 'O texto da spec representa o que você quer.', next: 'A run segue no próximo ciclo do Espectro', action: 'approve' },
            { id: 'edit', title: 'Quero corrigir antes', text: 'Você ajusta o arquivo da spec e depois volta aqui para aprovar.', next: 'Copia o caminho do arquivo. A run continua parada', action: 'copy',
              copy: (draft ? s.spec_draft?.spec_path : s.spec_pending_approval?.draft_path) || '' },
          ] };
      }
      case 'churn-escalation': {
        const files = s.churnReport?.files || [];
        return { ...base, details: ['why'],
          question: 'O agente refez o mesmo código várias vezes. Tentar mais uma?',
          why: `${files.length === 1 ? '1 arquivo foi refeito' : `${files.length} arquivos foram refeitos`} em ${s.churnReport?.threshold ?? 3} rodadas ou mais sem fechar. Costuma ser regra pouco clara na spec.`,
          options: [
            { id: 'again', title: 'Deixar tentar de novo', text: 'Você aceita o retrabalho e a contagem de rodadas recomeça do zero.', next: 'A Implementação roda no próximo ciclo', action: 'churn' },
            { id: 'clarify', title: 'Esclarecer a regra antes', text: 'Você explica o que o agente não está entendendo e ele tenta com isso.', next: 'A Implementação roda com a sua explicação', action: 'churn', needsNote: true },
          ], note: true };
      }
      case 'pre-build-failed': {
        const n = r.preBuild?.errors?.length ?? (s.preBuildErrors || []).length;
        return { ...base, details: ['why'], question: 'O projeto já não compilava antes do agente. O que fazer?',
          why: n === 1 ? '1 erro de compilação que não veio desta run.' : `${n} erros de compilação que não vieram desta run.`,
          options: [
            { id: 'retry', title: 'Já corrigi, compilar de novo', text: 'O Espectro compila outra vez a pasta do ticket.', next: 'Se compilar, a run segue sozinha', action: 'prebuild' },
            { id: 'ai', title: 'Pedir para a IA corrigir', text: 'Um agente tenta corrigir só os erros de compilação.', next: 'Ele trabalha agora e o Espectro compila no fim', action: 'aifix' },
            { id: 'accept', title: 'Seguir com o erro', text: 'Para quando corrigir a compilação é o próprio trabalho do ticket.', next: 'Copia “aceito”. Comente isso no ticket e a run segue', action: 'copy', copy: 'aceito' },
          ] };
      }
      case 'authorization-pending':
        return { ...base, mode: 'sql', question: 'Pode aplicar este SQL no banco?', why: s.pending_authorization?.summary || 'O agente não aplica SQL em banco compartilhado sozinho.' };
      case 'session_limit':
        if (s.resume_count >= 3) {
          return { ...base, mode: 'outside', question: 'A conversa do agente encheu de novo. Como seguir?', why: `Ele parou em ${station} e já usou as 3 retomadas que o dashboard permite.`,
            steps: ['Confira o que ficou pronto na pasta da run. O trabalho pode ser grande demais para um ticket só.', 'Para continuar mesmo assim, volte o status para in_progress no state.json.'] };
        }
        return { ...base, question: 'A conversa do agente encheu. Retomar de onde parou?',
          why: `Ele parou em ${station} por limite de contexto. Já foram ${Number.isInteger(s.resume_count) ? s.resume_count : 0} de 3 retomadas.`,
          options: [{ id: 'resume', title: 'Retomar', text: 'Um agente novo continua com o que já foi feito.', next: `${station} roda de novo agora`, action: 'resume' }] };
      case 'plan-escalation':
        return { ...base, mode: 'outside', details: ['why'], question: 'O plano ficou abaixo da nota. Seguir mesmo assim?',
          why: `O plano tirou ${s.planScore ?? '?'} e o mínimo é ${s.planScoreThreshold ?? 60}.`,
          steps: ['Para seguir com este plano, comente “aceito” no ticket.', 'Para melhorar o plano, edite o plan.md na pasta da run (em run antiga sem ele, o handoff.md). O Espectro avalia de novo sozinho.'], copy: 'aceito' };
      case 'spec-invalid':
        return { ...base, mode: 'outside', question: 'A spec do ticket precisa de ajuste', why: 'Falta problema, solução ou critério de aceite, ou um critério está marcado com [PENDING_CLARIFICATION].',
          steps: ['Complete o que falta no ticket ou no arquivo da spec e tire a marca do critério já esclarecido. O Espectro confere de novo sozinho.'] };
      case 'spec-drift':
        return { ...base, mode: 'outside', question: 'A spec mudou no meio da run. Qual versão vale?', why: s.spec_drift?.reason || 'O arquivo da spec está diferente do que o plano leu.',
          steps: ['Para ficar com a versão antiga, desfaça a mudança no arquivo da spec. A run segue sozinha.', 'Para ficar com a nova, aprove no state.json, como explica o comentário do Espectro no ticket.'] };
      case 'state_corrupted':
        return { ...base, mode: 'outside', question: 'O arquivo desta run está inválido', why: 'O Espectro não confia no estado gravado e não despacha mais nada até alguém corrigir.',
          steps: ['Corrija o state.json na pasta da run. O erro e a cópia de segurança estão em state_error.', 'Volte o status para o valor certo e apague state_error.'] };
      case 'blocked':
      case 'escalated': {
        // Ticket barrado antes de virar run (server.js): não há agente para ler a resposta.
        if (r.pretask) {
          const b = s.routing_admission_blocked || {};
          return { ...base, mode: 'outside', question: 'O Espectro não consegue começar este ticket', why: [b.cause, b.detail].filter(Boolean).join(': ') || 'A configuração de modelos barrou o ticket.',
            steps: [b.transient ? 'O bloqueio é passageiro: o Espectro tenta de novo sozinho.' : 'Corrija .claude/model-routing.json no projeto. O Espectro tenta de novo sozinho.'] };
        }
        const q = s.light?.question;
        // A pergunta da Run Leve só vale enquanto ninguém a respondeu.
        if (s.status === 'blocked' && q?.text && q.options?.length && !(ms(s.unblocked?.at) > ms(q.asked_at))) {
          return { ...base, note: true, question: q.text, why: doubt || 'O agente não achou a resposta na spec e só pode perguntar uma vez.',
            // Resposta curta vira o título do cartão; a longa fica no corpo.
            options: q.options.map((o, i) => ({ id: `q${i}`, title: o.length <= 70 ? o : `Opção ${i + 1}`, text: o.length <= 70 ? '' : o, next: 'A run segue com essa resposta', action: 'message', message: o })) };
        }
        const note = [...(s.agent_log || [])].reverse().find(a => a?.note)?.note;
        return { ...base, mode: 'write', details: ['why'], question: `O agente parou em ${station}. O que ele deve fazer?`,
          why: doubt || s.blocked_reason || note || 'O agente não deixou o motivo gravado. O log da run mostra o que ele fez.',
          quick: ['Pode seguir com o plano atual.', 'Faça só o mínimo para o critério de aceite e deixe o resto anotado.'] };
      }
      default:
        return { ...base, mode: 'outside', question: `A run parou em ${station} e precisa de conferência manual`,
          why: s.status === 'interrupted' ? 'O Espectro foi desligado no meio desta etapa.' : 'Esta parada não aceita resposta pelo dashboard.',
          steps: ['Confira a pasta da run e, se estiver tudo certo, volte o status para in_progress no state.json.'] };
    }
  }

  // Texto único enviado ao agente: a opção escolhida e a nota.
  function messageFor(option, note) {
    return [option?.message, String(note || '').trim()].filter(Boolean).join('\n\n');
  }

  function dur(v) {
    if (v == null || !Number.isFinite(v)) return null;
    const m = Math.floor(v / 60000);
    if (m < 1) return 'menos de 1 min';
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    if (h < 48) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
    const d = Math.floor(h / 24);
    return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
  }

  const api = { previewRun, STATIONS, GATES, gateById, gateOfStatus, isWaiting, isDone, waits, waitingNow, stopKey, yourTime, queue, qaWaiting, qaSince, asksYou, replyQueued, asks, trail, nextGate, nextStation, gateValue, criteria, timeSplit, costCurve, decision, messageFor, prState, currentIndex, dur, pullRequests, prHistory };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FlowModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
