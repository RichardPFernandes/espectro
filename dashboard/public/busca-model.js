// busca-model.js — contas da Busca (busca.js, PRISMA_RUN_FLOW), sem DOM: itens de cada tipo, o que bate com o
// texto, os grupos na ordem da tela e os recentes. Quem espera a pessoa vem da fila do Início (HomeModel.queue)
// e a situação de cada run, da tela Runs (RunsScreenModel). Dado que falta não entra na prévia.
// Script clássico (window.BuscaModel) e módulo CommonJS (busca-model.test.js).
(root => {
  'use strict';
  const isModule = typeof module !== 'undefined' && module.exports;
  const F = isModule ? require('./flow-model.js') : root.FlowModel;
  const H = isModule ? require('./home-model.js') : root.HomeModel;
  const R = isModule ? require('./runs-screen-model.js') : root.RunsScreenModel;
  const { norm } = R;
  const list = v => (Array.isArray(v) ? v : []);

  const KINDS = [['run', 'Runs'], ['decision', 'Decisões'], ['screen', 'Telas'], ['action', 'Ações']];
  const TYPE = { run: 'Run', decision: 'Decisão', screen: 'Tela', action: 'Ação' };
  const PREFIX = { '>': 'action', '#': 'run' };
  const GROUP_MAX = 6, NEED_MAX = 5, RECENT_MAX = 5, ACTIONS_FIRST = 3;

  // Item: { key, kind, num, title, sub, state, tone, facts: [[rótulo, valor]], go, button, out, number }.
  // `words`: o que também se busca, além de número, título e tipo (a etapa; nas telas e ações, a descrição). Tempo e
  // avisos ficam de fora: "12" não pode achar "há 12 min".
  // `go` diz o destino para busca.js; `out`: abre em outra aba; `number`: o ticket, para achar o número exato.
  const item = x => ({ num: '', sub: '', state: '', tone: '', number: null, out: false, ...x, type: TYPE[x.kind],
    facts: (x.facts || []).filter(([, v]) => v != null && v !== ''), hay: norm([x.num, x.title, x.words ?? (['screen', 'action'].includes(x.kind) ? x.sub : ''), TYPE[x.kind]].join(' ')) });
  const numberOf = r => { const id = r.ticketId ?? r.state?.redmine_ticket?.id; return id == null ? null : String(id); };
  const since = (t, now) => (t == null ? null : `há ${F.dur(now - t)}`);

  // ------------------------------------------------------------------ runs da lista
  const STATE = { wait: 'Esperando você', run: 'Rodando', idle: 'Parada', done: 'Concluída' };
  const PR = { open: 'aberto', merged: 'mesclado', declined: 'recusado', handed_back: 'devolvido ao QA' };
  function prText(r) {
    const prs = H.prsOf(r), said = PR[F.prState(r)];
    if (!prs.length) return null;
    const name = prs.length > 1 ? `${prs.length} PRs` : prs[0].id ? `nº ${prs[0].id}` : '';
    return [name, said && prs.length > 1 ? `${said}s` : said].filter(Boolean).join(', ') || null;
  }
  // `rows`: linhas da tela Runs. A etapa vai sem o estado, que já aparece à direita.
  function runItems(rows, { now = Date.now(), usd = String, hidden = () => false } = {}) {
    return R.view(rows).map(x => {
      const asks = ['decision', 'failure'].includes(x.item?.kind), gone = hidden(x.run), fresh = x.text === 'Ainda não começou';
      const stage = asks ? x.text.replace(/, [^,]+$/, '') : x.text;
      return item({ key: `run:${x.id}`, kind: 'run', id: x.id, num: x.num, number: numberOf(x.run), title: x.title,
        sub: [fresh ? '' : stage, since(x.changed, now)].filter(Boolean).join(' · '),
        state: gone ? 'Removida da lista' : fresh ? 'Não começou' : x.tone === 'fail' ? 'Com falha' : STATE[x.bucket], tone: gone ? 'idle' : x.tone,
        words: `${F.STATIONS[x.at]?.label || ''} ${stage.replace(/,.*$/, '')}`, facts: [['Etapa', stage], ['Mudou', since(x.changed, now)], ['Custo', x.cost == null ? null : usd(x.cost)], ['PR', prText(x.run)]],
        go: { to: 'run', id: x.id }, button: 'Abrir a run' });
    });
  }

  // ------------------------------------------------------------------ tickets que já saíram da lista
  const web = u => (/^https?:\/\//i.test(u || '') ? u : null);
  const DONE = { merged: 'mesclado', open: 'aberto na última leitura', draft: 'em rascunho na última leitura', declined: 'recusado', superseded: 'substituído' };
  // `tickets` de /api/graph. O que ainda tem run na lista aparece só como run. O grafo não guarda a situação do ticket no
  // Redmine: "Entregue" só com PR mesclado e nenhum outro à espera. O resto está só "Fora da lista".
  function deliveredItems(tickets, runs) {
    const listed = new Set(runs.map(numberOf).filter(Boolean));
    return list(tickets).filter(t => t?.ticket_id != null && !listed.has(String(t.ticket_id))).map(t => {
      const prs = list(t.prs), best = prs.find(p => p.status === 'merged' && web(p.url)) || prs.find(p => web(p.url)), pr = best || prs[0];
      const done = prs.some(p => p.status === 'merged') && !prs.some(p => ['open', 'draft'].includes(p.status));
      const url = web(best?.url) || web(t.redmine_url), said = pr && DONE[pr.status];
      return item({ key: `ticket:${t.ticket_id}`, kind: 'run', num: `#${t.ticket_id}`, number: String(t.ticket_id), words: done ? 'entregue' : '', title: t.title || 'Ticket sem título gravado',
        sub: [pr ? `PR ${said || 'sem situação gravada'}` : 'Sem PR gravado', url ? 'abre em outra aba' : ''].filter(Boolean).join(' · '),
        state: done ? 'Entregue' : 'Fora da lista', tone: done ? 'done' : 'idle',
        facts: [['PR', pr ? [pr.number ? `nº ${pr.number}` : '', pr.repo].filter(Boolean).join(' · ') : null], ['Situação do PR', said], ['Outros PRs', prs.length > 1 ? prs.length - 1 : null]],
        out: !!url, go: url ? { to: 'url', url } : { to: 'screen', view: 'grafo' }, button: best ? 'Abrir o PR' : url ? 'Abrir no Redmine' : 'Ver no Knowledge Graph' });
    });
  }

  // ------------------------------------------------------------------ o que espera a pessoa
  function decisionItems(queue, { now = Date.now(), titleOf } = {}) {
    return queue.items.map(x => {
      const t = x.run ? titleOf(x.run) : { num: `#${x.pending.ticketId}`, text: x.pending.subject || '' }, k = H.KINDS[x.kind], out = ['pr', 'declined'].includes(x.kind) && !!x.url;
      return item({ key: `decision:${x.key}`, kind: 'decision', num: t.num || '', number: x.run ? numberOf(x.run) : String(x.pending.ticketId), title: t.text || x.run?.taskId || 'Ticket sem título gravado',
        sub: [k.label, since(x.since, now), out ? 'abre em outra aba' : ''].filter(Boolean).join(' · '), state: 'Esperando você', tone: ['failure', 'qa', 'declined'].includes(x.kind) ? 'fail' : 'wait',
        words: `${k.label} ${x.run ? F.STATIONS[F.currentIndex(x.run)]?.label || '' : ''}`,
        facts: [['Pergunta', x.question], ['Esperando', since(x.since, now)], ['Motivo', x.reason]], long: ['Pergunta', 'Motivo'],
        out, go: { to: 'decision', key: x.key }, button: ['pr', 'declined'].includes(x.kind) && !x.url ? 'Ver a run' : k.button });
    });
  }

  // ------------------------------------------------------------------ texto, filtro e grupos
  // ">" no começo mostra só ações e "#" só runs: o sinal vale mais que o filtro aceso.
  function parse(text, filter = 'all') {
    const raw = String(text || '').trimStart(), by = PREFIX[raw[0]];
    return { filter: by || filter, words: norm(by ? raw.slice(1) : raw).split(/\s+/).map(w => w.replace(/^#/, '')).filter(Boolean), prefixed: !!by };
  }
  // Trocar de filtro mantém o texto; só o sinal que forçava outro filtro sai.
  const withoutPrefix = text => String(text || '').replace(/^\s*[>#]\s*/, '');

  // `keep`: o item escolhido continua visível, mesmo que uma atualização o empurre para depois do corte.
  const cut = (all, max, keep) => [...all.slice(0, max), ...all.slice(max).filter(x => x.key === keep)];
  function limit(key, title, all, open, keep) {
    const shown = open.has(key) ? all : cut(all, GROUP_MAX, keep);
    return { key, title, items: shown, left: all.length - shown.length, total: all.length };
  }
  // { groups: [{ key, title, items, left, total }], total }. `open`: grupos com "ver todos" pedido.
  function search(all, { text = '', filter = 'all', recent = [], open = new Set(), keep = null } = {}) {
    const p = parse(text, filter), of = k => all.filter(x => x.kind === k);
    let groups;
    if (!p.words.length && p.filter === 'all') {
      const need = cut(of('decision'), NEED_MAX, keep), seen = new Set(need.map(x => x.key));
      const asked = x => x.number != null && x.key !== keep && need.some(n => n.number === x.number); // já está logo acima
      const last = recent.map(r => find(all, r)).filter(x => x && !asked(x) && !seen.has(x.key) && seen.add(x.key)).slice(0, RECENT_MAX);
      groups = [['need', 'Precisa de você', need], ['recent', 'Recentes', last], ['action', 'Ações', of('action').slice(0, ACTIONS_FIRST)]].map(([key, title, items]) => ({ key, title, items, left: 0, total: items.length }));
    } else {
      const exact = x => x.number != null && p.words.includes(x.number);
      groups = KINDS.filter(([k]) => p.filter === 'all' || p.filter === k).map(([k, title]) => {
        const hits = of(k).filter(x => p.words.every(w => x.hay.includes(w)));
        return { ...limit(k, title, [...hits.filter(exact), ...hits.filter(x => !exact(x))], open, keep), exact: hits.some(exact) };
      }).sort((a, b) => b.exact - a.exact);
    }
    groups = groups.filter(g => g.items.length);
    return { ...p, groups, total: groups.reduce((n, g) => n + g.total, 0) };
  }

  // ------------------------------------------------------------------ recentes: só o tipo e o número (ou a tela)
  const refOf = x => (x.kind === 'run' ? { t: 'run', n: x.number ?? x.id } : x.kind === 'screen' ? { t: 'screen', n: x.key.slice('screen:'.length) } : null);
  const find = (all, ref) => all.find(x => { const r = refOf(x); return r && r.t === ref?.t && r.n === ref.n; }) || null;
  const remember = (recent, ref) => (ref?.n == null ? list(recent) : [ref, ...list(recent).filter(r => r?.t !== ref.t || r.n !== ref.n)].slice(0, RECENT_MAX));

  const api = { KINDS, item, numberOf, runItems, deliveredItems, decisionItems, parse, withoutPrefix, search, refOf, remember };
  if (isModule) module.exports = api;
  else root.BuscaModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
