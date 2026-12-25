// flow.js — telas Run e Decisão, no lugar do detalhe da run, e Gates, no menu lateral (canvas "Espectro — Redesign", aprovadas em 24/12/2026).
// Só entram com PRISMA_RUN_FLOW=on (GET /api/run-flow).
// Contas e textos de cada parada em flow-model.js; aqui só HTML, eventos e chamadas à API. As
// respostas usam as rotas que o detalhe antigo já usa: nenhuma escrita nova.
// Script clássico, carregado por último; usa os globais do script principal.
(() => {
  'use strict';
  const M = window.FlowModel;
  const ICONS = {
    fetch_ticket: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4', plan: 'M4 6h16M4 12h10M4 18h13', implement: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
    review: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z', test: 'M9 3h6M10 3v6L4 20h16L14 9V3',
    verify: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', commit: 'M6 8v8M6 8a2 2 0 100-4 2 2 0 000 4zM6 20a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM18 9c0 5-12 3-12 7',
    check: 'M5 12l5 5 9-11', pause: 'M8 5v14M16 5v14', arrow: 'M5 12h14M13 6l6 6-6 6', play: 'M7 4l12 8-12 8z', lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 017 0v3',
    clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', gate: 'M12 3l9 9-9 9-9-9z', link: 'M9 15l6-6M8 9l-2 2a4 4 0 006 6l1-1M16 15l2-2a4 4 0 00-6-6l-1 1', list: 'M4 6h16M4 12h16M4 18h16',
    more: 'M5 12h.01M12 12h.01M19 12h.01', chev: 'M6 9l6 6 6-6', back: 'M19 12H5M11 18l-6-6 6-6', tune: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', compare: 'M4 4h6v16H4zM14 4h6v16h-6z',
  };
  const icon = (d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[d] || d}"/></svg>`;
  const T = window.FlowTerm;
  const LOG_MAX = 2000;
  const ORDER = M.STATIONS.map(s => s.node);
  const LABEL = Object.fromEntries(M.STATIONS.map(s => [s.node, s.label]));
  // Com o watcher parado ninguém aplica a resposta: watcher.js já mostra isso no rodapé comum.
  const WATCHER_OFF = 'O watcher está parado neste dashboard. A resposta fica guardada e só vale quando ele voltar.';
  // Mandar corrigir muda o ticket na hora: só a etapa espera.
  const WATCHER_OFF_QA = 'O watcher está parado neste dashboard. O ticket muda no Redmine na hora, mas a correção só começa quando ele voltar.';
  const watcherOff = () => $('sbWatcher')?.dataset?.tone === 'off';

  let on = false;
  const st = {
    taskId: null, screen: 'run', next: null, classic: false, tab: 'term', step: null, gate: null, html: '', modal: null, menu: false,
    pick: {}, notes: {}, msgs: {}, sent: {}, answered: {}, busy: false, error: '', read: {}, ops: {},
    log: { taskId: null, lines: [], es: null, live: false, loaded: false, error: '' }, acs: new Map(), docs: new Map(), outs: new Map(),
  };

  const all = () => [...runs.values()].filter(r => !isHidden(r) && !r.archived);
  // Quem espera uma resposta na Decisão, com as recusas do QA (também de run arquivada), sem as já respondidas.
  const asking = () => M.asks([...runs.values()].filter(r => !isHidden(r))).filter(x => !answeredOf(x.run) && !M.replyQueued(x.run));
  const numOf = r => titleOf(r).num || r.taskId;
  const usd = v => (v == null ? null : fmtUsd(v));
  const hhmm = iso => { const t = Date.parse(iso); return t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; };
  // A resposta some da tela quando a run para de novo: outra parada, ou a mesma depois de ter andado.
  function answeredOf(r) {
    const a = st.answered[r.taskId];
    if (!a) return null;
    if (!M.asksYou(r)) { a.moved = true; return a; }
    // Correção por IA cancelada ou com erro não muda a parada, mas a pergunta precisa voltar.
    const fix = r.preBuild?.aiFix, ended = a.action === 'aifix' && ['cancelled', 'error'].includes(fix?.status) && Date.parse(fix.finishedAt) >= a.at;
    if (!ended && !a.moved && a.key === M.stopKey(r)) return a;
    delete st.answered[r.taskId];
    return null;
  }
  const readKey = r => `${r.taskId}|${M.stopKey(r)}`;

  // ------------------------------------------------------------------ peças comuns
  function headHtml(r, screen) {
    const t = titleOf(r), waiting = M.asksYou(r), declined = M.prState(r) === 'declined';
    const tone = waiting || declined ? 'wait' : r.status === 'running' ? 'now' : M.isDone(r) ? 'done' : 'idle';
    const label = waiting ? 'Esperando você' : declined ? 'PR recusado' : STATUS[r.status] || r.status;
    return `<header class="fl-head">
      <nav class="fl-crumbs" aria-label="Caminho"><button type="button" class="fl-crumb" data-fl="back">Runs</button><span aria-hidden="true">/</span>
        ${t.num ? `<span class="mono fl-dim">${esc(t.num)}</span><span aria-hidden="true">/</span>` : ''}</nav>
      <h1 class="fl-title">${esc(t.text)}</h1><span class="fl-chip ${tone}"><i aria-hidden="true"></i>${esc(label)}</span>
      <span class="fl-actions">
        ${screen === 'run' ? '' : `<button type="button" class="fl-btn" data-fl="go" data-to="run">${icon('M3 12h4l3-8 4 16 3-8h4')}Ver a run<kbd>A</kbd></button>`}
        ${menuHtml()}
      </span></header>`;
  }
  // "Opções": o que é secundário na run. Os itens usam os mesmos data-fl dos botões da tela.
  const MENU = [
    ['Esta run', [['compare', 'compare', 'Comparar com outra run', 'lado a lado: tempo, custo e testes'], ['link', 'link', 'Copiar link da run', 'para mandar a alguém']]],
    ['Ver mais', [['classic', 'list', 'Detalhe completo', 'replay, transcrições, PRs e contexto']]],
    ['Configurar', [['gates', 'tune', 'Ajustar gates', 'onde as runs param e o que acontece', 'G']]],
  ];
  function menuHtml() {
    const group = ([title, items], i) => `<div role="group" aria-labelledby="fl-menu-${i}"><p id="fl-menu-${i}">${title}</p>${items.map(([act, ic, name, sub, key]) =>
      `<button type="button" role="menuitem" tabindex="-1" data-fl="${act}"><span aria-hidden="true">${icon(ic)}</span><span><b>${name}</b><small>${sub}</small></span>${key ? `<kbd>${key}</kbd>` : ''}</button>`).join('')}</div>`;
    return `<span class="fl-menu-wrap"><button type="button" class="fl-btn" id="fl-menu-btn" data-fl="menu" aria-haspopup="menu" aria-expanded="${st.menu}">${icon('more')}Opções${icon('chev', 12)}</button>${
      st.menu ? `<div class="fl-menu" id="fl-menu" role="menu" aria-labelledby="fl-menu-btn">${MENU.map(group).join('')}</div>` : ''}</span>`;
  }
  const menuItems = () => [...$('detail').querySelectorAll('[role="menuitem"]')];
  function openMenu() { st.menu = true; paint(); menuItems()[0]?.focus({ preventScroll: true }); }
  function closeMenu(focus = true) {
    if (!st.menu) return;
    st.menu = false; paint();
    if (focus) $('fl-menu-btn')?.focus({ preventScroll: true });
  }
  function switchHtml(r, screen) {
    const n = asking().length;
    const item = (id, i, label, extra = '') => `<button type="button" data-fl="go" data-to="${id}"${id === screen ? ' aria-current="step"' : ''}><span class="num fl-n">${i}</span>${label}${extra}</button>`;
    const s = r.state || {};
    return `<div class="fl-flow"><nav class="fl-switch" aria-label="Fluxo da run">${item('run', 1, 'Acompanhar')}${item('decide', 2, 'Decidir', n ? `<span class="num fl-badge" aria-label="${n} esperando você">${n}</span>` : '')}</nav>
      <span class="fl-dim">a run para · você decide · ela segue</span>
      <span class="fl-meta fl-dim">${s.started_at ? `<span>começou ${esc(when(s.started_at))}</span>` : ''}${M.trail(r).light ? '<span>Run Leve</span>' : ''}<span class="mono">${esc(r.taskId)}</span></span></div>`;
  }
  const GATE_WORD = { passed: 'passou', armed: 'armado', stopped: 'parou aqui', skipped: 'não roda', declined: 'PR recusado' };
  const dia = g => `<span class="fl-dia ${g.state}" aria-hidden="true"></span>`;
  // `shown`: gate aberto na tela Gates; na Run não há escolhido, o botão só leva até lá.
  const gateBtn = (g, shown) => `<button type="button" class="fl-gate ${g.state}" data-fl="gate" data-gate="${g.id}"${shown ? ` aria-pressed="${shown === g.id}"` : ''} aria-label="${esc(`${g.code}, ${g.name}: ${GATE_WORD[g.state]}`)}" title="${esc(`${g.name}: ${GATE_WORD[g.state]}`)}">`;

  function stationLine(r, s) {
    if (s.state === 'skipped') return 'fora da Run Leve';
    if (s.state === 'waiting') return s.node === 'commit' ? (M.prState(r) === 'declined' ? 'PR recusado' : 'PR esperando você') : 'esperando você';
    if (s.state === 'now') { const c = NodeClock.clock(r.state || {}); return c ? `há ${M.dur(c.elapsedMs)}` : 'começa no próximo ciclo'; }
    return s.state === 'done' ? spentOf(r, s.node) : '';
  }
  // "18 min · US$ 2,10 · 2 tentativas": o que a etapa gastou, só o que foi medido.
  function spentOf(r, node) {
    const n = r.state?.cost_tracking?.nodes?.[node], extra = Number(r.state?.retries?.[node]) || 0;
    return [typeof n?.duration_ms === 'number' ? M.dur(n.duration_ms) : '', typeof n?.cost_usd === 'number' ? usd(n.cost_usd) : '', extra ? `${extra + 1} tentativas` : ''].filter(Boolean).join(' · ');
  }
  // Com `shown` (tela Gates), a etapa é só o lugar no caminho: a janela dela é da Run. r null = sem marcas.
  function trailHtml(r, shown = null) {
    const t = M.trail(r);
    const cell = (s, i) => {
      const edge = t.gates.filter(g => g.after === i && (shown || g.state !== 'skipped')); // Gates mostra todos, também os que a Run Leve pula
      const during = t.gates.filter(g => g.during === i || (g.after == null && g.during == null && g.state === 'stopped' && t.at === i));
      const link = i === 6 ? '' : `<span class="fl-seg ${s.state === 'done' || s.state === 'skipped' ? (['next'].includes(t.stations[i + 1].state) && !edge.some(g => g.state === 'passed') ? 'half' : 'done') : s.state === 'now' ? 'now' : ''}" aria-hidden="true"></span>`;
      return `<li class="${s.state}">${link}${shown ? '<span class="fl-station">' : `<button type="button" class="fl-station" data-fl="stage" data-stage="${s.node}" aria-haspopup="dialog" title="Ver o que aconteceu em ${esc(s.label)}">`}<span class="fl-circle" aria-hidden="true">${icon(s.state === 'done' ? 'check' : s.state === 'waiting' ? 'pause' : s.node)}</span>
        <span class="fl-st">${esc(s.label)}</span><span class="mono fl-st-line">${esc(r ? stationLine(r, s) : '')}</span>${shown ? '</span>' : '</button>'}
        ${during.length ? `<span class="fl-during">${during.map(g => `${gateBtn(g, shown)}${dia(g)}<span class="mono">${g.code}</span>${g.locked ? icon('lock', 10) : ''}</button>`).join('')}</span>` : ''}
        ${edge.length ? `<span class="fl-edge">${edge.map(g => `${gateBtn(g, shown)}<span class="mono">${g.code}</span><small>${g.state === 'armed' ? '' : GATE_WORD[g.state]}</small>${dia(g)}</button>`).join('')}</span>` : ''}</li>`;
    };
    const anywhere = t.gates.filter(g => g.after == null && g.during == null && g.state !== 'stopped');
    return `<div class="fl-track-wrap"><ol class="fl-track" aria-label="Etapas da run">${t.stations.map(cell).join('')}</ol></div>
      <div class="fl-any"><span class="fl-dim">Em qualquer etapa</span>${anywhere.map(g => `${gateBtn(g, shown)}${dia(g)}<span class="mono">${g.code}</span>${g.locked ? icon('lock', 10) : ''}</button>`).join('')}</div>`;
  }

  const trailHead = (title, line = '', hint = 'Trilha da run · clique numa etapa para ver o que aconteceu nela, ou num gate para ver o que ele confere', id = 'fl-say') => `<div class="fl-trail-h"><div><p class="fl-dim">${hint}</p><h2 id="${id}" tabindex="-1">${esc(title)}</h2>${line}</div>
      <ul class="fl-legend" aria-label="Legenda"><li>${dia({ state: 'passed' })}passou</li><li>${dia({ state: 'armed' })}armado</li><li>${dia({ state: 'stopped' })}parou aqui</li><li>${icon('lock', 11)}não desliga</li></ul></div>`;
  // O que vem depois, pelo caminho do grafo: a próxima etapa e o portão que pode parar antes dela.
  function nextHtml(r) {
    const next = M.nextStation(r), stopped = !!M.trail(r).stopped, gate = stopped ? null : M.nextGate(r);
    const then = [M.isWaiting(r) ? 'a run segue quando você responder' : '', next ? `${next.label}: ${next.does.charAt(0).toLowerCase()}${next.does.slice(1)}` : '', gate ? `${gate.code} para se ${gate.when.charAt(0).toLowerCase()}${gate.when.slice(1)}` : ''].filter(Boolean);
    return then.length ? `<p class="fl-next"><span>Depois</span>${esc(then.join(' · '))}</p>` : '';
  }

  // ------------------------------------------------------------------ Run
  function sayOf(r) {
    const t = M.trail(r), s = r.state || {}, label = M.STATIONS[t.at].label;
    const pr = M.prState(r);
    if (M.qaWaiting(r)) return 'O QA recusou a entrega. A run espera você mandar corrigir.';
    if (pr === 'merged') return 'Terminou: o PR já entrou.';
    if (pr === 'open') return 'O trabalho dos agentes terminou. O PR está aberto e espera o seu merge.';
    if (pr === 'declined') return 'O PR foi fechado sem merge e a run está parada.';
    if (pr === 'handed_back') return 'O ticket voltou para o QA sem mudança de código.';
    if (r.status === 'committed') return 'O trabalho dos agentes terminou.';
    if (M.isWaiting(r)) return `A run parou em ${label} e espera você.`;
    if (r.status === 'running') return s.status === 'running' ? `${label}: ${M.STATIONS[t.at].does.toLowerCase()}.` : `${label} é a próxima etapa. O Espectro começa no próximo ciclo.`;
    return 'Esta run ainda não começou.';
  }
  function kpi(label, value, sub, tone = '', pct = null) {
    return `<div class="fl-kpi"><span>${esc(label)}</span><b class="num ${value == null ? 'none' : tone}">${esc(value ?? 'sem medição')}</b><small>${esc(sub)}</small><i aria-hidden="true">${pct == null ? '' : `<u class="${tone}" style="width:${Math.max(0, Math.min(100, Math.round(pct)))}%"></u>`}</i></div>`;
  }
  function stripHtml(r) {
    const gate = M.nextGate(r), next = M.nextStation(r), c = M.criteria(st.acs.get(r.taskId)?.data);
    const ws = M.waits(r).filter(w => w.ms != null), total = ws.reduce((a, w) => a + w.ms, 0);
    const stopped = M.trail(r).stopped;
    const cost = RunListModel.totalsOf(r).usd;
    return `<section class="fl-strip" aria-label="Resumo da run">
      ${kpi(stopped ? 'Parou em' : 'Próximo gate', gate ? gate.code : 'nenhum', gate ? gate.name : M.prState(r) === 'declined' ? 'o PR foi fechado sem merge' : 'o caminho terminou', stopped ? 'wait' : '')}
      ${kpi('Critérios provados', c.measured ? `${c.proved} de ${c.total}` : null, c.measured ? (c.stale ? 'a spec mudou depois destes testes' : c.failed ? `${c.failed} falhou` : c.tests ? `${c.testsPassed} de ${c.tests} testes passaram` : 'sem teste automático') : c.total ? `${c.total} na spec, sem prova ainda` : 'a prova chega depois dos Testes', c.failed || c.stale ? 'wait' : 'done', c.measured && c.total ? (c.proved / c.total) * 100 : null)}
      ${kpi('Custo até agora', usd(cost), cost == null ? 'o custo entra quando uma etapa termina' : 'esta run não tem teto')}
      ${kpi('Quem pega depois', next ? next.label : 'ninguém', next ? next.does : 'não há próxima etapa', 'now')}
      ${kpi('Esta run esperou você', ws.length ? M.dur(total) : null, ws.length ? `${ws.length} parada${ws.length === 1 ? '' : 's'}, tempo corrido` : 'nenhuma parada gravada', ws.some(w => w.to == null) ? 'wait' : '')}
    </section>`;
  }
  // A faixa mostra esta run, se ela parou, ou a que espera há mais tempo.
  function needHtml(r) {
    const q = M.asks([...runs.values()].filter(x => !isHidden(x)));
    const mine = q.find(x => x.run.taskId === r.taskId);
    const top = mine || q[0];
    if (!top) return '';
    const d = M.decision(top.run), others = q.length - 1;
    const done = answeredOf(top.run);
    return `<section class="fl-need" aria-labelledby="fl-need-h"><span class="fl-need-i" aria-hidden="true"><i></i></span>
      <div><h2 id="fl-need-h"><small>Precisa de você</small>${mine ? '' : `<span class="mono fl-dim">${esc(numOf(top.run))}</span> `}${esc(d.question)}</h2><p>${esc(done ? 'Você já respondeu. O Espectro aplica no próximo ciclo.' : d.why)}</p></div>
      <span class="fl-need-t num"><b>${esc(M.dur(Date.now() - (top.since ?? Date.now())))}</b><small>esperando</small></span>
      <button type="button" class="fl-abtn" data-fl="decide" data-id="${esc(top.run.taskId)}">Decidir agora<kbd>D</kbd></button>
      ${others ? `<button type="button" class="fl-btn" data-fl="back" title="Ver as outras na lista de runs">+${others} esperando</button>` : ''}</section>`;
  }
  const EVENT_WORD = { node_start: 'começou', node_end: 'terminou', escalation: 'parou', retry: 'de novo', error: 'erro', other: 'aviso' };
  function eventsHtml(r) {
    const ev = sortedEvents(r.state).slice(-200);
    if (!ev.length) return '<p class="fl-empty">Nenhum evento gravado ainda.</p>';
    return `<ol class="fl-events mono">${ev.map(e => {
      const cat = evCategory(e.type), at = e.ts || e.at;
      return `<li class="c-${cat}"><time datetime="${esc(at || '')}" title="${esc(when(at))}">${esc(hhmm(at))}</time><b>${EVENT_WORD[cat]}</b><span>${esc(e.node ? LABEL[e.node] || e.node : '')}</span><span>${esc(e.detail && e.detail !== EVENT_WORD[cat] ? e.detail : cat === 'other' ? e.type || '' : '')}</span></li>`;
    }).join('')}</ol>`;
  }

  // O que o terminal mostra: a saída ao vivo ou os resumos dos agentes (log do ticket), ou uma
  // etapa que terminou (transcrição, com comandos e testes). Sem escolha: ao vivo com a run andando;
  // senão, a última etapa gravada.
  function termPick(r) {
    const steps = T.steps(r.state, ORDER);
    const chosen = st.step?.taskId === r.taskId ? st.step : null;
    if (chosen?.node === 'log') return { steps, node: 'log' };
    const found = chosen && steps.find(x => x.node === chosen.node);
    if (found) return { steps, node: found.node, attempt: found.attempts.includes(chosen.attempt) ? chosen.attempt : found.last };
    const last = r.status === 'running' ? null : [...steps].sort((a, b) => (Date.parse(a.finishedAt) || 0) - (Date.parse(b.finishedAt) || 0)).at(-1);
    return last ? { steps, node: last.node, attempt: last.last } : { steps, node: 'log' };
  }
  // Saídas abertas pela pessoa, por etapa e tentativa.
  const openOut = (r, p) => st.outs.get(docKey(r, p)) || new Set();
  const docKey = (r, p) => `${r.taskId}|${p.node}-${p.attempt}`;
  // Transcrição gravada não muda: uma leitura por etapa e tentativa.
  function loadDoc(r) {
    const p = termPick(r);
    if (p.node === 'log' || st.docs.has(docKey(r, p))) return;
    const entry = {};
    st.docs.set(docKey(r, p), entry);
    if (st.docs.size > 12) st.docs.delete(st.docs.keys().next().value);
    api(`/api/runs/${encodeURIComponent(r.taskId)}/transcript/${encodeURIComponent(`${p.node}-${p.attempt}`)}`)
      .then(doc => { entry.lines = T.fromTranscript(doc); entry.meta = doc?.metadata || {}; })
      // Erro não fica guardado: escolher a etapa de novo tenta outra vez.
      .catch(e => { entry.error = e.message; })
      .then(() => { if (st.taskId === r.taskId) paint(); });
  }
  // Uma leitura por mudança do log: a tela pede as linhas várias vezes no mesmo quadro.
  function logLines() {
    const l = st.log;
    if (l.parsedRev !== l.rev) { l.parsed = T.fromLog(l.lines, n => LABEL[n] || n); l.parsedRev = l.rev; }
    return l.parsed;
  }
  const hours = new Map();
  function hourOf(at) {
    const key = String(at || '').slice(0, 16);
    if (!hours.has(key)) { if (hours.size > 500) hours.clear(); hours.set(key, hhmm(at)); }
    return hours.get(key);
  }
  // A sessão pode cair depois de o trabalho pronto: na última tentativa, vale o que a run gravou da etapa.
  const stepDone = (r, p) => r.nodes?.[p.node] === 'done' && p.steps.find(x => x.node === p.node)?.attempts.at(-1) === p.attempt;
  const stepFailed = (r, p, m) => m.status === 'failed' && !stepDone(r, p);
  function endLines(r, p, { lines, meta: m }) {
    const step = p.steps.find(x => x.node === p.node), ms = Date.parse(m.finishedAt) - Date.parse(m.startedAt), failed = stepFailed(r, p, m);
    if (step?.empty.includes(p.attempt) && step.empty.length > 1) return [{ k: 'dim', t: `${step.empty.length} tentativas desta etapa pararam sem trabalhar. Esta é ${p.attempt === step.empty.at(-1) ? 'a última' : 'uma'} delas.` }];
    if (failed && lines.slice(-10).some(l => l.limit)) return [];
    return [{ k: failed ? 'err' : 'ok', t: `${LABEL[p.node]} terminou${failed ? ' com falha' : ''}${ms > 0 ? ` em ${M.dur(ms)}` : ''}`,
      note: m.status === 'failed' && !failed ? 'a sessão fechou com erro, mas a etapa foi concluída' : '', at: m.finishedAt, end: true }];
  }
  function termHtml(r) {
    const p = termPick(r), entry = p.node === 'log' ? null : st.docs.get(docKey(r, p)), l = st.log;
    if (p.node === 'log' ? l.error : entry?.error) return `<p class="fl-empty">${esc(p.node === 'log' ? l.error : `Não deu para ler esta etapa: ${entry.error}`)}</p>`;
    if (p.node !== 'log') return !entry?.lines ? '<p class="fl-empty">Carregando…</p>' : entry.lines.length ? T.html([...entry.lines, ...endLines(r, p, entry)], esc, hourOf, openOut(r, p)) : '<p class="fl-empty">A transcrição desta etapa está vazia.</p>';
    const lines = logLines();
    if (!lines.length) return `<p class="fl-empty">${l.loaded ? 'O agente ainda não escreveu nada nesta run.' : 'Carregando…'}</p>`;
    if (!l.live) return T.html(lines, esc, hourOf);
    // O agente só escreve no log quando a etapa termina: sem isto a tela parece travada.
    const last = lines.at(-1), quiet = last.k === 'step';
    return `${T.html(lines.slice(0, -1), esc, hourOf)}<span class="t-hot">${T.html([last], esc, hourOf)}</span>${quiet ? '<span class="t-dim"><i></i><span>A saída desta etapa aparece aqui quando ela terminar.</span></span>' : ''}<span class="t-cur" aria-hidden="true"></span>`;
  }
  function termHead(r, p) {
    if (p.node === 'log') return st.log.live ? 'ao vivo' : 'resumo que cada agente deixou';
    const m = st.docs.get(docKey(r, p))?.meta || {}, ms = Date.parse(m.finishedAt) - Date.parse(m.startedAt);
    return [m.model, m.startedAt ? `${hhmm(m.startedAt)} a ${hhmm(m.finishedAt)}` : '', ms > 0 ? M.dur(ms) : '', p.steps.find(x => x.node === p.node)?.empty.includes(p.attempt) ? 'parou sem trabalhar' : stepFailed(r, p, m) ? 'terminou com falha' : ''].filter(Boolean).join(' · ');
  }
  // Textos prontos para o campo: só pedidos que saem dos critérios sem prova desta run.
  function hintsOf(r) {
    const open = (st.acs.get(r.taskId)?.data?.acs || []).filter(a => a.status !== 'PASS').slice(0, 2).map(a => `Escreva um teste para o ${a.id}`);
    return [...open, 'Resuma o que falta para terminar'];
  }
  function consoleHtml(r) {
    const can = r.status !== 'committed' && !r.pretask && !r.archived, p = termPick(r), cur = p.steps.find(x => x.node === p.node);
    const tab = (id, label, key, extra = '') => `<button type="button" role="tab" id="fl-tab-${id}" aria-selected="${st.tab === id}" aria-controls="fl-pane" data-fl="tab" data-tab="${id}">${extra}${label}<kbd>${key}</kbd></button>`;
    const chip = (node, label) => `<button type="button" aria-pressed="${p.node === node}" data-fl="step" data-step="${node}">${esc(label)}</button>`;
    const chips = st.tab === 'term' && p.steps.length ? `<div class="fl-steps" role="group" aria-label="Etapa mostrada no terminal">${p.steps.map(x => chip(x.node, LABEL[x.node])).join('')}${chip('log', st.log.live ? 'Agora' : 'Resumos')}
        ${cur?.attempts.length > 1 ? `<label>tentativa <select id="fl-att" data-node="${cur.node}">${cur.attempts.filter(n => !cur.empty.includes(n)).map(n => `<option value="${n}"${n === p.attempt ? ' selected' : ''}>${n}</option>`).join('')}${cur.empty.length ? `<option value="${cur.empty.at(-1)}"${cur.empty.includes(p.attempt) ? ' selected' : ''}>${cur.empty.length} sem trabalho</option>` : ''}</select> de ${cur.attempts.length}</label>` : ''}</div>` : '';
    return `<section class="fl-console" aria-label="Terminal e log da run"><div class="fl-tabs" role="tablist" aria-label="Operação">
        ${tab('term', `Terminal${p.node === 'log' ? '' : ` · ${esc(LABEL[p.node])}`}`, 'T', st.log.live ? '<i class="fl-live" aria-hidden="true"></i>' : '')}${tab('log', `Log da run <span class="num fl-dim">${sortedEvents(r.state).length}</span>`, 'L')}
        <span class="mono fl-dim">${st.tab === 'term' ? esc(termHead(r, p)) : ''}</span></div>${chips}
      <div id="fl-pane" class="fl-pane" role="tabpanel" aria-labelledby="fl-tab-${st.tab}" tabindex="0" data-keep="pane|${st.tab}|${p.node}|${p.attempt || ''}"${st.tab === 'log' || (p.node === 'log' && st.log.live) ? ' data-stick' : ''}>${st.tab === 'term' ? `<div id="fl-term" class="fl-term mono">${termHtml(r)}</div>` : eventsHtml(r)}</div>
      ${can ? `<div class="fl-say-box"><div class="fl-hints"><span class="fl-dim">Sugestões</span>${hintsOf(r).map(h => `<button type="button" data-fl="hint" data-text="${esc(h)}">${esc(h)}</button>`).join('')}</div>
        <form class="fl-send" data-fl-form="message"><label class="sr-only" for="fl-msg">Mensagem ao agente</label><span class="mono" aria-hidden="true">›</span>
        <input id="fl-msg" type="text" autocomplete="off" placeholder="Escreva ao agente sem parar a run" value="${esc(st.msgs[r.taskId] || '')}">
        <button type="submit" class="fl-pbtn">Enviar<kbd>↵</kbd></button>
        <small role="status">${esc(st.sent[r.taskId] || (r.pendingHumanInput ? 'Há uma mensagem na fila. O agente lê antes da próxima etapa.' : 'O agente lê antes da próxima etapa.'))}</small></form></div>` : ''}</section>`;
  }
  function criteriaHtml(r) {
    const entry = st.acs.get(r.taskId), acs = entry?.data?.acs || [];
    const word = { PASS: 'provado', FAIL: 'falhou', BLOCKED: 'bloqueado', NOT_AUTOMATED: 'conferir à mão' };
    const body = entry?.error ? `<p class="fl-empty">Não deu para ler os critérios: ${esc(entry.error)}</p>`
      : !entry?.data ? '<p class="fl-empty">Carregando…</p>'
        : !acs.length ? '<p class="fl-empty">A spec desta run não tem critérios numerados.</p>'
          : acs.map(a => {
            const n = a.evidence.length, ok = a.evidence.filter(e => e.result === 'PASS').length, share = a.status === 'PASS' ? 1 : n ? ok / n : 0;
            const sub = a.justification || (n ? `${ok} de ${n} prova${n === 1 ? '' : 's'} passaram` : a.status ? '' : 'a prova chega depois dos Testes');
            return `<div class="fl-ac ${esc((a.status || 'none').toLowerCase())}"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16"/><circle class="ring" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="${Math.round(share * 100)} 100" transform="rotate(-90 20 20)"/></svg>
            <div><p><span class="mono">${esc(a.id)}</span><span title="${esc(a.text)}">${esc(a.text)}</span><b>${esc(word[a.status] || 'sem prova')}</b></p>
            ${n ? `<span class="fl-dots" role="img" aria-label="${n} prova(s), ${ok} passaram">${a.evidence.slice(0, 40).map(e => `<i class="${esc(String(e.result || '').toLowerCase())}" title="${esc(e.description)}"></i>`).join('')}</span>` : ''}</div>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
          }).join('');
    return `<section class="fl-card" aria-labelledby="fl-ac-h"><h2 id="fl-ac-h">Critérios de aceite<small>${acs.some(a => a.evidence.length) ? 'cada ponto é uma prova' : ''}</small></h2><div class="fl-acs" data-keep="acs">${body}</div></section>`;
  }
  // Para onde foi o tempo da run, no lugar do consumo do container, que o Espectro não grava.
  function timeHtml(r) {
    const t = M.timeSplit(r);
    if (!t) return '';
    const row = (label, ms, tone) => `<div class="fl-meter"><span>${label}</span><i aria-hidden="true"><u class="${tone}" style="width:${ms ? Math.max(1, Math.min(100, (ms / t.total) * 100)) : 0}%"></u></i><span class="num">${ms == null ? 'sem medição' : `<b class="${tone}">${Math.round((ms / t.total) * 100)}%</b> ${esc(M.dur(ms))}`}</span></div>`;
    return `<section class="fl-card" aria-labelledby="fl-tm-h"><h2 id="fl-tm-h">Para onde foi o tempo<b class="num">${esc(M.dur(t.total))}</b></h2>
      ${row('Agentes', t.work, 'done')}${row('Você', t.you, 'wait')}${row('Sem registro', t.rest, 'idle')}
      <p class="fl-dim">${t.open ? 'Do começo da run até agora.' : 'Do começo da run até a última mudança gravada.'} Sem registro é a fila entre etapas e a espera que o Espectro não grava, como a da spec.</p></section>`;
  }
  // Curva só com hora e custo medidos em cada tentativa; sem teto nem previsão, que não existem.
  function curveHtml(points) {
    const from = points[0].t, span = points.at(-1).t - from || 1, max = points.at(-1).usd || 1;
    const xy = points.map(p => [((p.t - from) / span) * 360, 90 - (p.usd / max) * 76]).map(p => p.map(v => v.toFixed(1)).join(','));
    return `<div class="fl-curve"><svg width="100%" height="96" viewBox="0 0 360 96" preserveAspectRatio="none" role="img" aria-label="${esc(`Custo acumulado, de ${when(new Date(from).toISOString())} até ${when(new Date(points.at(-1).t).toISOString())}`)}"><path class="base" d="M0 90H360"/><polygon points="0,90 ${xy.join(' ')} 360,90"/><polyline points="${xy.join(' ')}"/></svg>
      <span>${esc(when(new Date(from).toISOString()))}</span><span>${esc(when(new Date(points.at(-1).t).toISOString()))}</span></div>`;
  }
  function costHtml(r) {
    const rows = RunListModel.attempts(r).filter(x => x.usd != null), total = RunListModel.totalsOf(r).usd, points = M.costCurve(r, total);
    const max = Math.max(...rows.map(x => x.usd), 0);
    return `<section class="fl-card" aria-labelledby="fl-cost-h"><h2 id="fl-cost-h">Custo da run${total == null ? '' : `<b class="num">${esc(usd(total))}</b>`}</h2>${points ? curveHtml(points) : ''}
      ${rows.length ? rows.map(x => `<div class="fl-meter"><span>${esc(LABEL[x.node])}</span><i aria-hidden="true"><u class="now" style="width:${max ? Math.max(2, (x.usd / max) * 100) : 0}%"></u></i><span class="num">${esc(usd(x.usd))}</span></div>`).join('') : '<p class="fl-empty">Sem medição ainda. O custo entra quando a primeira etapa termina.</p>'}</section>`;
  }
  function crewHtml(r) {
    const t = M.trail(r), s = r.state || {};
    const shown = t.stations.filter(x => x.state !== 'skipped');
    const at = Math.max(0, shown.findIndex(x => x.index === t.at));
    const from = Math.max(0, Math.min(at - 1, shown.length - 4));
    const word = { done: 'Terminou', now: s.status === 'running' ? 'Trabalhando' : 'Na vez', waiting: M.prState(r) === 'declined' ? 'PR recusado' : 'Esperando você', next: 'Depois' };
    return `<section class="fl-crew" aria-labelledby="fl-crew-h"><h2 id="fl-crew-h">Quem está nesta run<small>cada etapa é um agente novo</small></h2><div>${shown.slice(from, from + 4).map(x => {
      const cost = s.cost_tracking?.nodes?.[x.node], models = (cost?.models || []).join(', ');
      const note = [...(s.agent_log || [])].reverse().find(a => a?.note && (a.nodes || []).includes(x.node))?.note;
      const meta = spentOf(r, x.node);
      return `<article class="${x.state}"><span class="fl-av" aria-hidden="true">${icon(x.node, 16)}</span><div><h3>${esc(x.label)}${models ? `<small>${esc(models)}</small>` : ''}</h3><span class="fl-chip ${x.state === 'waiting' ? 'wait' : x.state}"><i aria-hidden="true"></i>${word[x.state]}</span></div>
        <p>${esc(x.does)}</p>${note ? `<p class="mono fl-note" title="${esc(note)}">${esc(note)}</p>` : ''}${meta ? `<dl><dt>Gastou</dt><dd class="num">${esc(meta)}</dd></dl>` : ''}</article>`;
    }).join('')}</div></section>`;
  }
  // Última linha que o agente escreveu nesta etapa, com a run andando.
  function lastLine() {
    const l = st.log.live ? logLines().at(-1) : null;
    return l && l.k !== 'step' ? l.t.replace(/[`*]{1,2}/g, '') : '';
  }
  function runHtml(r) {
    const last = lastLine();
    return `${stripHtml(r)}
      <section class="fl-trail" aria-labelledby="fl-say">${trailHead(sayOf(r), `<p id="fl-last" class="mono fl-lastline"${last ? '' : ' hidden'}>${esc(last)}</p>`)}${trailHtml(r)}${nextHtml(r)}</section>
      ${needHtml(r)}
      <div class="fl-grid">${consoleHtml(r)}<div class="fl-side">${criteriaHtml(r)}${timeHtml(r)}${costHtml(r)}</div></div>${crewHtml(r)}`;
  }

  // ------------------------------------------------------------------ Decisão
  function miniTrailHtml(r, wait) {
    const t = M.trail(r);
    return `<section class="fl-mini" aria-label="Onde a run está"><ol>${t.stations.map(s => `<li class="${s.state}"><span class="fl-circle" aria-hidden="true">${icon(s.state === 'done' ? 'check' : s.state === 'waiting' ? 'pause' : s.node, 11)}</span><span>${esc(s.label)}</span>
      ${t.stopped && (t.stopped.after === s.index || (t.stopped.after == null && s.state === 'waiting')) ? `<b class="mono">${dia({ state: 'stopped' })}${t.stopped.code}</b>` : ''}${s.index < 6 ? `<span class="fl-link-line" aria-hidden="true">${t.gates.filter(g => g.after === s.index && ['passed', 'armed'].includes(g.state)).slice(0, 1).map(dia).join('')}</span>` : ''}</li>`).join('')}</ol>
      ${wait ? `<span class="fl-timer" role="timer" aria-live="off"><i aria-hidden="true"></i>esperando você <b class="num">${esc(M.dur(wait))}</b></span>` : ''}</section>`;
  }
  function optionHtml(o, i, picked) {
    return `<button type="button" role="radio" class="fl-opt" aria-checked="${picked}" tabindex="${picked || (!st.pick[st.taskId] && i === 0) ? 0 : -1}" data-fl="pick" data-pick="${esc(o.id)}">
      <span class="fl-opt-h"><i aria-hidden="true"></i><b>${esc(o.title)}</b>${o.tag ? `<small>${esc(o.tag)}</small>` : ''}<kbd>${i + 1}</kbd></span>
      <span class="fl-opt-t">${esc(o.text)}</span><span class="fl-opt-n">${icon('arrow')}${esc(o.next)}</span></button>`;
  }
  function answeredHtml(r, a) {
    const others = asking().filter(x => x.run.taskId !== r.taskId);
    // Correção do QA: a run só anda quando o Espectro despacha a etapa.
    const going = !M.asksYou(r) && (a.action !== 'qa' || r.state?.status === 'running'), usual = a.gate ? M.yourTime(all()).rows.find(x => x.gate.id === a.gate)?.median : null;
    return `<section class="fl-ok"><span class="fl-ok-i" aria-hidden="true">${icon('check', 24)}</span><div><h2 tabindex="-1" id="fl-q">${going ? 'Respondido. A run voltou a andar.' : esc(a.title)}</h2>
      <p>${esc(going ? sayOf(r) : a.sub)}</p>
      ${!going && watcherOff() ? `<p class="wait">${a.action === 'qa' ? 'O watcher está parado neste dashboard. A correção só começa quando ele voltar.' : WATCHER_OFF}</p>` : ''}
      <p class="fl-dim">${[a.waited != null ? `esperou ${M.dur(a.waited)}` : '', usual != null ? `você costuma levar ${M.dur(usual)} neste gate` : ''].filter(Boolean).map(esc).join(' · ')}</p>
      <div class="fl-row">${others.length ? `<button type="button" class="fl-pbtn big" data-fl="decide" data-id="${esc(others[0].run.taskId)}">Próxima decisão: ${esc(numOf(others[0].run))}</button>` : ''}<button type="button" class="fl-btn" data-fl="go" data-to="run">Ver a run</button></div></div></section>`;
  }
  // Há quanto tempo esta parada espera. A recusa do QA não é parada da run e tem hora própria.
  function waitOf(r) {
    if (!M.qaWaiting(r)) return M.waitingNow(r);
    const since = M.qaSince(r);
    return since == null ? null : { ms: Math.max(0, Date.now() - since) };
  }
  function decideHtml(r) {
    const d = M.decision(r), a = answeredOf(r);
    const others = asking().filter(x => x.run.taskId !== r.taskId);
    if (a) return miniTrailHtml(r, null) + answeredHtml(r, a);
    if (!d) return `${miniTrailHtml(r, null)}<section class="fl-ok"><div><h2 tabindex="-1" id="fl-q">Nada esperando você nesta run</h2><p>${esc(sayOf(r))}</p></div></section>`;
    const w = waitOf(r), pick = st.pick[r.taskId], opt = d.options.find(o => o.id === pick), note = st.notes[r.taskId] || '';
    const unread = d.mustRead && opt?.action === 'approve' && !st.read[readKey(r)];
    const blocked = st.busy || d.published === false || (d.mode === 'write' ? !note.trim() : !opt || unread || (opt.needsNote && !note.trim()));
    const hint = st.error ? '' : d.published === false ? 'O Espectro publica a proposta no ticket no próximo ciclo. Aí você já pode responder.'
      : unread ? 'Abra a spec e leia antes de aprovar.' : opt?.needsNote && !note.trim() ? 'Escreva na nota o que o agente precisa entender.'
        : r.pendingHumanInput && !(r.state?.human_input_interpretations || []).length ? 'Já há uma resposta sua na fila. O Espectro lê no próximo ciclo.'
          : watcherOff() && d.mode !== 'outside' ? (d.options[0]?.action === 'qa' ? WATCHER_OFF_QA : WATCHER_OFF) : '';
    const usual = d.gate ? M.yourTime(all()).rows.find(x => x.gate.id === d.gate.id)?.median : null;
    const label = opt?.action === 'copy' ? 'Copiar' : opt?.action === 'qa' ? 'Mandar corrigir' : 'Responder';
    let body = '';
    if (d.mode === 'choose') body = `<p class="fl-pick fl-dim">${d.options.map((o, i) => `<kbd>${i + 1}</kbd>`).join(' ')} escolhe</p><div class="fl-opts" role="radiogroup" aria-labelledby="fl-q">${d.options.map((o, i) => optionHtml(o, i, o.id === pick)).join('')}</div>`;
    if (d.mode === 'write') body = `<div class="fl-write"><label class="sr-only" for="fl-note">Sua resposta ao agente</label><textarea id="fl-note" rows="5" placeholder="Escreva o que o agente deve fazer">${esc(note)}</textarea>
      <div class="fl-quick">${d.quick.map(q => `<button type="button" data-fl="quick" data-text="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`;
    if (d.mode === 'sql') body = `<div class="fl-sql">${window.Authorization ? Authorization.html(r) : ''}</div>`;
    if (d.mode === 'outside') body = `<div class="fl-outside"><h3>Esta resposta ainda não sai daqui</h3><ol>${d.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${d.copy ? `<button type="button" class="fl-btn" data-fl="copy" data-text="${esc(d.copy)}">Copiar “${esc(d.copy)}”</button>` : ''}</div>`;
    const answer = d.mode === 'choose' || d.mode === 'write' ? `<div class="fl-answer">
      ${d.mode === 'choose' && d.note ? `<label class="sr-only" for="fl-note">Nota para o agente</label><input id="fl-note" type="text" autocomplete="off" placeholder="Nota para o agente${opt?.needsNote ? '' : ' (opcional)'}" value="${esc(note)}">` : '<span></span>'}
      <button type="button" class="fl-pbtn big" data-fl="answer" ${blocked ? 'disabled' : ''}>${icon('play', 15)}${st.busy ? 'Enviando…' : label}<kbd>${/Mac|iP/.test(navigator.platform || '') ? '⌘↵' : 'Ctrl ↵'}</kbd></button></div>` : '';
    return `${miniTrailHtml(r, w?.ms)}<section class="fl-decide">
      <div><h2 id="fl-q" tabindex="-1">${esc(d.question)}</h2><p class="fl-why">${esc(d.why)}</p>${d.quote ? `<blockquote class="fl-quote" tabindex="0" data-keep="quote" aria-label="Comentário do QA">${esc(d.quote)}</blockquote>` : ''}</div>${body}${answer}
      <div class="fl-under"><span role="status" class="${st.error ? 'err' : 'wait'}">${esc(st.error || hint)}</span><span>${others.length ? `<button type="button" class="fl-link" data-fl="decide" data-id="${esc(others[0].run.taskId)}">Outras ${others.length} esperando você</button>` : ''}${usual != null ? `<span class="fl-dim">você costuma levar ${esc(M.dur(usual))} neste gate</span>` : ''}</span></div>
      <div class="fl-more">${d.details.includes('spec') ? `<button type="button" class="fl-btn" data-fl="modal" data-modal="spec" aria-haspopup="dialog">${icon('fetch_ticket')}Ler a spec</button>` : ''}${d.details.includes('why') ? `<button type="button" class="fl-btn" data-fl="modal" data-modal="why" aria-haspopup="dialog">${icon('gate')}Por que parou aqui</button>` : ''}
        ${r.pretask ? '' : `<button type="button" class="fl-btn" data-fl="log">${icon('list')}Ver o log do agente</button>`}</div></section>`;
  }

  // ------------------------------------------------------------------ Gates
  const gkpi = (ic, ...args) => kpi(...args).replace('<span>', `<span><em class="${args[3] || ''}" aria-hidden="true">${icon(ic, 14)}</em>`);
  const low = s => s.charAt(0).toLowerCase() + s.slice(1);
  const placeOf = g => (g.after != null ? `Entre ${M.STATIONS[g.after].label} e ${M.STATIONS[g.after + 1].label}` : g.during != null ? `Durante a ${M.STATIONS[g.during].label}` : 'Em qualquer etapa');
  // from: { id, screen } de onde a pessoa veio, ou null pelo menu; next: o mesmo, até a tela abrir.
  const gt = { from: null, next: null, gate: null, tab: 'config', html: '', node: null };
  // Antes da primeira leitura das runs, "nenhuma run" e zero seriam mentira. lastRunsHash: index.html.
  const runsLoading = () => !runs.size && typeof lastRunsHash !== 'undefined' && lastRunsHash === '';
  const LOADING_RUNS = '<p class="fl-empty" role="status">Carregando as runs…</p>';
  const gatesRun = () => (gt.from && runs.get(gt.from.id)) || M.previewRun(all());
  function gatesHtml() {
    const back = gt.from && runs.get(gt.from.id), r = gatesRun(), config = gt.tab === 'config';
    const t = M.trail(r), g = t.gates.find(x => x.id === gt.gate) || t.stopped || t.gates.find(x => x.state === 'declined') || t.gates.find(x => r && x.id === M.nextGate(r)?.id) || t.gates[0];
    const tab = (id, ic, label) => `<button type="button" role="tab" id="fl-g-${id}" aria-selected="${gt.tab === id}" aria-controls="fl-g-pane" tabindex="${gt.tab === id ? 0 : -1}" data-fl="gtab" data-tab="${id}">${icon(ic)}${label}</button>`;
    return `<div class="fl-main"><header class="fl-head"><nav class="fl-crumbs" aria-label="Caminho"><span>Governança</span><span aria-hidden="true">/</span></nav><h1 class="fl-title" id="fl-g-h" tabindex="-1">Gates</h1><span class="fl-dim">Onde as runs param para conferir algo, e o que acontece quando não passa.</span></header>
      ${back ? `<div class="fl-back"><button type="button" class="fl-btn" data-fl="gback">${icon('back')}Voltar à run</button><span>Vindo da <b class="mono">${esc(numOf(back))}</b> · ${esc(titleOf(back).text)}</span></div>` : ''}
      <div class="fl-gtabs"><div role="tablist" aria-label="Gates">${tab('config', 'tune', 'Configurar')}${tab('history', 'clock', 'Histórico')}</div><span class="fl-dim">${config ? 'Onde os gates ficam e o que cada um faz' : 'Últimos 7 dias, em todas as runs'}</span></div>
      <div id="fl-g-pane" role="tabpanel" aria-labelledby="fl-g-${gt.tab}">${config ? gatesConfigHtml(r, g, !!back) : gatesHistoryHtml(g)}</div></div>
      <footer class="fl-foot">${back ? '<span><kbd>Esc</kbd> voltar à run</span>' : ''}<span><kbd>←</kbd> <kbd>→</kbd> trocar de aba</span><span id="fl-g-conn">${esc($('liveText')?.textContent || '')}</span></footer>`;
  }
  function gatesConfigHtml(r, g, came) {
    const v = M.gateValue(g, r), t = M.trail(r);
    const col = (n, h, sub, body) => `<div class="fl-rule"><h3><span class="num fl-n">${n}</span>${h}<small>${sub}</small></h3><p>${body}</p></div>`;
    const preview = r ? `<p class="fl-preview"><span>${came ? 'Prévia com a run de onde você veio' : 'Prévia com a run mais recente'}</span><b class="mono">${esc(numOf(r))}</b><span>${esc(titleOf(r).text)}</span><span>em ${esc(M.STATIONS[t.at].label)}</span></p>`
      : runsLoading() ? LOADING_RUNS : '<p class="fl-preview"><span>Nenhuma run rodando ou esperando agora: o caminho aparece sem marcas de run.</span></p>';
    return `<section class="fl-trail" aria-labelledby="fl-g-say">${trailHead('Caminho de toda run', preview, 'Clique num gate para ver o que ele confere', 'fl-g-say')}${trailHtml(r, g.id)}</section>
      <section class="fl-editor" aria-labelledby="fl-gate-h"><header>${dia(g)}<div><h2 id="fl-gate-h"><span class="mono fl-dim">${g.code}</span> ${esc(g.name)}${g.locked ? `<small>${icon('lock', 11)}não desliga</small>` : ''}</h2>
          <p>${esc(r ? `Nesta run: ${GATE_WORD[g.state]}${v.now ? `. E ${v.now}` : ''}.` : `${placeOf(g)}.`)}</p></div>${g.state === 'stopped' && g.id !== 'merge' ? `<button type="button" class="fl-abtn" data-fl="decide" data-id="${esc(r.taskId)}">Decidir agora<kbd>D</kbd></button>` : ''}</header>
        <div class="fl-rules">${col(1, 'Quando', 'o que confere', esc(g.when))}${col(2, 'Valor', 'o limite', esc(v.text))}${col(3, 'Então', 'o que acontece', esc(g.then))}${col(4, 'Escopo', 'onde vale', 'Todas as runs deste Espectro')}</div>
        <div class="fl-now ${g.state}"><p><span>Vale hoje:</span> ${esc(`${placeOf(g)}, quando ${low(g.when)}. ${g.then}.`)}</p><p class="fl-dim"><b>Para mudar:</b> ${esc(g.change)}. O Espectro ainda não lê gates editados nesta tela, por isso ela só mostra o que vale hoje.</p></div></section>`;
  }
  function gatesHistoryHtml(g) {
    if (runsLoading()) return `<div class="fl-gwait">${LOADING_RUNS}</div>`;
    const time = M.yourTime(all()), q = M.queue(all())[0], row = time.rows.find(x => x.gate.id === g.id);
    const slow = Math.max(...time.rows.map(x => x.median || 0), 1), tone = m => (m == null ? '' : m > 30 * 60000 ? 'fail' : m > 10 * 60000 ? 'wait' : 'done');
    return `<section class="fl-strip four" aria-label="Seu tempo">
        ${gkpi('clock', 'Runs esperaram você em 7 dias', M.dur(time.total), time.stops ? `${time.stops} parada${time.stops === 1 ? '' : 's'}, tempo corrido` : 'nenhuma parada gravada', time.total ? 'wait' : '')}
        ${gkpi('gate', 'Gate mais lento', time.slowest ? time.slowest.gate.code : null, time.slowest ? `você leva ${M.dur(time.slowest.median)}` : 'faltam paradas respondidas', tone(time.slowest?.median))}
        ${gkpi('pause', 'Gate que mais para', time.most ? time.most.gate.code : 'nenhum', time.most ? `${time.most.stops} parada${time.most.stops === 1 ? '' : 's'}` : 'nenhuma parada gravada em 7 dias')}
        ${gkpi('play', 'Parada agora', q ? numOf(q.run) : 'nenhuma', q ? `${q.gate?.code || 'parada'} há ${M.dur(Date.now() - (q.since ?? Date.now()))}` : 'nada espera você', q ? 'wait' : 'done')}</section>
      <div class="fl-grid gates"><section class="fl-card" aria-labelledby="fl-time-h"><h2 id="fl-time-h">Seu tempo por gate<small>últimos 7 dias</small></h2>
          <table class="fl-table"><thead><tr><th scope="col">Gate</th><th scope="col">Paradas</th><th scope="col">Resposta (mediana)</th><th scope="col">Esperou ao todo</th></tr></thead><tbody>${time.rows.map(x => `<tr class="${x.gate.id === g.id ? 'on' : ''}"><th scope="row"><button type="button" class="mono" data-fl="gate" data-gate="${x.gate.id}">${x.gate.code}</button></th>
            <td class="num">${x.stops ? `<span class="fl-pts" aria-hidden="true">${'<i></i>'.repeat(Math.min(x.stops, 9))}</span>` : ''}${x.stops ?? 'sem medição'}${x.open ? ` <small class="wait">${x.open} agora</small>` : ''}</td><td class="num"><span class="fl-tbar" aria-hidden="true"><u class="${tone(x.median)}" style="width:${x.median ? Math.max(3, (x.median / slow) * 100) : 0}%"></u></span>${esc(M.dur(x.median) ?? 'sem medição')}</td><td class="num">${esc(x.stops === 0 ? 'nada' : M.dur(x.total) ?? 'sem medição')}</td></tr>`).join('')}</tbody></table>
          <p class="fl-dim">Conta do momento em que a run parou até a resposta ser registrada, com noite e fim de semana. O G-Spec só conta enquanto está parado, e o G-Sessão guarda só a última interrupção de cada run: o Espectro não grava as outras. O G-Merge fica de fora: a espera pelo seu merge ainda não é medida.</p></section>
        <section class="fl-card" aria-labelledby="fl-last-h"><h2 id="fl-last-h">Últimas paradas<small>${row?.stops ? `${row.stops} em ${g.code}` : ''}</small></h2>
          ${time.recent.length ? `<ul class="fl-stops">${time.recent.slice(0, 10).map(w => `<li><button type="button" data-fl="open" data-id="${esc(w.run.taskId)}">${dia({ state: w.to == null && !w.unknownEnd ? 'stopped' : 'passed' })}<span class="mono">${esc(numOf(w.run))}</span><span>${esc(titleOf(w.run).text)}</span><span class="mono fl-dim">${M.gateById(w.gate).code}</span><b class="num">${esc(w.to == null && !w.unknownEnd ? `há ${M.dur(w.ms)}` : M.dur(w.ms) ?? 'sem medição')}</b></button></li>`).join('')}</ul>` : '<p class="fl-empty">Nenhuma parada nos últimos 7 dias.</p>'}</section></div>`;
  }

  // ------------------------------------------------------------------ modal
  function whyHtml(r) {
    const s = r.state || {}, g = M.gateOfStatus(s.status);
    const list = xs => `<ul>${xs.map(x => `<li>${x}</li>`).join('')}</ul>`;
    const p = s.spec_change_pending || s.spec_change_rejected;
    let extra = '';
    if (s.status === 'churn-escalation') extra = list((s.churnReport?.files || []).map(f => `<code>${esc(f.path || f)}</code>${f.modificationCount ? ` refeito ${esc(f.modificationCount)} vezes` : ''}`));
    else if (s.status === 'pre-build-failed') extra = `<pre>${esc((r.preBuild?.errors || s.preBuildErrors || []).join('\n'))}</pre>`;
    else if (s.status === 'plan-escalation') extra = list((s.planFeedback || []).map(esc));
    else if (p && s.status.startsWith('spec-change')) extra = `<p><b>${esc(p.id || 'Mudança')}</b>${p.ac_affected?.length ? ` em ${esc(p.ac_affected.join(', '))}` : ''}: ${esc(p.rationale || '')}</p>${p.ac_changes?.length ? list(p.ac_changes.map(c => esc(c.action === 'add' ? `Adiciona: ${c.text}` : c.action === 'remove' ? `Remove ${c.ac}` : `Troca ${c.ac} por: ${c.text}`))) : ''}`;
    else { const note = [...(s.agent_log || [])].reverse().find(a => a?.note)?.note; extra = `${s.blocked_reason ? `<p>${esc(s.blocked_reason)}</p>` : ''}${note && note !== s.blocked_reason ? `<h3>Última nota do agente</h3><p>${esc(note)}</p>` : ''}`; }
    return `${g ? `<p>${esc(g.when)}. ${esc(g.then)}.</p>` : ''}${extra}`;
  }
  function modalHtml(r) {
    if (!st.modal) return '';
    const spec = st.modal.kind === 'spec';
    const body = spec ? (st.modal.error ? `<p class="err">${esc(st.modal.error)}</p>` : st.modal.text == null ? '<p>Carregando…</p>' : `<div class="md-body">${window.Markdown.render(st.modal.text)}</div>`) : whyHtml(r);
    return `<div class="fl-backdrop" data-fl="close"></div><section class="fl-modal" role="dialog" aria-modal="true" aria-labelledby="fl-md-h"><header><h2 id="fl-md-h">${spec ? 'A spec desta run' : 'Por que parou aqui'}</h2><button type="button" class="fl-btn" data-fl="close" id="fl-close">Fechar<kbd>Esc</kbd></button></header><div tabindex="0" data-keep="modal">${body}</div></section>`;
  }
  async function openModal(kind) {
    const id = st.taskId, key = readKey(runs.get(id));
    st.modal = { kind, from: document.activeElement?.dataset?.modal || kind };
    paint(); $('fl-close')?.focus();
    if (kind !== 'spec') return;
    const m = st.modal;
    try { m.text = String((await api(`/api/runs/${encodeURIComponent(id)}/spec-draft`)).content || ''); st.read[key] = true; } catch (e) { m.error = `Não deu para ler a spec: ${e.message}`; }
    if (st.modal === m) paint();
  }
  function closeModal() {
    const from = st.modal?.from; st.modal = null; paint();
    $('detail').querySelector(`[data-modal="${from}"]`)?.focus();
  }

  // ------------------------------------------------------------------ respostas
  async function post(path, body) {
    return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  }
  const sendText = (id, message) => post(`/api/runs/${encodeURIComponent(id)}/message`, JSON.stringify({ message }));
  // Mesmo operation_id até dar certo: depois de um 502 o servidor confere o ticket antes de repetir.
  const opOf = key => (st.ops[key] = st.ops[key] || StateVersion.newOperationId());

  async function answer() {
    const r = runs.get(st.taskId), d = r && M.decision(r);
    if (!d || st.busy || $('detail').querySelector('[data-fl="answer"]')?.disabled !== false) return;
    const id = r.taskId, path = `/api/runs/${encodeURIComponent(id)}`, note = (st.notes[id] || '').trim();
    const opt = d.mode === 'write' ? { action: 'message' } : d.options.find(o => o.id === st.pick[id]);
    if (opt.action === 'copy') { copy(opt.copy, 'Copiado.'); return; }
    const key = M.stopKey(r), waited = waitOf(r)?.ms ?? null;
    st.busy = true; st.error = ''; paint();
    const sentAt = Date.now();
    let sub = 'O Espectro aplica no próximo ciclo.';
    try {
      if (opt.action === 'message') {
        await sendText(id, M.messageFor(opt, note));
        sub = 'O Espectro lê a resposta no próximo ciclo e retoma a run. Se ficar em dúvida, a pergunta volta para cá.';
      } else {
        // A nota vai antes da decisão: a run pode voltar a andar logo depois dela. Se a decisão
        // falhar, a nota já está na fila e não vai de novo.
        const noteKey = `note:${id}:${key}`;
        if (d.note && note && st.ops[noteKey] !== note) { await sendText(id, note); st.ops[noteKey] = note; }
        if (opt.action === 'approve' || opt.action === 'reject') {
          const op = `${opt.action}:${id}:${key}`;
          await post('/api/redmine/comment', casBody(id, { taskId: id, action: opt.action, operation_id: opOf(op) }));
          delete st.ops[op];
          sub = opt.action === 'reject' && !note ? 'A spec não muda. Sem nota, a run continua parada até você dizer como seguir.' : 'A resposta foi para o ticket. O Espectro aplica no próximo ciclo.';
        } else if (opt.action === 'churn') await post(`${path}/churn/accept`, casBody(id));
        else if (opt.action === 'prebuild') { await post(`${path}/pre-build/retry`, '{}'); sub = 'O Espectro está compilando agora. Se passar, a run segue sozinha.'; }
        else if (opt.action === 'aifix') { await post(`${path}/pre-build/ai-fix`, '{}'); sub = 'A IA está corrigindo os erros agora.'; }
        else if (opt.action === 'qa') {
          const op = `qa:${id}:${key}`;
          await post(`${path}/retry-qa-rejection`, casBody(id, { operation_id: opOf(op) }));
          delete st.ops[op];
          sub = 'O ticket já saiu de Recusa QA no Redmine. A Implementação roda de novo no próximo ciclo, com o comentário do QA.';
        }
        else if (opt.action === 'resume') { await post(`${path}/resume-session`, casBody(id)); sub = 'Um agente novo continua de onde o outro parou.'; }
      }
      st.answered[id] = { key, title: 'Resposta enviada', sub, waited, gate: d.gate?.id || null, action: opt.action, at: sentAt };
      delete st.notes[id]; delete st.pick[id];
      window.Home?.changed(); // sai da fila do Início sem esperar o Espectro
    } catch (e) { st.error = `Não foi enviada: ${e.message}. Sua escolha continua aqui.`; }
    st.busy = false;
    if (st.taskId === id) { paint(); if (!st.error) $('fl-q')?.focus(); }
  }
  async function sendMessageForm() {
    const id = st.taskId, text = (st.msgs[id] || '').trim();
    if (!text) return;
    st.sent[id] = 'Enviando…'; paint();
    try {
      await sendText(id, text);
      const h = [...sentHistory(), { taskId: id, message: text, at: new Date().toISOString() }]; save(HISTORY_KEY, h.slice(-300)); invalidateSentCache();
      if ((st.msgs[id] || '').trim() === text) { st.msgs[id] = ''; if ($('fl-msg') && st.taskId === id) $('fl-msg').value = ''; }
      st.sent[id] = 'Mensagem entregue. O agente lê antes da próxima etapa.';
    } catch (e) { st.sent[id] = `Não foi enviada: ${e.message}. O texto continua no campo.`; }
    paint();
  }
  async function copy(text, ok) {
    try { await navigator.clipboard.writeText(text); toast(ok); } catch { toast('Não deu para copiar: o navegador bloqueou a área de transferência.'); }
  }

  // ------------------------------------------------------------------ dados
  function closeLogStream() { st.log.es?.close(); st.log = { taskId: null, rev: 0, parsedRev: -1, parsed: [], lines: [], es: null, live: false, loaded: false, error: '' }; }
  // O log muda muitas vezes por segundo: atualiza só o terminal, no máximo uma vez por quadro.
  let logFrame = 0;
  function paintLog() {
    if (logFrame) return;
    logFrame = requestAnimationFrame(() => {
      logFrame = 0;
      const el = $('fl-term'), pane = $('fl-pane'), last = $('fl-last');
      const r = runs.get(st.taskId), line = lastLine();
      if (el && r && termPick(r).node === 'log') { const stick = nearBottom(pane); el.innerHTML = termHtml(r); if (stick) pane.scrollTop = pane.scrollHeight; }
      if (last) { last.hidden = !line; last.textContent = line; }
      st.html = '';
    });
  }
  function loadLog(r) {
    const live = r.status === 'running' && !r.pretask, l = st.log;
    if (l.taskId === r.taskId && l.live === live) return;
    closeLogStream();
    const log = st.log; log.taskId = r.taskId; log.live = live;
    if (r.pretask) { log.loaded = true; return; }
    const url = `/api/runs/${encodeURIComponent(r.taskId)}/agent-log`;
    if (live) {
      const es = log.es = new EventSource(`${url}/stream`);
      // A reconexão manda o arquivo inteiro de novo: recomeça a lista.
      es.addEventListener('hello', () => { log.lines = []; log.rev++; log.loaded = true; log.error = ''; paintLog(); });
      es.addEventListener('log', e => { log.lines.push(JSON.parse(e.data)); log.rev++; if (log.lines.length > LOG_MAX) log.lines.splice(0, log.lines.length - LOG_MAX); paintLog(); });
      es.onerror = () => { if (!log.lines.length) { log.error = 'Sem conexão com o terminal ao vivo.'; paintLog(); } };
      return;
    }
    fetch(url).then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.text(); })
      .then(text => { log.lines = text.split('\n').filter(Boolean).slice(-LOG_MAX); log.rev++; log.loaded = true; }, e => { log.error = `Não deu para ler o log: ${e.message}`; })
      .then(() => { if (st.log === log) paintLog(); });
  }
  function loadAcs(r) {
    const c = st.acs.get(r.taskId);
    if (c && (c.loading || c.version === r.updatedAt)) return;
    const entry = { ...(c || {}), loading: true, version: r.updatedAt };
    st.acs.set(r.taskId, entry);
    api(`/api/runs/${encodeURIComponent(r.taskId)}/acceptance`).then(data => { entry.data = data; entry.error = null; }, e => { entry.error = e.message; })
      .then(() => { entry.loading = false; if (st.taskId === r.taskId) paint(); });
  }

  // ------------------------------------------------------------------ pintura
  // renderDetail() roda a cada mudança de qualquer run: só reescreve se o HTML mudou e devolve
  // foco, cursor e rolagem a quem estava digitando ou lendo.
  const focusKey = el => ['pick', 'gate', 'stage', 'to', 'id', 'tab', 'step', 'text'].map(k => el.dataset?.[k] || '').join('|');
  // Guarda foco e cursor antes de reescrever o HTML; a função devolvida os põe de volta.
  function keepFocus(host) {
    const a = document.activeElement;
    if (!host.contains(a)) return () => {};
    const focus = { id: a.id, data: a.dataset?.fl, val: focusKey(a), s: a.selectionStart, e: a.selectionEnd };
    return () => {
      const el = focus.id ? $(focus.id) : [...host.querySelectorAll(`[data-fl="${focus.data}"]`)].find(x => focusKey(x) === focus.val);
      el?.focus({ preventScroll: true });
      if (el && typeof focus.s === 'number' && /^(INPUT|TEXTAREA)$/.test(el.tagName)) el.setSelectionRange(focus.s, focus.e);
    };
  }
  function paint() {
    const r = runs.get(st.taskId), host = $('detail');
    if (!r || !document.body.classList.contains('flow-open')) return;
    window.FlowStage?.paint();
    const screen = { run: runHtml, decide: decideHtml }[st.screen](r);
    const html = `<div class="fl" data-screen="${st.screen}" data-task="${esc(r.taskId)}"><div class="stale-banner" id="staleBanner" role="status" aria-live="polite" hidden><span>${esc(StateVersion.MESSAGE)}</span><button type="button" class="ghost-btn" id="staleReload">Atualizar</button></div>
      <div class="fl-main"${st.modal ? ' inert' : ''}>${headHtml(r, st.screen)}${switchHtml(r, st.screen)}${screen}</div>
      <footer class="fl-foot"${st.modal ? ' inert' : ''}><span><kbd>A</kbd> acompanhar</span><span><kbd>D</kbd> decidir</span><span><kbd>G</kbd> ajustar gates</span>${st.screen === 'run' ? '<span><kbd>T</kbd> <kbd>L</kbd> terminal e log</span>' : ''}<span><kbd>Esc</kbd> ${st.home ? 'voltar ao Início' : 'voltar às runs'}</span><span id="fl-conn">${esc($('liveText')?.textContent || '')}</span></footer>${modalHtml(r)}</div>`;
    if (html === st.html && host.querySelector('.fl')) return;
    st.html = html;
    const refocus = keepFocus(host);
    // A saída aberta (out|id) só vale dentro do mesmo terminal: os ids se repetem entre etapas.
    const keepKey = x => (x.dataset.keep.startsWith('out|') ? `${$('fl-pane')?.dataset.keep}|${x.dataset.keep}` : x.dataset.keep);
    const keep = new Map([...host.querySelectorAll('[data-keep]')].map(x => [keepKey(x), { top: x.scrollTop, end: nearBottom(x) }]));
    const top = host.scrollTop, fresh = !host.querySelector(`.fl[data-screen="${st.screen}"]`);
    // A caixa de SQL tem campos próprios (authorization.js): o que foi digitado não volta ao texto original.
    // Só na mesma run: os ids se repetem, e a nota de um ticket não pode aparecer em outro.
    const same = host.querySelector('.fl')?.dataset?.task === r.taskId;
    const typed = (same ? [...host.querySelectorAll('.fl-sql textarea[id]')] : []).filter(x => x.value !== x.defaultValue).map(x => [x.id, x.value]);
    host.innerHTML = html;
    for (const [id, value] of typed) if ($(id)) $(id).value = value;
    host.scrollTop = fresh ? 0 : top;
    host.querySelectorAll('[data-keep]').forEach(x => { const k = keep.get(keepKey(x)); if (x.dataset.keep.startsWith('pane') && (!k || (k.end && 'stick' in x.dataset))) x.scrollTop = x.scrollHeight; else if (k) x.scrollTop = k.top; });
    refocus();
    renderStaleBanner();
    if (st.screen === 'decide' && r.state?.status === 'authorization-pending') window.Authorization?.wire(r);
  }

  // Chamado por renderDetail() com a run aberta. false = o detalhe antigo desenha.
  function render(r) {
    if (!on || st.classic) {
      window.FlowStage?.close(false);
      document.body.classList.remove('flow-open'); closeLogStream(); st.html = '';
      if (on) queueMicrotask(() => $('detail').querySelector('.rd-actions')?.insertAdjacentHTML('afterbegin', '<button type="button" class="ghost" data-fl="modern">Tela nova</button>'));
      return false;
    }
    if (st.taskId !== r.taskId) window.FlowStage?.close(false);
    if (st.taskId !== r.taskId) window.Busca?.sawRun(r);
    if (st.taskId !== r.taskId) Object.assign(st, { taskId: r.taskId, screen: st.next || 'run', modal: null, menu: false, error: '', html: '' });
    else if (st.next) st.screen = st.next;
    st.next = null;
    document.body.classList.add('flow-open');
    if (st.screen === 'run') loadLog(r); else if (st.log.taskId) closeLogStream();
    if (st.screen === 'run') { loadAcs(r); loadDoc(r); }
    paint();
    return true;
  }
  function enter(tab) { st.classic = false; st.modal = null; st.menu = false; st.next = tab === 'chat' ? 'decide' : 'run'; }
  function leave() {
    if (!document.body.classList.contains('flow-open') && !st.classic) return;
    window.FlowStage?.close(false);
    document.body.classList.remove('flow-open'); closeLogStream(); Object.assign(st, { taskId: null, html: '', modal: null, menu: false, classic: false, home: false, error: '' });
  }
  // Aberta pelo Início: Esc volta para lá, também depois de passar por Decidir, Gates ou outra run.
  function cameFromHome() { st.home = true; paint(); }
  function exit() { if (st.home) { st.home = false; window.Home.back(); } else backToList(); }
  function go(screen, id = st.taskId) {
    window.FlowStage?.close(false);
    st.error = ''; st.modal = null; st.menu = false; st.next = screen;
    const away = document.body.dataset.view !== 'runs'; // vindo da tela Gates, a run não está aberta
    if (away) window.Views.setView('runs');
    if (!away && id === selected) renderDetail(); else select(id, { quiet: true, open: true });
    $(screen === 'decide' ? 'fl-q' : 'fl-say')?.focus({ preventScroll: true });
  }
  // "Decidir": esta run, se ela parou; senão, a que espera há mais tempo.
  function goDecide(id) {
    const r = runs.get(st.taskId);
    go('decide', id || (M.asksYou(r) || answeredOf(r) ? r.taskId : asking()[0]?.run.taskId || r.taskId));
  }

  // ------------------------------------------------------------------ tela Gates
  // Da run: guarda a run e a tela para o "Voltar à run". Pelo menu, views.js chama enterGates() direto.
  function openGates(gate = null) {
    gt.next = { from: { id: st.taskId, screen: st.screen, home: st.home }, gate };
    window.Views.setView('gates');
  }
  function enterGates() {
    const came = gt.next;
    Object.assign(gt, { from: came?.from || null, gate: came?.gate || null, next: null, tab: 'config' });
    paintGates();
    // A tela entra no próximo quadro (views.js). Pelo menu, o foco fica no item do menu.
    requestAnimationFrame(() => { $('view').scrollTop = 0; if (came) $('fl-g-h')?.focus({ preventScroll: true }); });
  }
  function paintGates() {
    if (!gt.node) {
      gt.node = document.createElement('div');
      gt.node.className = 'fl'; gt.node.dataset.screen = 'gates';
      gt.node.addEventListener('click', onGatesClick);
    }
    const html = gatesHtml();
    if (html !== gt.html) { const refocus = keepFocus(gt.node); gt.html = html; gt.node.innerHTML = html; refocus(); }
    return gt.node;
  }
  // A run aberta na tela, se houver uma.
  const current = () => (on && document.body.classList.contains('flow-open') && document.body.dataset.view === 'runs' ? st.taskId : null);
  function gatesBack() { const f = gt.from; if (f && runs.get(f.id)) { go(f.screen, f.id); if (f.home) cameFromHome(); } }
  function onGatesClick(e) {
    const b = e.target.closest('[data-fl]');
    if (!b) return;
    const act = b.dataset.fl;
    if (act === 'gback') gatesBack();
    else if (act === 'gtab') { gt.tab = b.dataset.tab; paintGates(); }
    else if (act === 'gate') { const fromList = gt.tab !== 'config'; gt.gate = b.dataset.gate; gt.tab = 'config'; paintGates(); if (fromList) gt.node.querySelector(`.fl-gate[data-gate="${gt.gate}"]`)?.focus(); }
    else if (act === 'decide') go('decide', b.dataset.id);
    else if (act === 'open') go('run', b.dataset.id);
  }
  function gatesKey(e, stop) {
    if (e.key === 'Escape' && gt.from) { stop(); gatesBack(); }
    else if (e.key.toLowerCase() === 'd') { const b = gt.node?.querySelector('[data-fl="decide"]'); if (b) { stop(); b.click(); } }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      stop(); gt.tab = gt.tab === 'config' ? 'history' : 'config'; paintGates(); $(`fl-g-${gt.tab}`)?.focus();
    }
  }

  // ------------------------------------------------------------------ eventos
  $('detail').addEventListener('click', e => {
    const b = e.target.closest('[data-fl]');
    if (!b) return;
    const act = b.dataset.fl;
    if (act === 'menu') { st.menu ? closeMenu() : openMenu(); return; }
    if (b.getAttribute?.('role') === 'menuitem') closeMenu();
    if (act === 'back') backToList();
    else if (act === 'go') b.dataset.to === 'decide' ? goDecide() : go(b.dataset.to);
    else if (act === 'decide') goDecide(b.dataset.id);
    else if (act === 'open') go('run', b.dataset.id);
    else if (act === 'stage') window.FlowStage?.open(st.taskId, b.dataset.stage);
    else if (act === 'gate') openGates(b.dataset.gate);
    else if (act === 'gates') openGates();
    else if (act === 'compare') { window.Compare.open([st.taskId, '']); requestAnimationFrame(() => $('cmp-sel-b')?.focus()); }
    else if (act === 'tab') { st.tab = b.dataset.tab; paint(); }
    else if (act === 'step') showStep(b.dataset.step);
    else if (act === 'out') {
      const r = runs.get(st.taskId), key = docKey(r, termPick(r)), open = st.outs.get(key) || new Set();
      if (!open.delete(b.dataset.id)) open.add(b.dataset.id);
      st.outs.set(key, open); paint();
    }
    else if (act === 'hint') { st.msgs[st.taskId] = b.dataset.text; const f = $('fl-msg'); if (f) { f.value = b.dataset.text; f.focus(); } }
    else if (act === 'classic') { st.classic = true; st.menu = false; renderDetail(); queueMicrotask(() => $('detail').querySelector('[data-fl="modern"]')?.focus({ preventScroll: true })); } // o item do menu sumiu com a tela
    else if (act === 'modern') { st.classic = false; renderDetail(); $('fl-menu-btn')?.focus({ preventScroll: true }); }
    else if (act === 'link') copy(`${location.origin}${location.pathname}#run/${encodeURIComponent(st.taskId)}`, 'Link copiado.');
    else if (act === 'copy') copy(b.dataset.text, 'Copiado.');
    else if (act === 'pick') { st.pick[st.taskId] = b.dataset.pick; st.error = ''; paint(); }
    else if (act === 'quick') { st.notes[st.taskId] = b.dataset.text; const ta = $('fl-note'); if (ta) ta.value = b.dataset.text; paint(); $('fl-note')?.focus(); }
    else if (act === 'answer') answer();
    else if (act === 'log') openLog(st.taskId, runs.get(st.taskId)?.status);
    else if (act === 'modal') openModal(b.dataset.modal);
    else if (act === 'close') closeModal();
  });
  function showStep(node, attempt) {
    st.step = { taskId: st.taskId, node, attempt };
    for (const [k, v] of st.docs) if (v.error) st.docs.delete(k);
    loadDoc(runs.get(st.taskId)); paint();
  }
  $('detail').addEventListener('change', e => { if (e.target.id === 'fl-att') showStep(e.target.dataset.node, Number(e.target.value)); });
  $('detail').addEventListener('input', e => {
    if (e.target.id === 'fl-msg') st.msgs[st.taskId] = e.target.value;
    if (e.target.id === 'fl-note') { st.notes[st.taskId] = e.target.value; paint(); }
  });
  $('detail').addEventListener('submit', e => { if (e.target.dataset.flForm === 'message') { e.preventDefault(); sendMessageForm(); } });

  // Clique fora fecha o menu. Depois da ação do clique: repintar antes derrubaria o envio de um formulário.
  document.addEventListener('click', e => { if (st.menu && !e.target.closest?.('.fl-menu-wrap')) setTimeout(() => closeMenu(false)); });
  function menuKey(e, stop) {
    if (e.key === 'Escape') { stop(); closeMenu(); return; }
    if (e.key === 'Tab') { closeMenu(); return; } // segue para o controle depois do botão
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const items = menuItems(), i = items.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key];
    if (to !== undefined) { stop(); items[(to + items.length) % items.length]?.focus(); }
    else if (e.key.toLowerCase() === 'g') { stop(); openGates(); }
    else if (e.key.length === 1 && e.key !== ' ') stop(); // com o menu aberto, os atalhos da tela esperam
  }

  document.addEventListener('keydown', e => {
    const gatesOpen = on && document.body.dataset.view === 'gates';
    if ((!gatesOpen && (!document.body.classList.contains('flow-open') || document.body.dataset.view !== 'runs')) || e.defaultPrevented) return;
    if (document.querySelector('.log-drawer.open, .overlay:not([hidden])')) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    // Painel do watcher aberto por cima: as letras não agem na tela de trás e Esc fecha só o painel.
    if (document.querySelector('.wctl-panel:not([hidden])')) { if (e.key === 'Escape') { stop(); $('wctlChip').click(); $('sbWatcher').focus(); } return; }
    if (gatesOpen) { if (!e.metaKey && !e.ctrlKey && !e.altKey) gatesKey(e, stop); return; }
    if (st.menu) { menuKey(e, stop); return; }
    if (st.modal) { if (e.key === 'Escape') { stop(); closeModal(); } return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && st.screen === 'decide') { stop(); answer(); return; }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (typing) { if (e.key === 'Escape' && $('detail').contains(document.activeElement)) { stop(); document.activeElement.blur(); } return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const opts = st.screen === 'decide' ? [...$('detail').querySelectorAll('.fl-opt')] : [];
    if (k === 'a') { stop(); go('run'); }
    else if (k === 'd') { stop(); goDecide(); }
    else if (k === 'g') { stop(); openGates(); }
    else if ((k === 't' || k === 'l') && st.screen === 'run') { stop(); st.tab = k === 't' ? 'term' : 'log'; paint(); $(`fl-tab-${st.tab}`)?.focus({ preventScroll: true }); }
    else if (k === 'escape') { stop(); exit(); }
    else if (/^[1-9]$/.test(k)) { stop(); opts[Number(k) - 1]?.click(); }
    else if (/^arrow/.test(k) && opts.includes(document.activeElement)) {
      stop();
      const i = opts.indexOf(document.activeElement) + (k === 'arrowright' || k === 'arrowdown' ? 1 : -1), id = opts[(i + opts.length) % opts.length].dataset.pick;
      st.pick[st.taskId] = id; paint(); $('detail').querySelector(`[data-pick="${CSS.escape(id)}"]`)?.focus();
    } else if (k === 'j' || k === 'k') stop(); // atalhos das abas do detalhe antigo
  }, true);

  // Tempos na tela ("há 4 min") e estado da conexão, que fica no topo escondido.
  setInterval(() => { if (document.hidden) return; if (document.body.dataset.view === 'gates') paintGates(); else if (!st.busy) paint(); }, 30000);
  if ($('liveText')) new MutationObserver(() => { for (const id of ['fl-conn', 'fl-g-conn']) if ($(id)) $(id).textContent = $('liveText').textContent; }).observe($('liveText'), { childList: true, characterData: true, subtree: true });

  // Flag desligada, erro HTTP ou sem rede: o detalhe de sempre continua.
  async function probe() {
    // Gates só entra depois da resposta: até lá, avisa em vez de mostrar outra tela ou nada.
    const hold = window.Views?.firstView?.() === 'gates';
    if (hold) { document.body.dataset.view = 'gates'; $('view').innerHTML = '<div class="vempty" role="status">Carregando Gates…</div>'; }
    let shell = true; // a moldura nova é a padrão; só o servidor a desliga
    try {
      const res = await fetch('/api/run-flow', { cache: 'no-store' });
      const flags = res.ok ? await res.json() : {};
      on = flags.enabled === true; shell = flags.shell !== false;
    } catch { on = false; }
    if (hold && !on && document.body.dataset.view === 'gates') { document.body.dataset.view = 'runs'; $('view').innerHTML = ''; }
    window.FlowShell?.set(on || shell); // as telas novas usam as cores da moldura
    if (on && window.Views) {
      window.Views.addView('gates', 'Gates', 'Governança', ICONS.gate, { create: true });
      window.Home?.start(); // tela inicial; precisa de Gates já no menu, por causa do link direto
      window.RunsScreen?.start(); // depois do Início, que decide a tela de abertura
      window.Busca?.start(); // no lugar da paleta de ux.js
      if (window.Views.firstView() === 'gates') window.Views.setView('gates'); // link direto
      window.Views.refresh(); // o menu passa a contar pelas telas novas
    }
    if (on && runOpen && runs.get(selected)) renderDetail();
    return on;
  }

  // O modal das etapas usa os mesmos critérios já lidos pela tela.
  window.FlowStage?.attach({ acs: id => { const r = runs.get(id); if (r) loadAcs(r); return st.acs.get(id); }, reloadAcs: id => { st.acs.delete(id); const r = runs.get(id); if (r) loadAcs(r); } });
  window.RunFlow = { render, enter, leave, cameFromHome, probe, isOn: () => on, current, gates: () => (current() ? openGates() : window.Views.setView('gates')), isAnswered: r => !!answeredOf(r) || M.replyQueued(r), runHtml, decideHtml, enterGates, gatesView: { render: paintGates } };
  probe();
})();
