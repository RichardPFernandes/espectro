// busca.js — Busca (canvas "Espectro — Redesign", CommandPalette): ⌘K, Ctrl K ou o campo do menu acham run, entrega,
// decisão, tela e ação. Só entra com PRISMA_RUN_FLOW=on: flow.js chama start(); desligada, vale a paleta de ux.js.
// Contas em busca-model.js; aqui só HTML e eventos. Só leva ao destino: quem muda algo é a tela de lá.
// Script clássico, antes de flow.js; usa os globais do script principal.
(() => {
  'use strict';
  const B = window.BuscaModel;
  const GRAPH_MS = 60000; // tickets do grafo lidos há menos que isto não são lidos de novo
  const ICONS = { run: 'M3 12h4l3-8 4 16 3-8h4', decision: 'M12 3l8 4v6c0 4-3.5 7-8 8-4.5-1-8-4-8-8V7z', screen: 'M3 5h18v14H3zM3 9h18', action: 'M13 2L4 14h7l-1 8 9-12h-7z', find: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4' };
  const icon = d => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[d]}"/></svg>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const ABOUT = {
    inicio: 'O que espera você, o que está rodando e o custo de hoje', runs: 'O dia em barras e todas as runs', comparar: 'Duas runs lado a lado', redmine: 'Seus tickets e como começar um',
    prs: 'Os PRs das runs e a situação de cada um', metricas: 'Custo, tempo e entregas da semana', padroes: 'Erros que se repetem entre as runs', grafo: 'Tickets, arquivos e PRs ligados entre si',
    roteamento: 'Qual modelo roda cada etapa', versao: 'Versão e saúde do Espectro', computador: 'A configuração deste computador', gates: 'Onde as runs podem parar', 'verificacoes-ui': 'As telas conferidas pelo Espectro',
  };

  let on = false, layer = null, from = null;
  const st = { text: '', filter: 'all', sel: null, open: new Set(), items: [], found: null, html: {} };
  const graph = { tickets: [], state: 'idle', at: 0 };
  const isOpen = () => !!layer && !layer.hidden;
  const el = id => layer.querySelector(`#bs-${id}`);

  // ------------------------------------------------------------------ itens
  const screens = () => window.Views.screens().map(s => B.item({ key: `screen:${s.key}`, kind: 'screen', title: s.label, sub: ABOUT[s.key] || s.group, state: 'Tela', facts: [['Para que serve', ABOUT[s.key]]], long: ['Para que serve'], go: { to: 'screen', view: s.key }, button: 'Abrir a tela' }));
  const action = (key, title, sub, what, button) => B.item({ key: `action:${key}`, kind: 'action', title, sub, state: 'Ação', facts: [['O que acontece', what]], long: ['O que acontece'], go: { to: 'action', name: key }, button });
  function actions() {
    const dark = document.documentElement.dataset.theme !== 'light', open = window.RunFlow.current();
    return [
      action('ticket', 'Começar um ticket', 'abre Tickets', 'Abre a tela Tickets. Nada começa sem você escolher o ticket lá.', 'Abrir Tickets'),
      action('compare', 'Comparar runs', 'duas runs lado a lado', 'Abre a comparação para você escolher as duas runs.', 'Abrir a comparação'),
      action('watcher', 'Abrir o controle do watcher', 'ligar, desligar e ver o que ele faz', 'Abre o painel do rodapé. Ligar e desligar é lá.', 'Abrir o controle'),
      action('gates', 'Ver gates', 'onde as runs podem parar', open ? 'Abre Gates com a run que está aberta.' : 'Abre Gates com a run mais recente.', 'Abrir Gates'),
      action('notify', prefs.notify ? 'Desligar avisos' : 'Ligar avisos', 'quando uma run parar esperando você', prefs.notify ? 'O navegador para de avisar.' : 'O navegador pode pedir a sua permissão.', prefs.notify ? 'Desligar' : 'Ligar'),
      action('theme', dark ? 'Usar tema claro' : 'Usar tema escuro', 'trocar tema claro e escuro', 'Troca as cores agora, só neste navegador.', 'Trocar o tema'),
      action('help', 'Ver atalhos do teclado', 'tecla ?', 'Mostra a lista de atalhos.', 'Ver atalhos'),
    ];
  }
  function collect() {
    const all = [...runs.values()], answered = r => !!window.RunFlow.isAnswered(r), queue = window.Home.queue(), hidden = r => isHidden(r);
    st.items = [
      ...B.runItems(window.RunsScreenModel.rows(all, queue, { answered, titleOf }).rows, { usd: fmtUsd, hidden }), ...B.deliveredItems(graph.tickets, all),
      ...B.decisionItems(queue, { titleOf }), ...screens(), ...actions(),
    ];
  }
  // Os tickets que saíram da lista vêm do grafo, que demora mais: entram quando a leitura terminar.
  async function loadGraph() {
    if (graph.state === 'loading' || (graph.state === 'ready' && Date.now() - graph.at < GRAPH_MS)) return;
    const first = graph.state !== 'ready';
    graph.state = first ? 'loading' : 'ready'; graph.at = Date.now();
    try { graph.tickets = (await api('/api/graph')).tickets || []; graph.state = 'ready'; } catch { graph.state = 'error'; }
    changed();
  }

  // ------------------------------------------------------------------ HTML
  const flat = () => st.found.groups.flatMap(g => [...g.items, ...(g.left ? [{ key: `more:${g.key}`, more: g }] : [])]);
  let at = new Map(); // posição de cada item na lista, refeita a cada desenho
  const idOf = key => `bs-o-${at.get(key)}`;
  const dot = x => (x.tone ? `<i class="${x.tone}" aria-hidden="true"></i>` : '');
  function optionHtml(x) {
    const own = `role="option" id="${idOf(x.key)}" data-key="${esc(x.key)}" aria-selected="false"`; // mark() acende o escolhido
    if (x.more) return `<div class="bs-more" ${own}>Ver mais ${x.more.left} em ${esc(x.more.title)}</div>`;
    return `<div class="bs-item" ${own}>${icon(x.kind)}<span class="bs-main"><span class="bs-name">${x.num ? `<span class="mono">${esc(x.num)}</span>` : ''}${esc(x.title)}</span><span class="bs-sub">${esc(x.sub)}</span></span><span class="bs-state">${dot(x)}${esc(x.state)}</span></div>`;
  }
  function listHtml() {
    const f = st.found;
    if (f.groups.length) return f.groups.map(g => `<div role="group" aria-label="${esc(g.title)}"><div class="bs-group" aria-hidden="true">${esc(g.title)}</div>${g.items.map(optionHtml).join('')}${g.left ? optionHtml({ key: `more:${g.key}`, more: g }) : ''}</div>`).join('');
    const typed = B.withoutPrefix(st.text).trim(), kind = B.KINDS.find(([k]) => k === f.filter)?.[1];
    if (!f.words.length) return `<div class="bs-none"><h3>${f.filter === 'decision' ? 'Nada espera você agora' : `Nada em ${esc(kind)}`}</h3></div>`;
    return `<div class="bs-none"><h3>Nada encontrado para “${esc(typed)}”${kind ? ` em ${esc(kind)}` : ''}</h3><p>${graph.state === 'loading' ? 'Ainda procurando nos tickets que saíram da lista.' : 'Tente o número do ticket.'}</p>${kind ? '<button type="button" class="fl-btn" data-filter="all">Procurar em tudo</button>' : ''}</div>`;
  }
  function previewHtml() {
    const x = flat().find(i => i.key === st.sel);
    if (!x) return '';
    if (x.more) return `<span class="bs-dim">${esc(x.more.title)}</span><p>Mais ${x.more.left} além ${x.more.items.length === 1 ? 'do que aparece' : `dos ${x.more.items.length} que aparecem`}.</p><button type="button" class="fl-pbtn" data-bs="go">Ver todos<kbd>↵</kbd></button>`;
    const inner = `${esc(x.button)}${x.out ? ' <span aria-hidden="true">↗</span><span class="bs-sr"> em outra aba</span>' : ''}<kbd>↵</kbd>`;
    return `<span class="bs-dim">${esc(x.type)}</span><div class="bs-who">${x.num ? `<span class="mono">${esc(x.num)}</span>` : ''}<b>${esc(x.title)}</b></div>
      ${x.facts.length ? `<dl>${x.facts.slice(0, 4).map(([k, v]) => `<div class="${x.long?.includes(k) ? 'long' : ''}"><dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      <button type="button" class="fl-pbtn" data-bs="go">${inner}</button>`;
  }
  function noteHtml() {
    const state = window.Home.status();
    return [state === 'error' ? (runs.size ? 'As runs são da última leitura: não deu para atualizar.' : 'As runs não puderam ser lidas.') : state === 'loading' && !runs.size ? 'As runs ainda estão carregando.' : '',
      graph.state === 'error' ? 'Os tickets que já saíram da lista não puderam ser lidos.' : ''].filter(Boolean).map(t => `<p>${t}</p>`).join('');
  }
  const filtersHtml = () => [['all', 'Tudo'], ...B.KINDS].map(([k, label]) => `<button type="button" data-filter="${k}" aria-pressed="${st.found.filter === k}">${label}</button>`).join('');
  const PARTS = { filters: filtersHtml, list: listHtml, preview: previewHtml, notes: noteHtml, count: () => plural(st.found.total, 'resultado', 'resultados') };

  // `keep`: a lista mudou sozinha; o item escolhido e a rolagem ficam. Sem ele, a escolha volta ao primeiro.
  function paint(keep) {
    const before = keep && st.found ? flat().findIndex(x => x.key === st.sel) : -1;
    st.found = B.search(st.items, { text: st.text, filter: st.filter, recent: prefs.recent, open: st.open, keep: keep ? st.sel : null });
    const now = flat();
    at = new Map(now.map((x, i) => [x.key, i]));
    if (!keep || !now.some(x => x.key === st.sel)) st.sel = now[Math.max(0, Math.min(before, now.length - 1))]?.key ?? null;
    draw();
    if (!keep) el('list').scrollTop = 0;
  }
  function draw() {
    for (const [part, html] of Object.entries(PARTS)) {
      const next = html(), box = el(part), act = document.activeElement, had = box.contains(act) ? { filter: act.dataset.filter, bs: act.dataset.bs } : null;
      if (st.html[part] === next) continue;
      const top = box.scrollTop;
      st.html[part] = next; box.innerHTML = next; box.scrollTop = top;
      if (had) ([...box.querySelectorAll('button')].find(b => b.dataset.filter === had.filter && b.dataset.bs === had.bs) || el('q')).focus({ preventScroll: true });
    }
    mark();
  }
  // Só o escolhido muda de aparência: a lista não é refeita a cada seta.
  function mark() {
    const q = el('q'), id = st.sel ? idOf(st.sel) : null;
    if (st.lit && st.lit !== id) el(st.lit.slice(3))?.setAttribute('aria-selected', 'false');
    if (id) el(id.slice(3)).setAttribute('aria-selected', 'true');
    st.lit = id;
    if (st.sel) q.setAttribute('aria-activedescendant', idOf(st.sel)); else q.removeAttribute('aria-activedescendant');
  }
  function choose(key, scroll) {
    st.sel = key; draw();
    if (!scroll) return;
    const row = el(idOf(key).slice(3));
    // No primeiro item, o título do grupo também aparece.
    if (flat()[0]?.key === key) el('list').scrollTop = 0; else row?.scrollIntoView({ block: 'nearest' });
  }
  // Entre apertar e soltar o mouse a lista não muda, para o clique não se perder.
  let held = false, late = false;
  function changed() { if (!isOpen()) return; if (held) { late = true; return; } collect(); paint(true); }
  function release() { held = false; if (late) { late = false; setTimeout(changed); } }

  // ------------------------------------------------------------------ abrir e fechar
  function build() {
    layer = document.createElement('div');
    layer.className = 'overlay bs-layer'; layer.hidden = true;
    layer.innerHTML = `<div class="bs-back" data-bs="close"></div><section class="fl bs" role="dialog" aria-modal="true" aria-label="Buscar ou executar">
      <label class="bs-field">${icon('find')}<input id="bs-q" type="text" placeholder="Buscar runs, decisões, telas e ações" aria-label="Buscar runs, decisões, telas e ações" autocomplete="off" autocapitalize="off" spellcheck="false" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="bs-list"><kbd>Esc</kbd></label>
      <div class="bs-filters" id="bs-filters" role="group" aria-label="Filtrar por tipo"></div>
      <div class="bs-body"><div class="bs-list" id="bs-list" role="listbox" aria-label="Resultados"></div><aside class="bs-preview" id="bs-preview" aria-label="Prévia"></aside></div>
      <div class="bs-notes" id="bs-notes" role="status"></div>
      <footer class="bs-foot"><span><kbd>↑↓</kbd> navegar</span><span><kbd>↵</kbd> abrir</span><span><kbd>&gt;</kbd> só ações</span><span><kbd>#</kbd> só runs</span><span class="num bs-count" id="bs-count" role="status"></span></footer></section>`;
    document.body.appendChild(layer);
    el('q').addEventListener('input', e => { st.text = e.target.value; st.open.clear(); paint(); });
    layer.addEventListener('click', onClick);
    // O foco fica no campo: clicar em texto ou em título de grupo não desliga o teclado.
    layer.addEventListener('mousedown', e => { held = true; if (e.target !== el('q')) e.preventDefault(); });
    for (const t of ['mouseup', 'blur']) window.addEventListener(t, release);
    layer.addEventListener('mousemove', e => { const o = e.target.closest('[role="option"]'); if (o && o.dataset.key !== st.sel) choose(o.dataset.key); });
  }
  // Janela por cima da tela: a busca não abre atrás dela.
  const covered = () => [...document.querySelectorAll('.overlay, dialog[open], .log-drawer.open, [aria-modal="true"]:not(.bs)')].some(x => x.checkVisibility());
  // O mesmo botão depois de a tela se redesenhar: mesma tag, mesmos `data-*` (a dica muda com o tempo e não conta).
  const marks = x => JSON.stringify(Object.entries(x.dataset || {}).filter(([k]) => k !== 'tip'));
  const twins = (tag, own) => [...document.querySelectorAll(tag)].filter(x => marks(x) === own);
  function open() {
    if (isOpen() || covered()) return;
    const act = document.activeElement;
    const own = act ? marks(act) : '[]';
    from = { el: act, id: act?.id, tag: own === '[]' ? null : act.tagName, own, nth: own === '[]' ? 0 : twins(act.tagName, own).indexOf(act) };
    Object.assign(st, { text: '', filter: 'all', sel: null, html: {}, found: null, lit: null }); st.open.clear();
    layer.hidden = false; el('q').value = '';
    collect(); paint(); el('q').focus();
    loadGraph();
  }
  // Sem `leave`, o foco volta para onde estava, mesmo que a tela tenha se redesenhado enquanto isso.
  function close(leave) {
    if (!isOpen()) return;
    layer.hidden = true; held = late = false;
    const f = from; from = null;
    if (leave) return;
    const back = f?.el?.isConnected && f.el !== document.body ? f.el : (f?.id && $(f.id)) || (f?.tag && (twins(f.tag, f.own)[f.nth] || twins(f.tag, f.own)[0]));
    if (back) back.focus({ preventScroll: true }); else document.activeElement?.blur?.();
  }

  // ------------------------------------------------------------------ ir ao destino
  function saw(ref) { prefs.recent = B.remember(prefs.recent, ref); persist(); }
  const DO = {
    ticket: () => screen('redmine'), compare: () => screen('comparar'), gates: () => { window.RunFlow.gates(); if (document.activeElement === document.body) screenTab('gates')?.focus({ preventScroll: true }); },
    watcher: () => { if ($('wctlPanel')?.hidden !== false) $('sbWatcher')?.click(); else $('wctlPanel').focus(); },
    notify: () => $('bell').click(), theme: () => $('theme').click(), help: () => window.UX.openHelp(),
  };
  const STAY = ['notify', 'theme', 'help']; // não trocam de tela: o foco volta
  const screenTab = view => document.querySelector(`#tabs [data-view="${CSS.escape(view)}"]`);
  function screen(view) {
    if (view === 'runs' && runOpen) backToList(); else window.Views.setView(view);
    screenTab(view)?.focus({ preventScroll: true });
  }
  function run(id) { window.Views.openRun(id); openRunDetail(); $('fl-say')?.focus({ preventScroll: true }); }
  function go(x) {
    if (!x) return;
    if (x.more) { st.open.add(x.more.key); const next = x.more.items.length; paint(true); choose(st.found.groups.find(g => g.key === x.more.key).items[next].key, true); el('q').focus(); return; }
    const { to } = x.go, ref = B.refOf(x);
    if (ref) saw(ref);
    if (x.out && to === 'url') { close(); window.open(x.go.url, '_blank', 'noopener,noreferrer'); return; }
    if (to === 'decision') { const stays = x.out; close(!stays); if (x.number) saw({ t: 'run', n: x.number }); window.Home.answer(x.go.key); return; }
    close(!(to === 'action' && STAY.includes(x.go.name)));
    if (to === 'run') run(x.go.id); else if (to === 'screen') screen(x.go.view); else DO[x.go.name]?.();
  }
  const chosen = () => flat().find(x => x.key === st.sel);

  function onClick(e) {
    // O clique que abre o painel do watcher não pode chegar ao documento, que o fecharia.
    e.stopPropagation();
    const act = e.target.closest('[data-bs]')?.dataset.bs, f = e.target.closest('[data-filter]')?.dataset.filter, o = e.target.closest('[role="option"]');
    if (act === 'close') close();
    else if (act === 'go') go(chosen());
    else if (f) { st.filter = f; if (B.parse(st.text).prefixed) { st.text = B.withoutPrefix(st.text); el('q').value = st.text; } st.open.clear(); paint(); el('q').focus(); }
    else if (o) { choose(o.dataset.key); go(chosen()); }
  }
  // Antes de todos os atalhos das telas: com a busca aberta, nenhuma tecla age atrás dela.
  function onKey(e) {
    if (!on) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); if (isOpen()) close(); else open(); return; }
    if (!isOpen() || e.isComposing) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Escape') { stop(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); const all = flat(), i = all.findIndex(x => x.key === st.sel) + (e.key === 'ArrowDown' ? 1 : -1); if (all[i]) choose(all[i].key, true); }
    else if (e.key === 'Enter' && document.activeElement === el('q')) { stop(); go(chosen()); }
    else if (e.key === 'Tab') {
      const stops = [el('q'), ...layer.querySelectorAll('button')].filter(b => b.checkVisibility?.() ?? true), i = stops.indexOf(document.activeElement), to = i + (e.shiftKey ? -1 : 1);
      stop(); stops[(to + stops.length) % stops.length].focus();
    } else if (document.activeElement !== el('q')) e.stopImmediatePropagation();
  }

  // Chamado uma vez, com a flag ligada (flow.js, probe).
  function start() {
    if (on) return;
    on = true;
    build();
    $('cmdk')?.setAttribute('aria-haspopup', 'dialog');
  }
  window.addEventListener('keydown', onKey, true);
  window.Busca = { start, isOn: () => on, isOpen, open, changed, sawRun: r => { if (on) saw({ t: 'run', n: B.numberOf(r) ?? r.taskId }); } };
})();
