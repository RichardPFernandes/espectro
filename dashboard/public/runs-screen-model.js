// runs-screen-model.js — contas da tela Runs (runs-screen.js, PRISMA_RUN_FLOW), sem DOM: em que filtro cada run
// entra, a linha dela na lista e as barras de "O dia em runs". Quem espera a pessoa sai de HomeModel.queue, a mesma
// fila do Início. O que o Espectro não grava volta null, e a tela escreve "sem medição".
// Script clássico (window.RunsScreenModel) e módulo CommonJS (runs-screen-model.test.js).
(root => {
  'use strict';
  const isModule = typeof module !== 'undefined' && module.exports;
  const F = isModule ? require('./flow-model.js') : root.FlowModel;
  const H = isModule ? require('./home-model.js') : root.HomeModel;
  const L = isModule ? require('./run-list-model.js') : root.RunListModel;
  const S = isModule ? require('./flow-stage-model.js') : root.FlowStageModel;
  const HOUR = 3600000;

  const ms = iso => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };
  const stateOf = r => r?.state || {};
  const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
  const LABEL = Object.fromEntries(F.STATIONS.map(s => [s.node, s.label]));
  const norm = v => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // ------------------------------------------------------------------ filtro e linha
  const FILTERS = [['all', 'Todas'], ['wait', 'Esperando você'], ['run', 'Rodando'], ['idle', 'Paradas ou não começadas'], ['done', 'Concluídas']];
  const ASKS = { decision: 'esperando você', failure: 'falhou', qa: 'Recusa do QA', declined: 'PR recusado', pr: 'PR para mesclar' };

  // Situação de uma run: { bucket, text, tone }. `ctx`: o que groups() já contou para a lista toda.
  function situation(r, ctx) {
    const item = ctx.waiting.get(r.taskId), i = F.currentIndex(r), stage = F.STATIONS[i], extra = Number(stateOf(r).retries?.[stage.node]) || 0;
    const at = `${stage.label}${extra ? `, ${extra + 1}ª tentativa` : ''}`;
    if (item) return { bucket: 'wait', tone: item.kind === 'failure' ? 'fail' : 'wait', text: ['decision', 'failure'].includes(item.kind) ? `${at}, ${ASKS[item.kind]}` : ASKS[item.kind] };
    if (ctx.broken.has(r.taskId)) return { bucket: 'idle', tone: 'fail', text: 'O arquivo da run não pôde ser lido' };
    const live = ctx.live.get(r.taskId);
    if (live) return { bucket: 'run', tone: 'now', text: live.elapsed == null ? live.stage : at };
    const gone = r.archived ? ', arquivada' : '';
    if (F.isDone(r)) return { bucket: 'done', tone: 'done', text: `${{ merged: 'PR mesclado', handed_back: 'Devolvida ao QA' }[F.prState(r)] || (r.qaRetryPending ? 'Correção do QA pedida' : 'Concluída')}${gone}` };
    if (ctx.stalled.has(r.taskId)) return { bucket: 'idle', tone: 'idle', text: `${at}, parou no meio` };
    if (F.isWaiting(r)) return { bucket: 'idle', tone: 'idle', text: `${at}, ${ctx.answered(r) ? 'resposta enviada' : 'parada'}${gone}` };
    const began = list(stateOf(r).events).length || (stateOf(r).history || []).length || list(stateOf(r).agent_log).length;
    return { bucket: 'idle', tone: 'idle', text: began ? `${at}, parada${gone}` : 'Ainda não começou' };
  }

  // Custo e duração da run inteira, os mesmos da tela Run. O acumulador nasce em zero: zero sem etapa medida não é medição.
  function costOf(r) {
    const usd = L.totalsOf(r).usd;
    return usd === 0 && !L.attempts(r).some(a => a.usd != null) ? null : usd;
  }
  // { rows, tickets }: uma linha por run e quantos tickets da fila não têm run nenhuma (só contam no Início).
  function rows(runs, queue, { now = Date.now(), answered = () => false, titleOf }) {
    const { list: live, stalled } = H.running(runs, now);
    const ctx = { waiting: new Map(queue.items.filter(x => x.run).map(x => [x.run.taskId, x])), broken: new Set(queue.broken), answered,
      live: new Map(live.map(x => [x.run.taskId, x])), stalled: new Set(stalled.map(r => r.taskId)) };
    return { tickets: queue.items.filter(x => !x.run).length, rows: runs.map(r => {
      const s = situation(r, ctx), t = titleOf(r), item = ctx.waiting.get(r.taskId) || null;
      return { run: r, id: r.taskId, num: t.num || '', title: t.text || r.taskId, ...s, item, stations: F.trail(r).stations, at: F.currentIndex(r),
        cost: costOf(r), time: F.timeSplit(r, now)?.total ?? null, changed: ms(r.updatedAt), hay: norm(`${t.num} ${t.text} ${r.taskId} ${LABEL[r.node] || ''} ${s.text}`) };
    }) };
  }
  const count = all => Object.fromEntries(FILTERS.map(([k]) => [k, k === 'all' ? all.length : all.filter(x => x.bucket === k).length]));

  const TURN = { wait: 0, run: 1, idle: 2, done: 2 };
  const recent = (a, b) => (b.changed ?? 0) - (a.changed ?? 0) || a.id.localeCompare(b.id);
  // Começo da lista: esperando você (há mais tempo primeiro, como no Início), rodando e depois as mais recentes.
  function byTurn(a, b) {
    if (TURN[a.bucket] !== TURN[b.bucket]) return TURN[a.bucket] - TURN[b.bucket];
    return (a.bucket === 'wait' ? (a.item.since ?? Infinity) - (b.item.since ?? Infinity) || 0 : 0) || recent(a, b);
  }
  const KEYS = { run: x => Number(x.num.replace(/\D/g, '')) || null, stage: x => x.at, cost: x => x.cost, time: x => x.time, changed: x => x.changed };
  const FIRST = { run: -1, stage: 1, cost: -1, time: -1, changed: -1 };
  // sort: null (a ordem do começo) ou { key, dir }. Sem medição vai para o fim nas duas ordens.
  function view(all, { filter = 'all', q = '', sort = null } = {}) {
    const words = norm(q).split(/\s+/).filter(Boolean), key = sort && KEYS[sort.key];
    return all.filter(x => (filter === 'all' || x.bucket === filter) && words.every(w => x.hay.includes(w))).sort(!key ? byTurn : (a, b) => {
      const x = key(a), y = key(b);
      return x == null || y == null ? (x == null) - (y == null) || recent(a, b) : (x - y) * sort.dir || recent(a, b);
    });
  }
  const nextSort = (sort, key) => ({ key, dir: sort?.key === key ? -sort.dir : FIRST[key] });

  // ------------------------------------------------------------------ o dia
  // Onde dois trechos se cruzam vale o de cima: hora gravada vence espera, e espera vence divisão estimada.
  const RANK = { run: 5, fail: 4, work: 3, wait: 2, gap: 1, rough: 0 };

  // Trechos crus da run: { kind, from, to, text }. rough = o fim está no registro do agente, o começo não.
  function pieces(r, item, live, now) {
    const s = stateOf(r), out = [], add = (kind, from, to, text, more) => { if (from != null && to != null && to >= from) out.push({ kind, from, to, text, ...more }); };
    const events = list(s.events).map(e => ({ e, t: ms(e.ts || e.at) })).filter(x => x.t != null).sort((a, b) => a.t - b.t);
    for (const { node, label } of F.STATIONS) for (const a of S.attempts(r, node)) {
      const failed = a.outcome === 'crash' || a.outcome === 'back', end = ms(a.finishedAt), text = `${label}${a.n > 1 ? `, ${a.n}ª tentativa` : ''}${failed ? ', não passou' : ''}`;
      if (a.startedAt) add(failed ? 'fail' : 'work', ms(a.startedAt), end, text);
      else if (failed) add('fail', end, end, `${text}, começo não gravado`);
    }
    // Etapa sem transcrição: do começo ao fim gravados nos eventos.
    const covered = (from, to) => out.some(p => p.kind !== 'gap' && p.from < to && p.to > from);
    events.forEach(({ e, t }, i) => {
      if (e.type !== 'node_start' || !LABEL[e.node]) return;
      const end = events.slice(i + 1).find(x => x.e.node === e.node && ['node_end', 'node_error', 'node_start'].includes(x.e.type));
      if (!end || end.e.type === 'node_start' || covered(t, end.t)) return;
      const failed = end.e.type === 'node_error';
      add(failed ? 'fail' : 'work', t, end.t, `${LABEL[e.node]}${failed ? ', não passou' : ''}`);
    });
    // Run antiga, só com o registro do agente: várias etapas do mesmo registro ficam num trecho só, sem divisão.
    const groups = new Map();
    for (const g of L.segments(r, now).segs) {
      const key = `${g.note}|${Math.round((g.to - g.from) / 1000)}`, last = [...groups.values()].at(-1);
      if (last && last.key === key && Math.abs(last.to - g.from) < 1000) { last.to = g.to; last.nodes.push(g.node); } else groups.set(groups.size, { key, from: g.from, to: g.to, nodes: [g.node] });
    }
    for (const g of groups.values()) if (!covered(g.from, g.to)) add('rough', g.from, g.to, `${[...new Set(g.nodes)].map(n => LABEL[n]).join(' e ')}, começo não gravado`);
    const clock = live?.elapsed != null ? now - live.elapsed : null, name = LABEL[r.node] || 'Etapa';
    if (clock != null) add('run', clock, now, name, { open: true });
    else if (s.status === 'running' && !live && ms(s.node_started_at) != null) add('gap', ms(s.node_started_at), now, `${name}, sem fim gravado`, { open: true });
    for (const w of F.waits(r, now)) {
      const why = F.gateById(w.gate)?.name, text = `Esperando você${why ? `: ${why}` : ''}`;
      if (!w.unknownEnd) add('wait', w.from, w.to ?? now, text, { open: w.to == null });
      else if (w.from != null) add('gap', w.from, Math.min(...out.map(p => p.from).filter(t => t > w.from), F.isDone(r) ? Math.max(w.from, ms(r.updatedAt) ?? w.from) : now), 'Parada, fim da espera não gravado');
    }
    // PR, recusa do QA e etapa que falhou não são portão do Espectro: a espera começa na hora da fila.
    if (item && !out.some(p => p.kind === 'wait' && p.open)) add('wait', item.since, now, `Esperando você${ASKS[item.kind] === 'esperando você' ? '' : `: ${ASKS[item.kind]}`}`, { open: true });
    // Etapa que começou e não tem fim gravado: cinza até o próximo fato conhecido, ou até a última gravação da run.
    const opened = F.prHistory(s).map(p => ms(p.openedAt)), saved = ms(r.updatedAt) ?? now;
    events.forEach(({ e, t }, i) => {
      if (e.type !== 'node_start' || !LABEL[e.node] || out.some(p => p.from <= t && p.to > t)) return;
      if (events.slice(i + 1).find(x => x.e.node === e.node && ['node_end', 'node_error', 'node_start'].includes(x.e.type))?.e.type.match(/end|error/)) return;
      const facts = [...out.flatMap(p => [p.from, p.to]), ...events.filter(x => LABEL[x.e.node]).map(x => x.t), ...(e.node === 'commit' ? opened : [])].filter(x => x > t);
      add('gap', t, Math.min(now, ...facts, Math.max(t, saved)), `${LABEL[e.node]}, sem fim gravado`);
    });
    return out;
  }
  // Junta os trechos sem sobrepor. Tentativa sem começo fica como marca no fim dela.
  function flatten(all) {
    const marks = all.filter(p => p.from === p.to), spans = all.filter(p => p.to > p.from), cuts = [...new Set(spans.flatMap(p => [p.from, p.to]))].sort((a, b) => a - b), out = [];
    cuts.slice(0, -1).forEach((from, i) => {
      const top = spans.filter(p => p.from <= from && p.to >= cuts[i + 1]).sort((a, b) => RANK[b.kind] - RANK[a.kind])[0], last = out.at(-1);
      if (!top) return;
      if (last?.src === top && last.to === from) last.to = cuts[i + 1]; else out.push({ ...top, src: top, from, to: cuts[i + 1] });
    });
    return [...out, ...marks.map(m => ({ ...m, mark: true }))].sort((a, b) => a.from - b.from || a.to - b.to);
  }
  const floorHour = t => { const d = new Date(t); d.setMinutes(0, 0, 0); return d.getTime(); };
  function ticksOf(from, to) {
    const hours = Math.ceil((to - from) / HOUR), step = [1, 2, 3, 4, 6].find(n => hours / n <= 8) || 6, ticks = [];
    for (let t = from; t <= to; t += step * HOUR) ticks.push(t);
    return ticks;
  }
  // Em janela estreita, a escala cresce até sobrar a fração `share` da barra depois do agora, para o texto caber.
  function withRoom(d, now, share) {
    const to = Math.max(d.to, now + ((now - d.from) * share) / (1 - share));
    return { ...d, to, ticks: ticksOf(d.from, to) };
  }
  // { rows: [{ row, parts }], from, to, ticks } com as runs que andaram desde a meia-noite, ou rows vazio.
  // Só esperar não é andar: a parada de ontem entra quando algo mudou hoje.
  function day(all, now = Date.now()) {
    const midnight = H.startOfDay(now), live = new Map(H.running(all.map(x => x.run), now).list.map(x => [x.run.taskId, x])), out = [];
    for (const row of all) {
      if (row.changed == null || row.changed < midnight) continue;
      const raw = pieces(row.run, row.item, live.get(row.id), now).filter(p => p.to >= midnight && p.from <= now);
      if (!raw.some(p => p.from >= midnight || !['wait', 'gap'].includes(p.kind) || (p.kind === 'wait' && !p.open))) continue;
      out.push({ row, parts: flatten(raw.map(p => ({ ...p, began: p.from, from: Math.max(p.from, midnight), to: Math.min(p.to, now) }))) });
    }
    if (!out.length) return { rows: [], from: midnight, to: now, ticks: [] };
    // A espera que vem de ontem não estica a escala: ela começa onde houve trabalho.
    const starts = out.flatMap(d => d.parts.filter(p => p.began >= midnight || !['wait', 'gap'].includes(p.kind)).map(p => p.from));
    const from = Math.max(midnight, floorHour(Math.min(now, ...starts))), to = Math.max(floorHour(now) + HOUR, now + (now - from) * 0.2); // sobra lugar para o texto depois do agora
    const last = d => Math.max(...d.parts.map(p => p.to));
    return { from, to, ticks: ticksOf(from, to), rows: out.map(d => ({ ...d, parts: d.parts.filter(p => p.to > from || (p.mark && p.to >= from)).map(p => ({ ...p, from: Math.max(p.from, from) })) }))
      .sort((a, b) => TURN[a.row.bucket] - TURN[b.row.bucket] || (a.row.bucket === 'wait' ? byTurn(a.row, b.row) : last(b) - last(a) || recent(a.row, b.row))) };
  }

  const api = { FILTERS, rows, count, view, nextSort, day, withRoom, norm };
  if (isModule) module.exports = api;
  else root.RunsScreenModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
