// home-model.js — contas da tela Início (home.js, PRISMA_RUN_FLOW), sem DOM: a fila de quem espera a pessoa,
// as runs andando, o custo de hoje e os últimos fatos. Só lê /api/runs e /api/pending-tickets; o que o Espectro
// não grava volta null e a tela diz isso. Script clássico (window.HomeModel) e módulo CommonJS (home-model.test.js).
(root => {
  'use strict';
  const isModule = typeof module !== 'undefined' && module.exports;
  const F = isModule ? require('./flow-model.js') : root.FlowModel;
  const Clock = isModule ? require('./node-clock.js') : root.NodeClock;
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

  const ms = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };
  const stateOf = r => r?.state || {};
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  const atOf = e => ms(e.ts || e.at);

  // Tipos da fila, por prioridade: com dois motivos no mesmo ticket, vale o primeiro.
  const KINDS = {
    decision: { label: 'Decisão', button: 'Decidir', rank: 0 },
    failure: { label: 'Falha', button: 'Ver e decidir', rank: 0 },
    qa: { label: 'Recusa do QA', button: 'Ver e mandar corrigir', rank: 1 },
    declined: { label: 'PR recusado', button: 'Abrir PR', rank: 2 },
    pr: { label: 'PR para mesclar', button: 'Abrir PR', rank: 3 },
    ticket: { label: 'Antes da run', button: 'Como resolver', rank: 4 },
  };

  // Texto de agente em uma linha. Com comando, arquivo, variável ou nome interno no meio, vale o texto da tela.
  const CODE = /[`{}<>]|\b\w+_\w+|\w\s*=\s*["'\w]|\b[\w-]+\.(?:json|jsx?|tsx?|java|py|sh|sql|md|ya?ml|env|html|s?css|xml)\b|(?:^|[\s(])~?\/[\w.-]+|\b(?:npm|npx|pnpm|yarn|git|mvn|node|docker)\s+\w|\[[A-Z_]{4,}\]|\b(?:status|node): |\b(?:NOT_STARTED|UNKNOWN|STALE|FAIL|PASS|BLOCKED)\b/;
  function plain(text, fallback) {
    const line = String(text || '').split('\n').map(l => l.replace(/^[\s#>*-]+/, '').replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim()).find(Boolean);
    return line && !CODE.test(line) ? line : fallback;
  }

  // PRs de agora (os das tentativas antigas ficam em previous[] e não contam).
  function prsOf(r) {
    const list = F.pullRequests(stateOf(r));
    return (list.length || !r.pr_url ? list : [{ repo: '', url: r.pr_url }]).map(p => ({ ...p, url: /^https?:\/\//i.test(p.url || '') ? p.url : null, openedAt: ms(p.openedAt), checkedAt: ms(p.checkedAt) }));
  }
  const CLOSED = ['DECLINED', 'SUPERSEDED', 'MERGED'];
  // O botão abre o primeiro PR; com mais de um, todos vão também por nome.
  const linksOf = prs => (prs.length > 1 ? prs.filter(p => p.url).map((p, i) => ({ name: p.repo || `PR ${p.id || i + 1}`, url: p.url })) : []);
  function prItem(r) {
    if (!['open', 'declined'].includes(F.prState(r))) return null;
    const prs = prsOf(r), open = prs.filter(p => !CLOSED.includes(p.status)), refused = prs.filter(p => p.status === 'DECLINED');
    const lost = refused.length ? refused : !open.length && prs.every(p => p.status === 'SUPERSEDED') ? prs : [];
    if (lost.length) {
      const seen = lost.map(p => p.checkedAt).filter(t => t != null);
      return { kind: 'declined', since: null, seenAt: seen.length ? Math.max(...seen) : null, url: lost.find(p => p.url)?.url || null,
        question: lost.length > 1 ? `${lost.length} PRs foram recusados. Como seguir?` : 'O PR foi recusado. Como seguir?', links: linksOf(lost),
        reason: `${lost.length > 1 ? 'Eles foram fechados' : 'Ele foi fechado'} sem merge, e a run não segue sozinha a partir daí.` };
    }
    if (!open.length) return null;
    const opened = open.map(p => p.openedAt).filter(t => t != null);
    const commit = list(stateOf(r).events).filter(e => e.type === 'node_end' && e.node === 'commit').map(atOf).filter(t => t != null);
    return { kind: 'pr', since: opened.length ? Math.min(...opened) : commit.at(-1) ?? ms(r.updatedAt), url: open.find(p => p.url)?.url || null,
      question: open.length > 1 ? `Os ${open.length} PRs estão prontos. Pode mesclar?` : 'O PR está pronto. Pode mesclar?',
      reason: stateOf(r).pr_status === 'draft' ? `${open.length > 1 ? 'Estão' : 'Está'} em rascunho no Bitbucket: tire do rascunho para mesclar.` : 'Os agentes terminaram o trabalho. Falta só o seu merge.',
      links: linksOf(open) };
  }
  function runItem(r, now) {
    if (F.isWaiting(r) && !r.archived) {
      const [w] = F.queue([r], now), failed = !F.gateOfStatus(stateOf(r).status) && r.status === 'failed', d = F.decision(r);
      if (failed) return { kind: 'failure', since: w.since, question: `A etapa ${F.STATIONS[F.currentIndex(r)].label} falhou. Como seguir?`, reason: 'A run não segue sozinha. A tela mostra o que conferir.' };
      return { kind: 'decision', since: w.since, question: plain(d.question, 'O agente tem uma pergunta para você'),
        reason: plain(d.why, w.gate ? `${w.gate.when}.` : 'A tela mostra o motivo da parada.') };
    }
    if (F.qaWaiting(r)) {
      const d = F.decision(r);
      return { kind: 'qa', since: F.qaSince(r), question: d.question, reason: d.quote && d.mode === 'choose' ? plain(d.quote, 'O comentário do QA está na tela de decisão.') : d.why };
    }
    return prItem(r);
  }
  function ticketItem(t) {
    const base = { kind: 'ticket', since: ms(t.since), run: null, pending: t };
    if (t.kind === 'question') return { ...base, question: 'O agente tem uma pergunta antes de começar', reason: plain(t.question, 'Ele só começa o ticket depois da sua resposta.') };
    const text = (Array.isArray(t.missing) ? t.missing : []).join('; ');
    return { ...base, question: 'A spec do ticket está incompleta. O que falta nela?', reason: text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}.` : 'A conferência da spec não passou.' };
  }

  // A fila "Aguardando você". `skip(run)`: já respondida nesta página. Cada ticket uma vez, o que espera há mais
  // tempo primeiro; sem hora gravada vai para o fim. `broken`: runs que não deu para ler.
  function queue(runs, pending = [], { now = Date.now(), skip = () => false } = {}) {
    const best = new Map(), broken = runs.filter(r => r.stateUnreadable).map(r => r.taskId);
    const add = item => {
      const old = best.get(item.key), rank = x => KINDS[x.kind].rank, age = x => x.since ?? Infinity;
      if (!old || rank(item) < rank(old) || (rank(item) === rank(old) && age(item) < age(old))) best.set(item.key, item);
    };
    for (const r of runs) {
      try {
        const item = skip(r) ? null : runItem(r, now);
        if (item) add({ ...item, run: r, pending: null, key: ticketKey(r) });
      } catch { broken.push(r.taskId); }
    }
    // Com run andando ou esperando, a pendência de antes dela já passou (o arquivo pode sobrar).
    const live = new Set(runs.filter(r => !r.archived).map(ticketKey));
    for (const t of pending) if (!live.has(`t${t.ticketId}`)) add({ ...ticketItem(t), key: `t${t.ticketId}` });
    const items = [...best.values()].sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || a.key.localeCompare(b.key));
    return { items, broken };
  }
  function ticketKey(r) {
    const id = r.ticketId ?? stateOf(r).redmine_ticket?.id;
    return id != null ? `t${id}` : `r${r.taskId}`;
  }

  // Âmbar a partir de 1 hora de espera, vermelho a partir de 1 dia, em tempo corrido.
  const ageTone = (since, now = Date.now()) => (since == null ? '' : now - since >= DAY ? 'fail' : now - since >= HOUR ? 'wait' : '');

  // ------------------------------------------------------------------ rodando agora
  const WORK = { fetch_ticket: 'Lendo o ticket e a spec', plan: 'Escrevendo o plano', implement: 'Escrevendo o código', review: 'Revisando o código contra a spec',
    test: 'Escrevendo e rodando os testes', verify: 'Conferindo cada critério', commit: 'Preparando o PR' };
  // { list, stalled }: `stalled` parou no meio da etapa (passou do limite ou caiu) e não conta como rodando.
  function running(runs, now = Date.now()) {
    const out = [], stalled = [];
    for (const r of runs) {
      if (r.archived || r.status !== 'running' || F.asksYou(r) || F.isDone(r)) continue;
      if (Clock.interruption(stateOf(r), now)) { stalled.push(r); continue; }
      const clock = Clock.clock(stateOf(r), now), t = F.trail(r), at = t.stations[t.at];
      out.push({ run: r, stage: clock ? WORK[at.node] : `Vai começar: ${at.label}`, label: at.label, elapsed: clock ? clock.elapsedMs : null, limit: clock ? clock.timeoutMs : null,
        tone: { warn: 'wait', hot: 'fail', over: 'fail' }[clock?.level] || '', ratio: clock?.ratio ?? 0, stations: t.stations });
    }
    return { list: out.sort((a, b) => b.ratio - a.ratio || (ms(b.run.updatedAt) || 0) - (ms(a.run.updatedAt) || 0)), stalled };
  }

  // ------------------------------------------------------------------ custo de hoje
  const startOfDay = now => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // Etapa que terminou na mesma sessão de outra: a transcrição é uma só, com o nome da última. Vale o que o watcher
  // gravou em `also_covers`; sem esse registro, só a Spec divide sessão, com o Plano ou, na Run Leve, a Implementação.
  function sharedWith(s, node) {
    const nodes = s.cost_tracking?.nodes || {};
    return F.STATIONS.map(x => x.node).filter(x => x !== node && (nodes[x] ? [].concat(nodes[x].also_covers || []).includes(node) : node === 'fetch_ticket' && ['plan', 'implement'].includes(x)));
  }
  // { kind: 'none' (nada terminou hoje) | 'unmeasured' | 'ok', usd, partial }. Dia no fuso de quem olha.
  function costToday(runs, now = Date.now()) {
    const from = startOfDay(now), seen = new Set();
    let usd = 0, measured = 0, unmeasured = 0, ended = 0;
    for (const r of runs) {
      const covered = {};
      for (const t of list(stateOf(r).transcripts)) {
        const at = ms(t.finishedAt);
        if (at == null || at < from) continue;
        const cost = t.tokenUsage?.cost_usd, key = [t.nodeId, t.attempt, t.finishedAt, cost].join('|');
        covered[t.nodeId] = (covered[t.nodeId] || 0) + 1;
        if (seen.has(key)) continue; // a mesma transcrição copiada para outra run
        seen.add(key);
        if (typeof cost === 'number' && Number.isFinite(cost)) { usd += cost; measured++; } else unmeasured++;
      }
      const ends = {};
      // O fecho da Run Leve é do watcher, sem modelo: não tem custo a esperar.
      for (const e of list(stateOf(r).events)) if (e.agent !== 'watcher' && (e.type === 'node_end' || (e.type === 'node_error' && 'exit_code' in e)) && atOf(e) >= from) ends[e.node] = (ends[e.node] || 0) + 1;
      for (const [node, n] of Object.entries(ends)) {
        ended += n;
        const shared = Math.max(0, ...sharedWith(stateOf(r), node).map(x => covered[x] || 0));
        unmeasured += Math.max(0, n - Math.max(covered[node] || 0, shared));
      }
    }
    if (!measured) return { kind: ended || unmeasured ? 'unmeasured' : 'none', usd: null, partial: false };
    return { kind: 'ok', usd, partial: unmeasured > 0 };
  }

  // ------------------------------------------------------------------ o que aconteceu
  const DID = { fetch_ticket: ['começou a ler o ticket', 'terminou de ler o ticket'], plan: ['começou o plano', 'terminou o plano'], implement: ['começou a escrever o código', 'terminou de escrever o código'],
    review: ['começou a revisão', 'terminou a revisão'], test: ['começou os testes', 'terminou os testes'], verify: ['começou a conferir os critérios', 'terminou de conferir os critérios'], commit: ['começou a preparar o PR', 'terminou de preparar o PR'] };
  const LABEL = Object.fromEntries(F.STATIONS.map(s => [s.node, s.label]));
  const SAID = {
    plan_replan: 'o plano ficou abaixo da nota e vai ser refeito', plan_escalation: 'parou: o plano ficou abaixo da nota mesmo depois de refeito',
    churn_escalation: 'parou: o mesmo código foi refeito várias vezes', churn_accepted: 'o retrabalho foi aceito e a run voltou a andar', pre_build_failed: 'parou: o projeto já não compilava antes do agente',
    spec_change_proposed: 'parou: o agente quer mudar uma regra da spec', spec_change_approved: 'a mudança na spec foi aprovada', spec_change_rejected: 'a mudança na spec foi recusada e a regra ficou como estava',
    authorization_requested: 'parou: o agente pediu para aplicar SQL no banco', authorization_approved: 'o SQL no banco foi aprovado', authorization_rejected: 'o SQL no banco foi recusado',
    authorization_manual: 'o SQL foi aplicado à mão', authorization_completed: 'o SQL aprovado foi concluído', authorization_failed: 'o SQL aprovado não rodou',
    spec_drift: 'parou: a spec mudou no meio da run', spec_drift_resolved: 'a spec voltou ao texto que o plano leu', spec_change_accepted: 'a mudança na spec foi aceita e a run voltou a andar', spec_drift_replan: 'a spec mudou e o plano vai ser refeito', interrupted: 'o Espectro foi desligado no meio da etapa',
    qa_handback: 'o ticket voltou para o QA', qa_handback_failed: 'não deu para devolver o ticket ao QA', qa_retry_blocked: 'a correção pedida pelo QA não conseguiu começar', replay: 'a run foi refeita a partir de uma etapa anterior', fully_merged: 'todos os PRs foram mesclados',
  };
  // Frase de um evento de state.events, ou null: sem tradução ele fica fora da tela.
  function sentence(e) {
    const label = LABEL[e.node], detail = String(e.detail || '');
    if (e.type === 'node_start') return DID[e.node]?.[0] || null;
    if (e.type === 'node_end') return DID[e.node]?.[1] || null;
    if (e.type === 'node_retry') { const back = LABEL[(/voltando para (\w+)/.exec(detail) || [])[1]]; return label ? `a etapa ${label} não passou${back ? ` e a run voltou para ${back}` : ' e vai ser refeita'}` : null; }
    if (e.type === 'node_error') return /inválido/.test(detail) ? 'o arquivo da run ficou inválido' : /órf[ãa]o/i.test(detail) ? `a etapa${label ? ` ${label}` : ''} caiu no meio e vai recomeçar` : label ? `a etapa ${label} terminou com erro` : null;
    if (e.type === 'escalation') return /^PR inconsist/.test(detail) ? 'os PRs desta run ficaram em situações diferentes' : 'parou e chamou você';
    if (e.type === 'checkpoint') return /^Pausado|NOT_STARTED|: blocked \(/.test(detail) ? 'parou e espera você' : null;
    if (e.type === 'human_input_interpreted') return /^resume\b/.test(detail) ? 'o Espectro leu a sua resposta e retomou a run' : /^(ask|hold)\b/.test(detail) ? 'o Espectro leu a sua resposta e a run continua parada' : null;
    return Object.hasOwn(SAID, e.type) ? SAID[e.type] : null;
  }
  // A mesma frase em seguida vira uma linha com a contagem, na hora da última. O começo de cada tentativa que deu
  // no mesmo erro entra na conta dela. `list`: fatos de uma run, o mais recente primeiro.
  function squeeze(list) {
    const out = [];
    for (let i = 0; i < list.length;) {
      const f = list[i], start = f.node && f.failed ? DID[f.node]?.[0] : null;
      let n = 1, end = i + 1;
      for (let j = i + 1; j < list.length && (list[j].text === f.text || list[j].text === start); j++) if (list[j].text === f.text) { n++; end = j + 1; }
      if (n > 1 && start && list[end]?.text === start) end++;
      out.push(n > 1 ? { ...f, text: `${f.text}, ${n} vezes seguidas`, times: n } : f);
      i = end;
    }
    return out;
  }
  // [{ at, run, text }], o mais recente primeiro.
  function facts(runs) {
    const all = [];
    for (const run of runs) {
      const s = stateOf(run), events = list(s.events), seen = new Set(), out = [];
      const add = (at, text, e) => { const key = `${Math.floor(at / 1000)}|${text}`; if (at != null && text && !seen.has(key)) { seen.add(key); out.push({ at, run, text, node: e?.node || null, failed: e?.type === 'node_error' }); } };
      for (const e of events) add(atOf(e), sentence(e), e);
      for (const h of list(s.human_inputs)) add(ms(h.timestamp || h.at), 'você mandou uma mensagem para o agente');
      // Etapa que só ficou no registro do agente, sem evento próprio (run antiga).
      const logged = new Set(events.filter(e => e.type === 'node_end').map(e => e.node));
      for (const a of list(s.agent_log)) for (const n of Array.isArray(a.nodes) ? a.nodes : []) if (!logged.has(n)) add(atOf(a), DID[n]?.[1]);
      add(ms(run.qaCycles?.pending?.rejected_at), 'o QA recusou a entrega');
      all.push(...squeeze(out.sort((a, b) => b.at - a.at)));
    }
    return all.sort((a, b) => b.at - a.at);
  }

  const api = { KINDS, HOUR, DAY, plain, prsOf, queue, ageTone, running, costToday, sentence, facts, startOfDay };
  if (isModule) module.exports = api;
  else root.HomeModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
