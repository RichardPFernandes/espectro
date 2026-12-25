// runs-screen.js — tela Runs (canvas "Espectro — Redesign", Runs): o dia em barras e a lista de todas as runs.
// Só entra com PRISMA_RUN_FLOW=on: flow.js chama start(). A tela continua sendo a visão "runs": sem run aberta,
// ela fica no lugar da lista e do painel antigos, que seguem no index.html para quando a flag está desligada.
// Contas em runs-screen-model.js. Remover, arquivar e comparar são as funções que já existiam.
// Script clássico, entre home.js e flow.js; usa os globais do script principal.
(() => {
  'use strict';
  const M = window.RunsScreenModel, F = window.FlowModel;
  const DAY_MAX = 6;
  const COLS = [['run', 'Run'], ['stage', 'Etapa'], ['cost', 'Custo'], ['time', 'Duração'], ['changed', 'Mudou']];
  const LEGEND = [['work', 'Passou'], ['run', 'Rodando'], ['wait', 'Esperando você'], ['fail', 'Não passou'], ['gap', 'Hora não gravada']];
  const STATION = { done: 'terminou', now: 'agora', waiting: 'parou aqui', next: 'depois', skipped: 'não roda nesta run' };

  let on = false, node = null, tip = null, top = 0, last = null, rowsNow = [], tickets = 0, sized = 0;
  const st = { filter: 'all', q: '', sort: null, moreDay: false, html: new Map(), anchor: null };

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const icon = (d, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const CHECK = icon('M5 12l5 5 9-11', 12);
  const hhmm = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const showing = () => on && document.body.dataset.view === 'runs' && !runOpen;
  const unread = () => !runs.size && window.Home.status() !== 'ready'; // nada lido ainda: não dá para dizer zero
  const dayOpen = () => prefs.runsDay !== 'closed';
  const allRuns = () => [...runs.values()];
  const removed = () => allRuns().filter(isHidden);

  // Uma leitura das runs por mudança; digitar na busca só filtra o que já foi contado.
  function read() {
    const answered = r => !!window.RunFlow?.isAnswered?.(r), opts = { answered, titleOf };
    const got = M.rows(window.Home.visible(), window.Home.queue(), opts);
    rowsNow = got.rows; tickets = got.tickets;
    for (const id of [...picked]) if (!runs.has(id)) picked.delete(id); // arquivada ou fechada desde que foi marcada
  }
  const inView = () => (st.filter === 'hidden'
    ? M.view(M.rows(removed(), { items: [], broken: [] }, { titleOf }).rows.map(x => ({ ...x, tone: 'idle', text: 'Removida da lista' })), { q: st.q, sort: st.sort })
    : M.view(rowsNow, st));

  // ------------------------------------------------------------------ o dia
  function noteOf({ row, parts }) {
    const fails = parts.filter(p => p.kind === 'fail').length;
    return row.item?.kind === 'decision' ? 'esperando você' : row.bucket === 'wait' || row.bucket === 'run' ? row.text : fails ? plural(fails, 'tentativa não passou', 'tentativas não passaram') : '';
  }
  // Largura da área do dia e da coluna dos nomes: em janela larga ela cresce até caber o título mais longo.
  const dayWidth = () => node.querySelector('#rn-day').clientWidth || innerWidth - 232;
  const nameWidth = shown => (dayWidth() < 1500 ? 220 : Math.round(Math.min(640, Math.max(220, ...shown.map(d => d.row.title.length * 6.4 + 80)))));
  // Fração da barra que o texto mais longo ocupa (letra de 11 px), até metade dela.
  function noteShare(notes, name) {
    return Math.min(0.5, (Math.max(...notes.map(n => n.length)) * 5.8 + 12) / Math.max(200, dayWidth() - 40 - name));
  }
  function dayHtml() {
    const open = dayOpen(), now = Date.now(), all = M.day(rowsNow, now), shown = st.moreDay ? all.rows : all.rows.slice(0, DAY_MAX), left = all.rows.length - DAY_MAX;
    const name = nameWidth(shown), d = open && shown.length ? M.withRoom(all, now, noteShare(shown.map(noteOf), name)) : all;
    const head = `<header class="rn-day-h"><h2 id="rn-d-h"><button type="button" class="rn-fold" data-rn="day" data-key="day" aria-expanded="${open}">${icon('M6 9l6 6 6-6')}O dia em runs</button></h2>
      <span class="fl-dim">${unread() ? 'sem leitura das runs' : !d.rows.length ? 'nenhuma run andou hoje' : `${plural(d.rows.length, 'run andou', 'runs andaram')} hoje${open ? ` · desde ${hhmm(d.from)}` : ''}`}</span>
      ${open && d.rows.length ? `<ul class="rn-legend" aria-label="Legenda">${LEGEND.map(([k, l]) => `<li><i class="k-${k}" aria-hidden="true"></i>${l}</li>`).join('')}</ul>` : ''}</header>`;
    if (!open || !d.rows.length) return head;
    const pos = t => ((t - d.from) / (d.to - d.from)) * 100, at = t => `${pos(t).toFixed(2)}%`;
    const grid = `${d.ticks.slice(1, -1).map(t => `<i class="rn-tick" style="left:${at(t)}" aria-hidden="true"></i>`).join('')}<i class="rn-now" style="left:${at(now)}" aria-hidden="true"></i>`;
    const bar = ({ row, parts }) => {
      const name = `${row.num} ${row.title}`, end = Math.max(...parts.map(p => p.to)), note = noteOf({ row, parts });
      return `<li><button type="button" class="rn-day-n" data-rn="open" data-id="${esc(row.id)}" data-key="day-${esc(row.id)}" data-full="${esc(name)}"><span class="mono">${esc(row.num)}</span><span class="ell">${esc(row.title)}</span></button>
        <div class="rn-lane" role="group" aria-label="${esc(`${name}: ${row.text}`)}">${grid}${parts.map((p, i) => {
          const text = `${p.text} · ${p.began < H0(now) ? 'desde ontem ou antes' : hhmm(p.began)}${p.mark ? '' : ` até ${p.open && p.to >= now ? 'agora' : hhmm(p.to)}`}`;
          return `<button type="button" class="rn-seg k-${p.kind}${p.mark ? ' mark' : ''}" style="left:${at(p.from)};width:${(pos(p.to) - pos(p.from)).toFixed(2)}%" tabindex="${i ? -1 : 0}" data-rn="open" data-id="${esc(row.id)}" data-key="seg-${esc(row.id)}-${i}" data-tip="${esc(text)}" aria-label="${esc(`${row.num}: ${text}`)}"></button>`;
        }).join('')}${note ? `<span class="rn-note-end ${row.bucket === 'idle' || row.bucket === 'done' ? 'fail' : row.tone}" style="left:calc(${at(end)} + 6px)">${esc(note)}</span>` : ''}</div></li>`;
    };
    return `${head}<div class="rn-day-b" style="--rn-name:${name}px"><div class="rn-hours" aria-hidden="true">${d.ticks.map((t, i) => `<span class="num" style="left:${at(t)}${i === d.ticks.length - 1 && pos(t) > 99 ? ';transform:translateX(-100%)' : ''}">${hhmm(t)}</span>`).join('')}</div>
      <ol class="rn-days">${shown.map(bar).join('')}</ol></div>${left > 0 ? `<button type="button" class="fl-link rn-more" data-rn="moreday" data-key="moreday" aria-expanded="${st.moreDay}">${st.moreDay ? `Mostrar só ${DAY_MAX}` : left === 1 ? 'Ver a outra' : `Ver as outras ${left}`}</button>` : ''}`;
  }
  const H0 = now => window.HomeModel.startOfDay(now); // meia-noite de quem olha

  // ------------------------------------------------------------------ lista
  const TONE = { all: 'all', wait: 'wait', run: 'now', idle: 'idle', done: 'done' };
  function filtersHtml() {
    const n = M.count(rowsNow);
    return M.FILTERS.map(([k, label]) => `<button type="button" class="rn-chip" data-rn="filter" data-filter="${k}" data-key="f-${k}" aria-pressed="${st.filter === k}"><i class="${TONE[k]}" aria-hidden="true"></i>${label}<span class="num">${unread() ? '–' : n[k]}</span></button>`).join('')
      + (st.sort ? '<button type="button" class="fl-link" data-rn="unsort" data-key="unsort">Voltar à ordem do começo</button>' : '');
  }
  const link = (act, text) => `<button type="button" class="fl-link" data-rn="${act}" data-key="n-${act}">${text}</button>`;
  // O que muda a leitura da lista: Redmine sem resposta, runs que não atualizaram e os tickets que só contam no Início.
  function notesHtml() {
    const late = window.Home.unchecked(), state = window.Home.status();
    return [state === 'error' && runs.size ? `<p class="rn-note"><span class="err">Não deu para atualizar as runs. A lista é da última leitura.</span>${link('retry', 'Tentar de novo')}</p>` : '',
      late ? `<p class="rn-note"><span class="wait">${esc(late)}</span>${link('retry', 'Tentar de novo')}</p>` : '',
      st.filter === 'wait' && tickets ? `<p class="rn-note"><span>${plural(tickets, 'ticket parou', 'tickets pararam')} antes de ter run e ${tickets === 1 ? 'conta' : 'contam'} só no Início.</span>${link('home', 'Ver no Início')}</p>` : '',
      st.filter === 'hidden' ? `<p class="rn-note"><span>Runs que você tirou da lista neste navegador. Cada uma volta sozinha quando tiver novidade.</span>${link('all', 'Voltar para todas')}</p>` : ''].join('');
  }
  const none = '<span class="rn-none">sem medição</span>';
  function rowHtml(x) {
    const on = picked.has(x.id), stall = x.bucket === 'idle';
    const block = s => { const state = stall && ['now', 'waiting'].includes(s.state) ? 'stall' : x.tone === 'fail' && s.state === 'waiting' ? 'fail' : s.state; return `<i class="${state}" title="${esc(`${s.label}: ${stall && s.state === 'now' ? 'parou aqui' : STATION[s.state]}`)}"></i>`; };
    return `<tr data-id="${esc(x.id)}" class="${on ? 'on' : ''}"><td class="rn-c"><button type="button" class="rn-check" role="checkbox" aria-checked="${on}" data-rn="pick" data-id="${esc(x.id)}" data-key="p-${esc(x.id)}" aria-label="${esc(`Marcar ${x.num} ${x.title}`)}">${on ? CHECK : ''}</button></td>
      <td><button type="button" class="rn-name" data-rn="open" data-id="${esc(x.id)}" data-key="r-${esc(x.id)}" data-full="${esc(`${x.num} ${x.title}`)}"><i class="rn-dot ${x.tone}" aria-hidden="true"></i><span class="mono">${esc(x.num)}</span><span class="ell">${esc(x.title)}</span></button></td>
      <td><span class="rn-stage"><span class="rn-blocks" aria-hidden="true">${x.stations.map(block).join('')}</span><span class="ell ${x.tone}" title="${esc(x.text)}">${esc(x.text)}</span></span></td>
      <td class="num">${x.cost == null ? none : esc(fmtUsd(x.cost))}</td><td class="num">${x.time == null ? none : esc(F.dur(x.time))}</td><td class="num">${x.changed == null ? none : `<time datetime="${new Date(x.changed).toISOString()}" title="${esc(when(x.run.updatedAt))}">${esc(ago(x.run.updatedAt))}</time>`}</td></tr>`;
  }
  function empty(title, text, act, label) { return `<div class="rn-empty"><h3>${title}</h3><p>${text}</p>${act ? `<button type="button" class="fl-btn" data-rn="${act}" data-key="n-${act}">${label}</button>` : ''}</div>`; }
  function listHtml() {
    const state = window.Home.status();
    if (!runs.size) {
      return state === 'loading' ? '<p class="rn-empty" role="status">Carregando as runs…</p>' : state === 'error' ? empty('Não deu para carregar as runs', 'Confira se o servidor do dashboard está rodando.', 'retry', 'Tentar de novo')
        : empty('Nenhuma run ainda', 'Quando o Espectro pegar um ticket, a run aparece aqui sozinha.', 'ticket', 'Começar um ticket');
    }
    const list = inView();
    if (!list.length) {
      if (st.q.trim()) return empty(`Nada bate com “${esc(st.q.trim())}”`, st.filter === 'all' ? 'Tente o número do ticket ou uma palavra do título.' : 'A busca está só neste filtro.', st.filter === 'all' ? 'clear' : 'all', st.filter === 'all' ? 'Limpar a busca' : 'Buscar em todas');
      if (st.filter === 'hidden') return empty('Nenhuma run removida', 'Todas estão na lista.', 'all', 'Ver todas');
      if (st.filter === 'wait') return empty('Nenhuma run espera você', 'Quando uma run parar, um PR abrir ou o QA recusar uma entrega, ela aparece aqui.', 'all', 'Ver todas');
      return empty('Nenhuma run neste filtro', st.filter === 'all' ? 'As runs que existem foram removidas da lista.' : 'As outras continuam na lista.', st.filter === 'all' ? 'hidden' : 'all', st.filter === 'all' ? 'Ver as removidas' : 'Ver todas');
    }
    const n = list.filter(x => picked.has(x.id)).length, every = n === list.length;
    return `<table class="rn-table" aria-label="Runs"><thead><tr><th class="rn-c" scope="col"><button type="button" class="rn-check" role="checkbox" aria-checked="${every ? 'true' : n ? 'mixed' : 'false'}" data-rn="pickall" data-key="pickall" aria-label="Marcar todas desta lista">${every ? CHECK : n ? '–' : ''}</button></th>${COLS.map(([k, l]) =>
      `<th scope="col" class="rn-${k}" aria-sort="${st.sort?.key === k ? (st.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-rn="sort" data-col="${k}" data-key="s-${k}">${l}${st.sort?.key === k ? icon(st.sort.dir > 0 ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6', 12) : ''}</button></th>`).join('')}</tr></thead><tbody>${list.map(rowHtml).join('')}</tbody></table>`;
  }
  // Só aparece depois de marcar. Uma run marcada que saiu do filtro continua marcada, e a barra diz.
  const marked = () => [...picked].filter(id => runs.has(id));
  function actionsHtml() {
    const ids = marked();
    if (!ids.length) return '';
    const seen = new Set(inView().map(x => x.id)), out = ids.filter(id => !seen.has(id)).length, gone = ids.filter(id => isHidden(runs.get(id))), here = ids.filter(id => !gone.includes(id)), filed = archivable();
    const b = (act, text, off = '') => `<button type="button" class="fl-btn" data-rn="${act}" data-key="a-${act}"${off ? ` disabled title="${off}"` : ''}>${text}</button>`;
    return `<b>${plural(ids.length, 'run marcada', 'runs marcadas')}${out ? `, ${out} fora deste filtro` : ''}</b>${b('compare', 'Comparar as duas', ids.length === 2 ? '' : 'Marque exatamente duas runs para comparar')}${here.length ? b('hide', `Remover da lista (${here.length})`) : ''}${gone.length ? b('restore', `Voltar para a lista (${gone.length})`) : ''}${filed.length ? b('archive', `Arquivar (${filed.length})`) : ''}${link('unpick', 'Desmarcar')}
      <span class="fl-dim">Remover só esconde neste navegador. Arquivar move a pasta da run e pede confirmação.</span>`;
  }
  // Já arquivada ou ticket ainda sem pasta de run: não há o que mover.
  const archivable = () => marked().filter(id => !runs.get(id).archived && !runs.get(id).pretask);
  function footHtml() {
    if (!runs.size) return '';
    const list = inView(), sum = list.filter(x => x.cost != null), n = removed().length, total = st.filter === 'hidden' ? n : rowsNow.length;
    return `<span class="num">${list.length} de ${plural(total, 'run', 'runs')}${sum.length ? ` · custo somado ${esc(fmtUsd(sum.reduce((a, x) => a + x.cost, 0)))}${sum.length < list.length ? `, ${list.length - sum.length} sem medição` : ''}` : ''}</span>${n && st.filter !== 'hidden' ? link('hidden', `Ver removidas (${n})`) : ''}`;
  }

  // ------------------------------------------------------------------ pintura
  const PARTS = { live: () => window.Home.ui.live(), off: () => window.Home.ui.off(), day: dayHtml, filters: filtersHtml, actions: actionsHtml, notes: notesHtml, list: listHtml, foot: footHtml };
  const LISTED = ['actions', 'notes', 'list', 'foot']; // o que a busca muda
  function build() {
    node = document.createElement('main');
    node.id = 'runsScreen'; node.className = 'fl rn';
    const { icon: homeIcon } = window.Home.ui;
    node.innerHTML = `<header class="fl-head"><h1 class="fl-title" id="rn-title" tabindex="-1">Runs</h1><span class="hm-live" id="rn-live"></span>
        <span class="fl-actions"><button type="button" class="fl-btn" data-rn="comparar">${icon('M4 4h6v16H4zM14 4h6v16h-6z')}Comparar runs</button><button type="button" class="fl-pbtn" data-rn="ticket">${homeIcon('plus')}Começar um ticket</button></span></header>
      <div class="hm-off" id="rn-off" role="status"></div>
      <section class="rn-day" id="rn-day" aria-labelledby="rn-d-h"></section>
      <section class="rn-list-s" aria-label="Todas as runs"><div class="rn-bar"><div class="rn-chips" id="rn-filters" role="group" aria-label="Filtrar as runs"></div>
        <label class="rn-search">${icon('M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4')}<input id="rn-q" type="search" placeholder="Número, título ou etapa" aria-label="Buscar nas runs" autocomplete="off" spellcheck="false"><kbd>/</kbd></label></div>
        <div class="rn-actions" id="rn-actions" role="region" aria-label="Runs marcadas"></div><div id="rn-notes"></div><div id="rn-list"></div><footer class="rn-foot" id="rn-foot"></footer>
        <div class="rn-archive" id="rn-archive"></div></section>`;
    node.addEventListener('click', onClick);
    node.addEventListener('input', e => { if (e.target.id === 'rn-q') { st.q = e.target.value; prune(); paint(LISTED); } });
    node.addEventListener('mouseover', e => showTip(e.target.closest('[data-tip], [data-full]'), e));
    node.addEventListener('mouseleave', () => showTip(null));
    node.addEventListener('focusin', e => showTip(e.target.closest('[data-tip], [data-full]')));
    node.addEventListener('focusout', () => showTip(null));
    node.addEventListener('scroll', () => showTip(null), { passive: true });
    document.querySelector('.layout').before(node);
    tip = document.createElement('div');
    tip.className = 'rn-tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
    document.body.appendChild(tip);
  }
  // Cada parte se redesenha só quando muda e devolve o foco ao mesmo botão; a rolagem é da tela, que não é refeita.
  function paint(only = Object.keys(PARTS)) {
    for (const part of only) {
      const html = PARTS[part];
      const el = node.querySelector(`#rn-${part}`);
      let next;
      try { next = html(); } catch { next = `<p class="rn-note"><span class="err">Não deu para montar esta parte.</span>${link('retry', 'Tentar de novo')}</p>`; }
      if (st.html.get(part) === next) continue;
      const act = document.activeElement, key = el.contains(act) ? act.dataset?.key : null, y = node.scrollTop;
      st.html.set(part, next);
      el.innerHTML = next;
      if (key) ([...el.querySelectorAll('[data-key]')].find(b => b.dataset.key === key) || node.querySelector('#rn-title')).focus({ preventScroll: true });
      if (node.scrollTop !== y) node.scrollTop = y;
    }
  }
  function changed() { if (!on || !showing()) return; read(); paint(); }

  // Trecho do dia: sempre. Nome de run: só quando não coube.
  function showTip(el, e) {
    const cut = el?.dataset.full && el.querySelector('.ell'), text = el?.dataset.tip || (cut && cut.scrollWidth > cut.clientWidth ? el.dataset.full : '');
    tip.hidden = !text;
    if (!text) return;
    tip.textContent = text;
    const box = el.getBoundingClientRect(), own = tip.getBoundingClientRect(), x = e && !el.dataset.full ? e.clientX : box.left;
    tip.style.left = `${Math.max(8, Math.min(x, innerWidth - own.width - 8))}px`;
    tip.style.top = `${box.bottom + own.height + 6 > innerHeight ? box.top - own.height - 6 : box.bottom + 6}px`;
  }

  // ------------------------------------------------------------------ ações
  function open(id) {
    if (!runs.get(id)) return;
    last = document.activeElement?.dataset?.key || `r-${id}`; top = node.scrollTop;
    showTip(null);
    select(id, { open: true }); openRunDetail();
    $('fl-say')?.focus({ preventScroll: true });
  }
  // Volta da run: mesmo filtro, busca, ordem e rolagem, com o foco na linha de onde saiu.
  function back() {
    if (document.body.dataset.view !== 'runs') return;
    history.replaceState(null, '', '#runs');
    changed();
    node.scrollTop = top;
    ([...node.querySelectorAll('[data-key]')].find(b => b.dataset.key === last) || node.querySelector('#rn-title')).focus({ preventScroll: true });
  }
  // Trocar o filtro ou a busca desmarca o que saiu da vista: a ação não pode pegar run que a pessoa não vê.
  function prune() { const seen = new Set(inView().map(x => x.id)); for (const id of [...picked]) if (!seen.has(id)) picked.delete(id); }
  function pick(id, range) {
    const order = inView().map(x => x.id), a = order.indexOf(st.anchor), b = order.indexOf(id), turnOn = !picked.has(id);
    for (const x of range && a >= 0 && b >= 0 ? order.slice(Math.min(a, b), Math.max(a, b) + 1) : [id]) turnOn ? picked.add(x) : picked.delete(x);
    st.anchor = id;
  }
  function filter(f) { st.filter = f; prune(); }
  const DO = {
    day: () => { prefs.runsDay = dayOpen() ? 'closed' : 'open'; persist(); },
    moreday: () => { st.moreDay = !st.moreDay; }, filter: b => filter(b.dataset.filter), all: () => filter('all'), hidden: () => filter('hidden'),
    clear: () => { st.q = ''; node.querySelector('#rn-q').value = ''; prune(); },
    sort: b => { st.sort = M.nextSort(st.sort, b.dataset.col); }, unsort: () => { st.sort = null; },
    pick: (b, e) => pick(b.dataset.id, e.shiftKey), unpick: () => picked.clear(),
    pickall: () => { const ids = inView().map(x => x.id), every = ids.every(id => picked.has(id)); for (const id of ids) every ? picked.delete(id) : picked.add(id); },
    hide: () => applyHide(), restore: () => applyRestore(),
  };
  const GO = {
    open: b => open(b.dataset.id), compare: () => { const ids = marked(); if (ids.length === 2) { picked.clear(); window.Compare.open(ids); } }, archive: () => window.Archive.archive(archivable()),
    comparar: () => window.Views.setView('comparar'), ticket: () => window.Views.setView('redmine'), home: () => window.Views.setView('inicio'), retry: () => window.Home.retry(),
  };
  function onClick(e) {
    if (e.target.closest('[data-hm="watcher"]')) { e.stopPropagation(); $('sbWatcher')?.click(); return; }
    const b = e.target.closest('[data-rn]'), row = e.target.closest('tr[data-id]');
    const id = row?.dataset.id;
    // Fora do botão, a linha inteira abre a run; com ⌘, Ctrl ou Shift, marca.
    if (id && (!b || b.dataset.rn === 'open') && (e.metaKey || e.ctrlKey || e.shiftKey)) { pick(id, e.shiftKey); paint(); return; }
    if (!b) { if (id && !String(getSelection?.() || '')) open(id); return; }
    const act = b.dataset.rn;
    if (GO[act]) { GO[act](b, e); return; }
    DO[act]?.(b, e);
    read(); paint();
  }

  // As teclas da lista antiga (index.html) agem numa lista que não está na tela: aqui elas param antes.
  function onKey(e) {
    if (!showing() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('.log-drawer.open, .overlay:not([hidden]), .wctl-panel:not([hidden])')) return;
    const q = node.querySelector('#rn-q'), act = document.activeElement, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (act === q) {
      if (e.key === 'Escape') { stop(); if (st.q) { DO.clear(); paint(); } else q.blur(); }
      else if (e.key === 'ArrowDown') { stop(); node.querySelector('.rn-name')?.focus(); }
      return;
    }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(act?.tagName)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, seg = act?.closest?.('.rn-seg');
    if (seg && (k === 'ArrowLeft' || k === 'ArrowRight')) { stop(); const all = [...seg.parentElement.querySelectorAll('.rn-seg')]; all[all.indexOf(seg) + (k === 'ArrowRight' ? 1 : -1)]?.focus(); return; }
    if (k === '/') { stop(); q.focus(); q.select(); }
    else if (['ArrowDown', 'ArrowUp', 'j', 'k'].includes(k)) {
      stop();
      const names = [...node.querySelectorAll('.rn-name')], i = names.indexOf(act?.closest?.('tr')?.querySelector('.rn-name'));
      names[i < 0 ? 0 : Math.max(0, Math.min(names.length - 1, i + (k === 'ArrowDown' || k === 'j' ? 1 : -1)))]?.focus();
    } else if (k === 'x') { stop(); const id = act?.closest?.('tr[data-id]')?.dataset.id; if (id) { pick(id); paint(); } }
    else if (k === 'Escape') { stop(); if (marked().length) { picked.clear(); paint(); } }
    else if (k === 'Delete' || k === 'Backspace') { stop(); if (marked().length) { applyHide(); changed(); } }
    else if (k === 'v') stop();
  }

  // Chamado uma vez, com a flag ligada (flow.js, probe).
  function start() {
    if (on) return;
    on = true;
    build();
    document.body.classList.add('runs-new');
    // A lista antiga guardava a run escolhida sem abrir; aqui isso não existe. Link para uma run continua abrindo.
    if (selected && !runOpen) { selected = null; prefs.selected = null; persist(); }
    else if (!selected && !/^#run\/./.test(location.hash)) { prefs.selected = null; persist(); }
    if (document.body.dataset.view === 'quadro' || document.body.dataset.view === 'tabela' || document.body.dataset.view === 'timeline') window.Views.setView('runs');
    else if (document.body.dataset.view === 'runs' && !runOpen && runs.size) history.replaceState(null, '', '#runs');
    window.Archive?.paint();
    document.addEventListener('keydown', onKey, true);
    // "há 3 min" e a linha do agora andam sem evento nenhum.
    setInterval(() => { if (!document.hidden) changed(); }, 30000);
    window.addEventListener('resize', () => { cancelAnimationFrame(sized); sized = requestAnimationFrame(changed); }); // o texto do dia depende da largura
    for (const [id, what] of [['liveText', { childList: true, characterData: true, subtree: true }], ['sbWatcher', { attributes: true, attributeFilter: ['data-tone'] }]]) if ($(id)) new MutationObserver(changed).observe($(id), what);
    renderDetail();
    changed();
  }
  window.RunsScreen = { start, isOn: () => on, changed, back };
})();
