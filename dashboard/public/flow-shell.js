// flow-shell.js — moldura das telas novas (canvas "Espectro — Redesign": Sidebar e StatusBar), só com
// PRISMA_RUN_FLOW=on. Reaproveita o menu (views.js), o painel do watcher (watcher.js) e a saúde
// (watcher-health.js): aqui só entram a marca Lente, "Rodando agora" e os resumos do rodapé.
// O desenho fica em screens/flow.css, preso a body.flow-on. Script clássico, antes de flow.js.
(() => {
  'use strict';
  const LENTE = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path d="M6.1 15 A20 20 0 0 1 41.9 15 Z" fill="var(--fl-lens-1)"/><path d="M4.9 18 H43.1 A20 20 0 0 1 43.1 30 H4.9 A20 20 0 0 1 4.9 18 Z" fill="var(--fl-lens-2)"/><path d="M6.1 33 H41.9 A20 20 0 0 1 6.1 33 Z" fill="var(--fl-lens-3)"/></svg>';
  const LIVE_MAX = 5;
  let on = false, oldMark = '';

  const visible = () => [...runs.values()].filter(r => !isHidden(r) && !r.archived);
  // Uma conta só para o menu, o rodapé e o "Decidir" da run.
  const waiting = () => visible().filter(window.FlowModel.isWaiting).length;

  // Runs andando ou paradas esperando a pessoa, a mais recente primeiro. Âmbar = espera você.
  function liveRuns() {
    return visible().filter(r => r.status === 'running' || window.FlowModel.isWaiting(r))
      .sort((a, b) => (a.status !== 'running') - (b.status !== 'running') || (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  }
  // Entra no menu entre o grupo Trabalho e os outros (renderTabs, views.js). Desligada: vazio.
  function navHtml() {
    if (!on) return '';
    const list = liveRuns(), more = list.length - LIVE_MAX;
    return `${list.length ? `<div class="fl-live-runs" role="group" aria-labelledby="fl-live-h"><p class="fl-nav-h" id="fl-live-h">Rodando ou esperando</p>${list.slice(0, LIVE_MAX).map(r => {
      const t = titleOf(r), waiting = r.status !== 'running';
      return `<button type="button" class="nav-item fl-live-run" data-fl-run="${esc(r.taskId)}" title="${esc(`${t.text}: ${waiting ? 'esperando você' : 'rodando'}`)}"><i class="${waiting ? 'wait' : 'now'}" aria-hidden="true"></i><small class="mono">${esc(t.num || '')}</small><span>${esc(t.text)}</span></button>`;
    }).join('')}${more > 0 ? `<p class="fl-nav-more">mais ${more} na lista</p>` : ''}</div>` : ''}<p class="fl-nav-h">Áreas</p>`;
  }

  function statusHtml() {
    const list = visible();
    const now = list.filter(r => r.status === 'running').length, wait = waiting();
    const cost = RunListModel.kpis(list).cost7, bad = window.WatcherHealth?.problems() || [];
    return `<span>${now} rodando · ${wait} esperando você</span>${bad.length ? `<details class="fl-sb-issue"><summary>${bad.length === 1 ? '1 problema' : `${bad.length} problemas`} no watcher</summary><ul>${bad.map(b => `<li>${esc(b)}</li>`).join('')}</ul></details>` : ''}
      <span class="fl-sb-cost">${cost == null ? 'Custo em 7 dias sem medição' : `Custo em 7 dias ${esc(fmtUsd(cost))}`}</span>`;
  }
  function paintStatus() {
    const el = $('flStatus');
    if (!on || !el) return;
    const html = statusHtml();
    if (el.dataset.html === html) return;
    const old = el.querySelector?.('details'), open = old?.open, focused = !!old?.contains(document.activeElement);
    el.dataset.html = html; el.innerHTML = html;
    const now = el.querySelector?.('details');
    if (now && open) now.open = true;
    if (now && focused) now.querySelector('summary').focus();
  }

  function set(value) {
    if (value === on) return;
    on = value;
    document.body.classList.toggle('flow-on', on);
    const mark = document.querySelector('.app-brand svg');
    if (mark) { if (on) oldMark = mark.outerHTML; mark.outerHTML = on ? LENTE : oldMark; }
    const sb = $('sbWatcher');
    if (on) { sb?.setAttribute('role', 'button'); sb?.setAttribute('tabindex', '0'); sb?.setAttribute('title', 'Abrir o controle do watcher'); }
    else for (const a of ['role', 'tabindex', 'title']) sb?.removeAttribute(a);
    if (on && !$('flStatus')) {
      $('sbWatcher')?.insertAdjacentHTML('afterend', '<span id="flStatus"></span>');
      setInterval(() => { if (!document.hidden) paintStatus(); }, 5000);
    } else if (!on) $('flStatus')?.remove();
    window.Views?.refresh();
    paintStatus();
  }

  // O cartão do watcher sai do menu: o rodapé abre o mesmo painel (iniciar, parar, log).
  const openWatcher = e => { e.stopPropagation(); $('wctlChip')?.click(); };
  $('appStatus')?.addEventListener('click', e => { if (on && e.target.closest('#sbWatcher')) openWatcher(e); });
  $('sbWatcher')?.addEventListener('keydown', e => { if (on && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openWatcher(e); } });
  $('tabs')?.addEventListener('click', e => { const b = e.target.closest('[data-fl-run]'); if (b) { window.Views.openRun(b.dataset.flRun); openRunDetail(); } });

  window.FlowShell = { set, navHtml, paintStatus, isOn: () => on, waiting };
})();
