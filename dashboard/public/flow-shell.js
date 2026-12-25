// flow-shell.js — moldura do app (canvas "Espectro — Redesign": Sidebar e StatusBar), em todas as telas.
// PRISMA_NEW_SHELL=off volta à antiga (flow.js, probe). Reaproveita o menu (views.js), o painel do watcher (watcher.js) e a saúde
// (watcher-health.js): aqui só entram a marca Lente, "Rodando agora" e os resumos do rodapé.
// O desenho fica em screens/flow.css, preso a body.flow-on. Script clássico, antes de flow.js.
(() => {
  'use strict';
  // Marca da moldura antiga; a Lente já vem no index.html.
  const OLD_MARK = '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M14 4 L25 23 H3 Z" stroke-width="1.8" stroke-linejoin="round" style="stroke: var(--text)"/><path d="M14 14 L27 11" stroke-width="1.6" stroke-linecap="round" style="stroke: var(--accent)"/><path d="M14 14 L27 15" stroke-width="1.6" stroke-linecap="round" style="stroke: var(--state-done)"/><path d="M14 14 L27 19" stroke-width="1.6" stroke-linecap="round" style="stroke: var(--state-waiting)"/><path d="M1 16 L14 14" stroke-width="1.6" stroke-linecap="round" style="stroke: var(--muted)"/></svg>';
  const LIVE_MAX = 5;
  let on = false, lens = '';

  const visible = () => [...runs.values()].filter(r => !isHidden(r) && !r.archived);
  // Uma conta só para o menu, o rodapé e o "Decidir" da run. Sem as telas novas, a mesma da lista de runs.
  const isWaiting = r => (window.RunFlow?.isOn() ? window.FlowModel.isWaiting(r) : needsYou(r));
  // Com o Início, a conta é a da fila dele, que também tem PR, recusa do QA e ticket antes da run.
  const waiting = () => (window.Home?.isOn() ? window.Home.count() : visible().filter(isWaiting).length);

  // Runs andando ou paradas esperando a pessoa, a mais recente primeiro. Âmbar = espera você.
  function liveRuns() {
    return visible().filter(r => r.status === 'running' || isWaiting(r))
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
    const now = window.Home?.isOn() ? window.Home.running() : list.filter(r => r.status === 'running').length, wait = waiting();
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
    if (mark && !on) { lens = mark.outerHTML; mark.outerHTML = OLD_MARK; } else if (mark && lens) mark.outerHTML = lens;
    // A saúde do watcher (ciclo atual e último) entra no painel que o rodapé abre.
    if ($('whb')) (on ? $('wctlFacts') : $('wctl'))?.after($('whb'));
    const sb = $('sbWatcher');
    if (on) { sb?.setAttribute('role', 'button'); sb?.setAttribute('tabindex', '0'); sb?.setAttribute('title', 'Abrir o controle do watcher'); sb?.setAttribute('aria-expanded', 'false'); }
    else for (const a of ['role', 'tabindex', 'title', 'aria-expanded']) sb?.removeAttribute(a);
    if (on && !$('flStatus')) {
      $('sbWatcher')?.insertAdjacentHTML('afterend', '<span id="flStatus"></span>');
      setInterval(() => { if (!document.hidden) paintStatus(); }, 5000);
    } else if (!on) $('flStatus')?.remove();
    window.Views?.refresh();
    paintStatus();
  }

  // O cartão do watcher sai do menu: o rodapé abre o mesmo painel (iniciar, parar, log).
  const openWatcher = e => {
    e.stopPropagation(); $('wctlChip')?.click();
    const panel = $('wctlPanel');
    if (panel && !panel.hidden) { panel.tabIndex = -1; panel.focus({ preventScroll: true }); }
  };
  if ($('wctlChip')) new MutationObserver(() => { if (on) $('sbWatcher')?.setAttribute('aria-expanded', $('wctlChip').getAttribute('aria-expanded')); }).observe($('wctlChip'), { attributeFilter: ['aria-expanded'] });
  $('appStatus')?.addEventListener('click', e => { if (on && e.target.closest('#sbWatcher')) openWatcher(e); });
  $('sbWatcher')?.addEventListener('keydown', e => { if (on && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openWatcher(e); } });
  $('tabs')?.addEventListener('click', e => { const b = e.target.closest('[data-fl-run]'); if (b) { window.Views.openRun(b.dataset.flRun); openRunDetail(); } });

  window.FlowShell = { set, navHtml, paintStatus, isOn: () => on, waiting };
  set(true);
})();
