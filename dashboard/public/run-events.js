// run-events.js — ordem e categoria dos eventos de state.json, usadas pela Timeline do detalhe
// (index.html) e pelo Log da run (flow.js). Script clássico: as duas funções ficam em window.
(() => {
  function evCategory(type) {
    const t = String(type || '');
    if (t === 'node_start' || t === 'node_end') return t;
    if (/escalat/.test(t)) return 'escalation';
    if (/retry|replan|replay/.test(t)) return 'retry';
    if (/error|fail|corrupt|interrupt/.test(t)) return 'error';
    return 'other';
  }
  function sortedEvents(s) {
    const list = Array.isArray(s?.events) ? s.events.filter(e => e && typeof e === 'object') : [];
    return list.map((e, i) => ({ e, i, t: Date.parse(e.ts || e.at) || 0 }))
      .sort((a, b) => a.t - b.t || a.i - b.i).map(x => x.e);
  }
  Object.assign(window, { evCategory, sortedEvents });
})();
