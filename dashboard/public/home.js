// home.js — tela Início (canvas "Espectro — Redesign", Main): o que espera a pessoa, o que está rodando, o custo
// de hoje e o que aconteceu. Só entra com PRISMA_RUN_FLOW=on: flow.js chama start() depois de perguntar à API.
// Contas em home-model.js; aqui só HTML e eventos. Só lê: quem responde é a tela Decisão (flow.js).
// Script clássico, antes de flow.js; usa os globais do script principal.
(() => {
  'use strict';
  const H = window.HomeModel, F = window.FlowModel;
  const POLL_MS = 30000, FEED = 5, FEED_MORE = 10;
  const ICONS = {
    home: 'M3 11l9-7 9 7v9H3z', list: 'M4 6h16M4 12h16M4 18h10', plus: 'M12 5v14M5 12h14', check: 'M5 12l5 5 9-11',
    decision: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z', failure: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9 9l6 6M15 9l-6 6',
    qa: 'M20 11a8 8 0 10-2.3 5.7M20 4v7h-7', pr: 'M6 8v8M6 8a2 2 0 100-4 2 2 0 000 4zM6 20a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM18 9c0 5-12 3-12 7',
    declined: 'M6 8v8M6 8a2 2 0 100-4 2 2 0 000 4zM6 20a2 2 0 100-4 2 2 0 000 4zM15 5l5 5M20 5l-5 5M17.5 13v3a2 2 0 100 4 2 2 0 000-4', ticket: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4', off: 'M12 3v9M6.3 6.8a8 8 0 1011.4 0',
  };
  const TONE = { decision: 'wait', ticket: 'wait', failure: 'fail', qa: 'fail', declined: 'fail', pr: 'now' };
  const icon = (d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[d]}"/></svg>`;

  let on = false, node = null;
  const st = { runs: 'loading', pending: { list: [], unreadable: [], unchecked: null, error: '', loading: false, read: false }, open: new Set(), feed: FEED, html: new Map() };

  const visible = () => [...runs.values()].filter(r => !isHidden(r));
  const items = () => H.queue(visible(), st.pending.list, { skip: r => !!window.RunFlow?.isAnswered?.(r) });
  const count = () => items().items.length;
  const nameOf = x => { const t = x.run ? titleOf(x.run) : { num: `#${x.pending.ticketId}`, text: x.pending.subject || '' }; return { num: t.num || x.run?.taskId || '', text: t.text || '' }; };
  const watcherOff = () => $('sbWatcher')?.dataset?.tone === 'off';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const hhmm = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function whenOf(t) {
    const today = H.startOfDay(Date.now());
    if (t >= today) return hhmm(t);
    return t >= H.startOfDay(today - 1) ? `ontem ${hhmm(t)}` : `${new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hhmm(t)}`;
  }

  // ------------------------------------------------------------------ partes
  const retry = what => `<button type="button" class="fl-btn" data-hm="retry" data-key="retry-${what}">Tentar de novo</button>`;
  const failed = (what, msg) => `<p class="hm-fail" role="status"><span class="err">${esc(msg)}</span>${retry(what)}</p>`;
  // Sem nenhuma run lida ainda, cada parte diz se está carregando ou se falhou. Depois, os dados antigos ficam na tela.
  const notReady = what => (st.runs === 'loading' ? '<p class="hm-empty">Carregando…</p>' : st.runs === 'error' && !runs.size ? failed(what, 'Não deu para carregar as runs.') : '');

  function kpi(label, value, tone, notes) {
    return `<div class="fl-kpi"><span>${label}</span><b class="num ${value == null ? 'none' : tone}">${esc(value ?? 'sem medição')}</b>${notes.filter(Boolean).map(n => `<small class="${n.tone || ''}">${esc(n.text || n)}</small>`).join('')}</div>`;
  }
  // Lista vazia só quer dizer "nada" quando tudo foi lido.
  const unknown = broken => (st.pending.error || st.pending.unchecked || st.pending.unreadable.length || broken.length || (st.runs === 'error' && runs.size) ? 'leitura incompleta' : st.pending.read ? '' : 'carregando');
  function numbersHtml() {
    const blank = l => kpi(l, st.runs === 'loading' ? 'carregando' : 'sem leitura', 'idle', []);
    if (notReady('')) return `${st.pending.list.length ? kpi('Esperando você', plural(st.pending.list.length, 'ticket', 'tickets'), 'wait', ['sem contar as runs, que não foram lidas']) : blank('Esperando você')}${blank('Rodando')}${blank('Custo de hoje')}`;
    const now = Date.now(), { items: list, broken } = items(), live = H.running(visible(), now).list, cost = H.costToday(visible(), now);
    const oldest = list.find(x => x.since != null), going = live.filter(x => x.elapsed != null), hot = going.filter(x => x.tone).length, idle = live.length - going.length;
    const gap = unknown(broken), pace = !going.length ? '' : hot ? `${plural(hot, 'passou', 'passaram')} da metade do tempo da etapa` : idle ? '' : 'todas dentro do tempo da etapa';
    const costNote = 'estimado pelo preço da API, das runs que estão na lista, sem contar a etapa que está rodando';
    return kpi('Esperando você', list.length ? plural(list.length, 'ticket', 'tickets') : gap || 'nada', list.length ? H.ageTone(oldest?.since, now) === 'fail' ? 'fail' : 'wait' : gap ? 'idle' : 'done',
      [!list.length ? (gap ? '' : 'nenhuma run nem ticket parado por você') : oldest ? `o mais antigo espera há ${F.dur(now - oldest.since)}` : 'sem hora gravada'])
      + kpi('Rodando', live.length ? plural(live.length, 'run', 'runs') : 'nada', live.length ? 'now' : 'idle',
        live.length ? [pace, idle ? `${idle === live.length ? (idle === 1 ? 'espera' : 'todas esperam') : plural(idle, 'espera', 'esperam')} a próxima etapa começar` : ''] : ['nenhuma etapa em andamento'])
      + kpi('Custo de hoje', cost.kind === 'ok' ? fmtUsd(cost.usd) : cost.kind === 'none' ? 'nada terminou hoje' : null, cost.kind === 'none' ? 'none' : '',
        [cost.partial ? { text: 'parcial: falta o custo de alguma etapa que terminou hoje', tone: 'wait' } : null, cost.kind === 'none' ? 'o custo entra quando uma etapa termina' : cost.kind === 'ok' ? costNote : 'as etapas de hoje terminaram sem custo gravado']);
  }

  const offHtml = () => (watcherOff() ? `${icon('off', 16)}<p><b>O watcher está parado.</b> Nenhuma run anda até ele ligar, e as suas respostas ficam guardadas.</p><button type="button" class="fl-btn" data-hm="watcher" data-key="watcher">Abrir o controle</button>` : '');

  function waitHtml(x, now) {
    if (x.since != null) return `<span class="hm-age num ${H.ageTone(x.since, now)}">há ${esc(F.dur(now - x.since))}</span>`;
    return `<span class="hm-age num">sem hora gravada${x.seenAt ? `, conferido há ${esc(F.dur(now - x.seenAt))}` : ''}</span>`;
  }
  function stepsHtml(x) {
    const p = x.pending, file = p.file ? `<code>${esc(p.file)}</code>` : '';
    const steps = p.kind === 'question'
      ? [`Escreva a resposta no arquivo ${file}, na pasta do projeto, embaixo do título “Resposta”.`, 'Salve. O Espectro lê no próximo ciclo e começa o ticket.']
      : [file ? `Complete o que falta no arquivo ${file}, na pasta do projeto.` : 'Complete o que falta na descrição do ticket, no Redmine.', 'Para seguir assim mesmo, comente “aceito” no ticket.', 'O Espectro confere de novo sozinho no próximo ciclo.'];
    const what = p.kind === 'question' ? `<h4>A pergunta</h4><p class="hm-q">${esc(p.question)}</p>` : `<h4>O que falta</h4><ul>${(p.missing || []).map(m => `<li>${esc(m)}</li>`).join('') || '<li>A conferência não gravou o motivo. O comentário do Espectro no ticket explica.</li>'}</ul>`;
    return `<div class="hm-steps" id="hm-steps-${esc(x.key)}">${what}<h4>Onde resolver</h4><ol>${steps.map(s => `<li>${s}</li>`).join('')}</ol></div>`;
  }
  function itemHtml(x, now) {
    const k = H.KINDS[x.kind], { num, text } = nameOf(x), open = x.kind === 'ticket' && st.open.has(x.key), about = `aria-label="${esc(`${k.button}: ${num} ${text}`)}" data-key="${esc(x.key)}"`;
    const button = x.kind === 'ticket' ? `<button type="button" class="fl-pbtn" data-hm="steps" ${about} aria-expanded="${open}" aria-controls="hm-steps-${esc(x.key)}">${k.button}</button>`
      : x.kind !== 'pr' && x.kind !== 'declined' ? `<button type="button" class="fl-pbtn" data-hm="decide" data-id="${esc(x.run.taskId)}" ${about}>${k.button}</button>`
        : x.url ? `<a class="fl-pbtn" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" ${about}>${k.button}</a>`
          : `<button type="button" class="fl-pbtn" data-hm="run" data-id="${esc(x.run.taskId)}" data-key="${esc(x.key)}">Ver a run</button>`; // PR gravado sem endereço
    return `<li class="hm-item ${TONE[x.kind]}"><span class="hm-ic" aria-hidden="true">${icon(x.kind, 16)}</span>
      <div class="hm-body"><p class="hm-meta"><span class="hm-kind">${k.label}</span><span class="mono hm-num">${esc(num)}</span><span class="hm-title" title="${esc(text)}">${esc(text)}</span>${waitHtml(x, now)}</p>
        <h3>${esc(x.question)}</h3><p class="hm-why" title="${esc(x.reason)}">${esc(x.reason)}</p>${x.links?.length ? `<p class="hm-prs">PRs: ${x.links.map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" data-key="${esc(`${x.key}-${l.name}`)}">${esc(l.name)}</a>`).join(', ')}</p>` : ''}${open ? stepsHtml(x) : ''}</div>${button}</li>`;
  }
  // O ticket pode ter mudado desde então: a fila pode ter um a mais ou a menos.
  function uncheckedText({ tickets, oldest }) {
    return `O Redmine não respondeu sobre ${plural(tickets, 'ticket', 'tickets')}. ${oldest ? `A situação ${tickets === 1 ? 'dele' : 'deles'} aqui é a da última leitura, a mais antiga de ${whenOf(Date.parse(oldest))}` : `A situação ${tickets === 1 ? 'dele' : 'deles'} não é conhecida`}: a fila pode estar desatualizada.`;
  }
  function queueHtml() {
    const now = Date.now(), { items: list, broken } = items(), wait = notReady('queue'), p = st.pending;
    const notes = [
      st.runs === 'error' && runs.size ? failed('runs', 'Não deu para atualizar as runs. A lista é da última leitura.') : '',
      p.unchecked ? `<p class="hm-fail" role="status"><span class="wait">${esc(uncheckedText(p.unchecked))}</span>${retry('redmine')}</p>` : '',
      p.error ? failed('pending', 'Não deu para ler os tickets parados antes da run.') : '',
      p.unreadable.length ? `<p class="hm-fail"><span class="err">${esc(`${p.unreadable.length === 1 ? 'O aviso de um ticket está ilegível' : `Os avisos de ${p.unreadable.length} tickets estão ilegíveis`}: ${p.unreadable.map(id => `#${id}`).join(', ')}. Confira a pasta das runs.`)}</span></p>` : '',
      broken.length ? `<p class="hm-fail"><span class="err">${esc(`${broken.length === 1 ? 'Uma run ficou' : `${broken.length} runs ficaram`} de fora porque o arquivo dela não pôde ser lido: ${broken.join(', ')}.`)}</span></p>` : '',
    ].join('');
    return `<header class="hm-h"><h2 id="hm-q-h">Aguardando você</h2><span class="fl-dim">o que espera há mais tempo primeiro</span></header>${notes}${wait}${
      wait && !list.length ? '' : (list.length ? `<ol class="hm-list">${list.map(x => itemHtml(x, now)).join('')}</ol>`
        : unknown(broken) ? (unknown(broken) === 'carregando' ? '<p class="hm-empty">Carregando…</p>' : '<p class="hm-empty">Nada mais na fila, até onde deu para ler.</p>')
        : `<div class="hm-none"><span aria-hidden="true">${icon('check', 20)}</span><div><h3>Nada espera você agora</h3><p>Quando uma run parar, um PR abrir ou o QA recusar uma entrega, aparece aqui.</p></div></div>`)}`;
  }

  function runningHtml() {
    const wait = notReady('running'), { list, stalled } = H.running(visible()), off = watcherOff();
    const card = x => {
      const { num, text } = nameOf(x);
      const words = { done: 'terminou', now: 'agora', waiting: 'agora', next: 'depois', skipped: 'não roda nesta run' };
      return `<li><button type="button" class="hm-run" data-hm="run" data-id="${esc(x.run.taskId)}" data-key="run-${esc(x.run.taskId)}">
        <span class="hm-run-h"><span class="mono hm-num">${esc(num)}</span><b>${esc(text)}</b></span>
        <span class="hm-trail" role="img" aria-label="${esc(x.stations.map(s => `${s.label}: ${words[s.state]}`).join(', '))}">${x.stations.map(s => `<i class="${s.state}" title="${esc(`${s.label}: ${words[s.state]}`)}"></i>`).join('')}</span>
        <span class="hm-run-f"><span>${esc(x.elapsed == null && off ? `${x.stage}, quando o watcher ligar` : x.stage)}</span>${x.elapsed == null ? '' : `<span class="num ${x.tone}" title="${esc(`limite da etapa: ${F.dur(x.limit)}`)}">há ${esc(F.dur(x.elapsed))}</span>`}</span></button></li>`;
    };
    return `<header class="hm-h"><h2 id="hm-r-h">Rodando agora</h2><span class="fl-dim">${wait || !list.length ? '' : plural(list.length, 'run', 'runs')}</span></header>${
      wait || (list.length ? `<ul class="hm-runs">${list.map(card).join('')}</ul>` : `<p class="hm-empty">Nenhuma run rodando. ${off ? 'Nada anda até o watcher ligar.' : 'O Espectro começa a próxima quando um ticket estiver pronto.'}</p>`)}${
      !wait && stalled.length ? `<div class="hm-stalled"><p>${stalled.length === 1 ? 'Uma run parou no meio da etapa. O Espectro costuma recomeçar sozinho:' : 'Runs que pararam no meio da etapa. O Espectro costuma recomeçar sozinho:'}</p><ul>${stalled.map(r => { const t = titleOf(r); return `<li><button type="button" class="fl-link" data-hm="run" data-id="${esc(r.taskId)}" data-key="stalled-${esc(r.taskId)}">${esc(`${t.num || r.taskId} ${t.text}`)}</button></li>`; }).join('')}</ul></div>` : ''}`;
  }

  function feedHtml() {
    const wait = notReady('feed'), all = wait ? [] : H.facts(visible()), shown = all.slice(0, st.feed), left = all.length - shown.length;
    return `<header class="hm-h"><h2 id="hm-f-h">O que aconteceu</h2><span class="fl-dim">o mais recente primeiro</span></header>${
      wait || (shown.length ? `<ol class="hm-feed">${shown.map(f => { const { num, text } = nameOf(f); return `<li><button type="button" data-hm="run" data-id="${esc(f.run.taskId)}" data-key="fact-${f.at}-${esc(f.run.taskId)}-${esc(f.text)}">
        <time class="num" datetime="${new Date(f.at).toISOString()}">${esc(whenOf(f.at))}</time><span class="hm-fact"><b class="mono">${esc(num)}</b> ${esc(text)} <span>${esc(f.text)}</span></span></button></li>`; }).join('')}</ol>` : '<p class="hm-empty">Nada gravado ainda. Os fatos aparecem quando a primeira run andar.</p>')}${
      left ? `<button type="button" class="fl-btn hm-more" data-hm="more" data-key="more">Ver mais ${Math.min(left, FEED_MORE)}</button>` : ''}`;
  }
  const liveHtml = () => { const ok = /\bon\b/.test($('live')?.className || ''); return `<i class="${ok ? 'on' : ''}" aria-hidden="true"></i>${esc($('liveText')?.textContent || '')}`; };

  // ------------------------------------------------------------------ pintura
  const PARTS = { live: liveHtml, numbers: numbersHtml, off: offHtml, queue: queueHtml, running: runningHtml, feed: feedHtml };
  function build() {
    node = document.createElement('div');
    node.className = 'fl hm';
    node.innerHTML = `<header class="fl-head"><h1 class="fl-title" id="hm-title" tabindex="-1">Início</h1><span class="hm-live" id="hm-live"></span>
        <span class="fl-actions"><button type="button" class="fl-btn" data-hm="runs">${icon('list')}Todas as runs</button><button type="button" class="fl-pbtn" data-hm="tickets">${icon('plus')}Começar um ticket</button></span></header>
      <section class="fl-strip hm-numbers" id="hm-numbers" aria-label="Resumo de agora"></section>
      <div class="hm-off" id="hm-off" role="status"></div>
      <div class="hm-cols"><div class="hm-main"><section class="hm-queue" id="hm-queue" aria-labelledby="hm-q-h"></section><section class="hm-feed-s" id="hm-feed" aria-labelledby="hm-f-h"></section></div>
        <aside class="hm-side" id="hm-running" aria-labelledby="hm-r-h"></aside></div>`;
    node.addEventListener('click', onClick);
  }
  // Cada parte se redesenha sozinha, só quando muda, e devolve o foco ao mesmo botão. Uma que falha não esconde as outras.
  function paint() {
    if (!node) build();
    for (const [part, html] of Object.entries(PARTS)) {
      const el = node.querySelector(`#hm-${part}`);
      let next;
      try { next = html(); } catch { next = failed(part, 'Não deu para montar esta parte.'); }
      if (st.html.get(part) === next) continue;
      const act = document.activeElement, key = el.contains(act) ? act.dataset?.key : null;
      st.html.set(part, next);
      el.innerHTML = next;
      if (key) ([...el.querySelectorAll('[data-key]')].find(b => b.dataset.key === key) || node.querySelector('#hm-title')).focus({ preventScroll: true });
    }
    return node;
  }
  // Conta e tela juntas: rodapé, título da aba e número do alto leem a mesma fila.
  function changed() {
    if (!on) return;
    if (window.Views.current() === 'inicio') paint();
    window.RunsScreen?.changed();
    window.Busca?.changed();
    window.FlowShell?.paintStatus();
    updateTitle();
  }

  // ------------------------------------------------------------------ dados e eventos
  async function loadPending() {
    const p = st.pending;
    if (p.loading) return;
    p.loading = true;
    try { const data = await api('/api/pending-tickets'); Object.assign(p, { list: data.tickets || [], unreadable: data.unreadable || [], unchecked: data.unchecked || null, error: '', read: true }); } catch (e) { p.error = e.message || 'erro'; }
    p.loading = false;
    changed();
  }
  function openRun(id, tab, key) {
    if (!runs.get(id)) return;
    left = { key, top: $('view')?.scrollTop || 0 };
    window.Views.openRun(id); openRunDetail(tab);
    window.RunFlow?.cameFromHome?.();
    $(tab === 'chat' ? 'fl-q' : 'fl-say')?.focus({ preventScroll: true });
  }
  // A varredura do servidor pergunta de novo ao Redmine; só depois vale reler.
  async function retryAll() {
    if (st.pending.unchecked) await api('/api/archived-open/refresh', { method: 'POST' }).catch(() => {});
    refreshRuns(); loadPending();
  }
  // Volta da run aberta por aqui (Esc na tela dela): mesma rolagem, foco no item de onde saiu.
  let left = null;
  function back() {
    window.Views.setView('inicio');
    requestAnimationFrame(() => { if (left) $('view').scrollTop = left.top; ([...node.querySelectorAll('[data-key]')].find(b => b.dataset.key === left?.key) || node.querySelector('#hm-title')).focus({ preventScroll: true }); });
  }
  // O destino do botão de um item da fila, pedido pela Busca. Esc na run aberta por ela volta para Runs.
  function answer(key) {
    const x = items().items.find(i => i.key === key);
    if (!x) return;
    if (x.kind === 'ticket') {
      st.open.add(key); window.Views.setView('inicio'); paint();
      requestAnimationFrame(() => { const b = [...node.querySelectorAll('[data-key]')].find(i => i.dataset.key === key); b?.focus(); b?.closest('.hm-item')?.scrollIntoView({ block: 'nearest' }); });
    } else if (['pr', 'declined'].includes(x.kind) && x.url) window.open(x.url, '_blank', 'noopener,noreferrer');
    else {
      const asks = !['pr', 'declined'].includes(x.kind);
      window.Views.openRun(x.run.taskId); openRunDetail(asks ? 'chat' : undefined);
      $(asks ? 'fl-q' : 'fl-say')?.focus({ preventScroll: true });
    }
  }
  function onClick(e) {
    const b = e.target.closest('[data-hm]');
    if (!b) return;
    const act = b.dataset.hm, id = b.dataset.id;
    if (act === 'runs') window.Views.setView('runs');
    else if (act === 'tickets') window.Views.setView('redmine');
    else if (act === 'decide') openRun(id, 'chat', b.dataset.key);
    else if (act === 'run') openRun(id, undefined, b.dataset.key);
    else if (act === 'steps') { const key = b.dataset.key; if (!st.open.delete(key)) st.open.add(key); paint(); }
    else if (act === 'more') { st.feed += FEED_MORE; paint(); }
    else if (act === 'watcher') { e.stopPropagation(); $('sbWatcher')?.click(); }
    else if (act === 'retry') retryAll();
  }

  // Chamado uma vez, com a flag ligada (flow.js, probe).
  function start() {
    if (on) return;
    on = true;
    if (runs.size) st.runs = 'ready';
    document.querySelector('.app-brand')?.setAttribute('href', '#inicio');
    window.Views.setHome('Início', ICONS.home);
    loadPending();
    setInterval(() => { if (!document.hidden) loadPending(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadPending(); });
    // Conexão e watcher moram em outros scripts, que só trocam o elemento deles.
    for (const [id, what] of [['liveText', { childList: true, characterData: true, subtree: true }], ['sbWatcher', { attributes: true, attributeFilter: ['data-tone'] }]]) if ($(id)) new MutationObserver(changed).observe($(id), what);
    changed();
  }
  window.Home = { start, isOn: () => on, count, running: () => H.running(visible()).list.length, changed, back, answer, render: paint,
    // A tela Runs usa a mesma fila, o mesmo estado de leitura e os mesmos avisos.
    queue: items, visible, status: () => st.runs, unchecked: () => (st.pending.unchecked ? uncheckedText(st.pending.unchecked) : ''), retry: retryAll, ui: { icon, live: liveHtml, off: offHtml },
    loaded() { st.runs = 'ready'; changed(); if (on) loadPending(); }, failed() { st.runs = 'error'; changed(); } };
})();
