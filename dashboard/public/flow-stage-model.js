// flow-stage-model.js — contas do modal das etapas (flow-stage.js, PRISMA_RUN_FLOW), sem DOM.
// Junta state.json, transcrição, critérios (/acceptance), plano e versões da spec. O que o Espectro
// não grava volta null e a tela diz isso: nada de zero nem previsão.
// Script clássico (window.FlowStageModel) e módulo CommonJS (flow-stage.test.js).
(root => {
  'use strict';
  const inNode = typeof module !== 'undefined' && module.exports;
  const M = inNode ? require('./flow-model.js') : root.FlowModel, T = inNode ? require('./flow-term.js') : root.FlowTerm;
  const ORDER = M.STATIONS.map(s => s.node), LABEL = Object.fromEntries(M.STATIONS.map(s => [s.node, s.label]));
  const at = v => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const arr = v => (Array.isArray(v) ? v : []);

  // Texto fixo: como cada etapa funciona. exits: [deu certo, voltou ou parou].
  const HOW = {
    fetch_ticket: { does: 'Transforma o ticket numa lista clara do que precisa ser feito e de como saber que ficou pronto.', input: ['ticket', 'O ticket'],
      steps: ['Lê o ticket', 'Escreve a spec com os critérios', 'Confere se a spec está completa'], exits: [['Completa'], ['Incompleta', 'para e pede para você']] },
    plan: { does: 'Decide como fazer: escolhe os arquivos que importam e escreve o passo a passo que a Implementação vai seguir.', input: ['fetch_ticket', 'A spec'],
      steps: ['Escolhe os arquivos que importam', 'Escreve o plano em passos', 'O Espectro dá nota ao plano'], exits: [['Nota boa'], ['Nota baixa', 'refaz o plano ou chama você']] },
    implement: { does: 'Escreve o código seguindo o plano. Se perceber que alguma regra da spec precisaria mudar, para e pergunta a você.', input: ['plan', 'O plano'],
      steps: ['Escreve o código', 'Confere se alguma regra mudou', 'Entrega o código'], exits: [['Pronto'], ['Regra mudou', 'para e pergunta a você']] },
    review: { does: 'Outro agente lê o código e confere se ele faz o que a spec pede, antes dos testes.', input: ['implement', 'O código pronto'],
      steps: ['Confere cada critério da spec', 'Confere 8 pontos técnicos', 'Decide'], exits: [['Aprovado'], ['Reprovado', 'volta para a Implementação com os achados']] },
    test: { does: 'Escreve os testes que faltam e roda todos, para provar que cada critério da spec funciona.', input: ['implement', 'O código aprovado pela Revisão'],
      steps: ['Vê o que precisa ser provado', 'Escreve os testes que faltam', 'Roda todos os testes', 'Liga cada critério à prova'], exits: [['Passou'], ['Falhou', 'volta para a Implementação, com o erro']] },
    verify: { does: 'Um agente que não participou do trabalho confere, do zero, se cada critério da spec está mesmo provado.', input: ['test', 'Os testes passando'],
      steps: ['Confere cada critério contra a prova', 'Roda os testes de novo', 'Avalia o risco'], exits: [['Tudo certo'], ['Falta prova', 'volta para os Testes']] },
    commit: { does: 'Abre o pedido de merge (PR) com o que foi feito e provado, e espera a sua decisão.', input: ['verify', 'Tudo verificado'],
      steps: ['Abre o PR', 'Espera você'], exits: [['Você aprova o merge', 'o código entra'], ['QA recusou', 'você manda corrigir']] },
  };
  // Run Leve: sem Plano nem Revisão, a entrada e a volta mudam.
  const HOW_LIGHT = { implement: { input: ['fetch_ticket', 'A spec'], does: 'Escreve o código a partir da spec. Se perceber que alguma regra precisaria mudar, para e pergunta a você.' }, test: { input: ['implement', 'O código pronto'] } };
  function howOf(node, light) { return { ...HOW[node], ...(light && HOW_LIGHT[node]) }; }

  // ------------------------------------------------------------------ tentativas
  const allTranscripts = s => arr(s.transcripts).filter(t => t && ORDER.includes(t.nodeId) && Number.isInteger(t.attempt))
    .map((t, i) => ({ ...t, i, end: at(t.finishedAt) })).sort((a, b) => (a.end ?? 0) - (b.end ?? 0) || a.i - b.i);

  // Etapa sem sessão própria (a Spec, quando roda junto do Plano): quem a cobriu.
  function coveredBy(s, node) {
    const nodes = s.cost_tracking?.nodes || {};
    const by = ORDER.find(n => n !== node && arr(nodes[n]?.also_covers).includes(node)) || arr(s.agent_log).map(a => arr(a?.nodes)).find(ns => ns.length > 1 && ns.includes(node) && ns.at(-1) !== node)?.at(-1);
    return by && ORDER.includes(by) ? by : null;
  }
  const coversOf = (s, node) => arr(s.cost_tracking?.nodes?.[node]?.also_covers).filter(n => ORDER.includes(n));

  // Tentativas da etapa. outcome: ok | back (voltou) | crash (a sessão caiu) | wait (parou e chamou você) |
  // again (a mesma etapa rodou de novo; o motivo não é gravado) | null (não dá para saber).
  // Parada que é a segunda saída do desenho da etapa, pelo texto que o watcher grava no evento (scripts/lib/node-events.js).
  // `checkpoint` também marca passagem normal na decomposição: só "Pausado para decisão" é parada.
  const STOP_EXIT = { fetch_ticket: /status: spec-invalid\b/, plan: /\bscore\b/, implement: /status: spec-change-pending-approval\b/ };
  function attempts(r, node) {
    const s = r.state || {}, all = allTranscripts(s), mine = all.filter(t => t.nodeId === node), step = T.steps(s, ORDER).find(x => x.node === node);
    const tr = M.trail(r), station = tr.stations[ORDER.indexOf(node)], covers = new Set([node, ...coversOf(s, node)]);
    const opened = node === 'commit' ? M.prHistory(s).filter(p => at(p.openedAt) != null) : [];
    const starts = arr(s.events).filter(e => e?.type === 'node_start' && covers.has(e.node)).map(e => at(e.ts || e.at)).filter(t => t != null).sort((a, b) => a - b);
    return mine.map((t, i) => {
      const prev = mine[i - 1]?.end ?? null, last = i === mine.length - 1, next = all[all.indexOf(t) + 1] || null;
      const start = starts.find(x => (prev == null || x >= prev) && t.end != null && x <= t.end) ?? null;
      // Rodada da Revisão gravada dentro desta tentativa: liga pelo horário, porque as contagens podem não bater.
      const round = node === 'review' ? arr(s.review_results?.history).filter(h => { const x = at(h?.reviewed_at); return x != null && t.end != null && x <= t.end && (prev == null || x > prev); }).at(-1) || null : null;
      // Sessão que abriu PR fez o trabalho, mesmo com a transcrição marcada como falha.
      const prs = opened.filter(p => { const x = at(p.openedAt); return t.end != null && x <= t.end && x > (start ?? prev ?? -Infinity); });
      const crashed = t.status === 'failed' && !prs.length && !(last && !opened.length && (r.nodes?.[node] === 'done' || station.state === 'done'));
      const went = next && (ORDER.indexOf(next.nodeId) < ORDER.indexOf(node) || (node === 'plan' && next.nodeId === 'plan'));
      // Parada gravada nos eventos entre esta sessão e a seguinte: a transcrição sai como falha, mas o agente não caiu.
      const until = next ? starts.find(x => x > t.end) ?? next.end : Infinity;
      const stop = arr(s.events).filter(e => { const x = at(e?.ts || e?.at); return (['escalation', 'plan_escalation'].includes(e?.type) || (e?.type === 'checkpoint' && /^Pausado para decisão/.test(e.detail || ''))) && covers.has(e.node) && x != null && x >= (start ?? prev ?? t.end) && x <= until; }).at(-1) || null;
      const asked = !!stop, ruled = asked && !!STOP_EXIT[node]?.test(stop.detail || '');
      const outcome = round ? (round.verdict === 'FAIL' ? 'back' : 'ok') : prs.length ? 'ok' : asked && !(last && station.state === 'done') ? 'wait' : crashed ? 'crash' : went ? 'back'
        : next?.nodeId === node ? 'again' : !last ? 'ok' : station.state === 'waiting' ? 'wait' : station.state === 'done' ? 'ok' : tr.at < station.index ? 'back' : null;
      return { n: t.attempt, outcome, ruled: ruled && outcome === 'wait', prs, round, empty: !prs.length && !!step?.empty.includes(t.attempt), finishedAt: t.finishedAt || null, startedAt: start == null ? null : new Date(start).toISOString(),
        ms: start == null || t.end == null ? null : t.end - start, messages: num(t.messages), usage: t.tokenUsage || null, usd: num(t.tokenUsage?.cost_usd) };
    });
  }

  // O que o modal mostra de uma etapa. `picked`: tentativa escolhida pela pessoa.
  function view(r, node, picked = null) {
    const s = r.state || {}, tr = M.trail(r), index = ORDER.indexOf(node), station = tr.stations[index], list = attempts(r, node);
    const step = T.steps(s, ORDER).find(x => x.node === node), chosen = list.find(a => a.n === picked) || null;
    const cur = chosen || list.find(a => a.n === step?.last) || null, work = list.filter(a => !a.empty);
    const by = list.length ? null : coveredBy(s, node);
    // Plano abaixo da nota: a trilha o mostra como feito, mas quem parou a run foi ele.
    const lowPlan = node === 'plan' && tr.stopped?.id === 'plan';
    const state = lowPlan ? 'waiting' : station.state, ran = list.length > 0 || ['done', 'waiting', 'now'].includes(state);
    // Tentativa antiga escolhida: o desenho conta o que aconteceu nela, não a situação de agora.
    const past = !!chosen && chosen.n !== list.at(-1)?.n, outcome = past ? chosen.outcome : null, pr = M.prState(r);
    const stoppedHere = state === 'waiting' && !!tr.stopped && ({ fetch_ticket: 'spec', plan: 'plan', implement: 'spec-change' }[node] === tr.stopped?.id);
    const settled = past ? (chosen.ruled ? 'back' : outcome) : state === 'done' ? 'ok' : state === 'waiting' ? (stoppedHere ? 'back' : null) : state === 'next' && cur ? cur.outcome : null;
    let exit = settled === 'ok' ? 0 : settled === 'back' ? 1 : null;
    if (node === 'commit' && exit === 0 && (past ? !(chosen.prs.length && chosen.prs.every(p => p.status === 'MERGED')) : pr !== 'merged')) exit = null;
    const order = tr.stations.filter(x => x.state !== 'skipped'), next = order[order.findIndex(x => x.node === node) + 1] || null;
    return { node, index, label: LABEL[node], state, ran, light: tr.light, attempts: list, work, cur, past, by, exit, settled, next, how: howOf(node, tr.light),
      status: statusOf(r, { node, state, cur, past, work, settled }), covers: coversOf(s, node),
      // Parou por uma regra: o código não foi entregue. Passos só ganham marca com a etapa terminada: o agente não avisa em que passo está.
      steps: node === 'commit' && !past && ['open', 'declined'].includes(pr) ? ['done', pr === 'open' ? 'waiting' : 'plain'] : howOf(node, tr.light).steps.map((_, i, all) => (settled === 'ok' || (settled === 'back' && !(node === 'implement' && i === all.length - 1)) ? 'done' : 'plain')) };
  }
  const ordinal = n => `${n}ª`;
  function statusOf(r, { node, state, cur, past, work, settled }) {
    const place = cur ? work.findIndex(a => a.n === cur.n) + 1 : 0;
    if (past) return cur.empty ? { tone: 'idle', text: 'Parou sem trabalhar' } : cur.outcome === 'back' ? { tone: 'bad', text: `Voltou na ${ordinal(place)} tentativa` } : cur.outcome === 'crash' ? { tone: 'bad', text: `Caiu na ${ordinal(place)} tentativa` } : cur.outcome === 'wait' ? { tone: 'wait', text: `Parou na ${ordinal(place)} tentativa` } : cur.outcome === 'again' ? { tone: 'idle', text: 'Rodou de novo depois' } : { tone: 'done', text: cur.prs.length ? `Abriu o PR na ${ordinal(place)} tentativa` : `Terminou a ${ordinal(place)} tentativa` };
    if (state === 'skipped') return { tone: 'idle', text: 'Fora da Run Leve' };
    if (node === 'commit' && M.prState(r) === 'declined') return { tone: 'bad', text: 'PR recusado' };
    if (state === 'waiting') return { tone: 'wait', text: 'Esperando você' };
    if (state === 'now') { const live = r.state?.status === 'running' ? at(r.state.node_started_at) : null; return { tone: 'now', text: live == null ? 'Começa no próximo ciclo' : `Rodando há ${M.dur(Math.max(0, Date.now() - live))}` }; }
    if (state === 'done') return node === 'commit' && M.prState(r) === 'handed_back' ? { tone: 'done', text: 'Devolvida ao QA, sem PR' } : { tone: 'done', text: work.length > 1 && place ? `Concluída na ${ordinal(work.length)} tentativa` : 'Concluída' };
    if (work.length) return settled === 'back' ? { tone: 'bad', text: 'Voltou: vai rodar de novo' } : { tone: 'idle', text: 'Vai rodar de novo' };
    return { tone: 'idle', text: 'Ainda não começou' };
  }

  // ------------------------------------------------------------------ transcrição
  const relPath = p => { const s = String(p || ''), m = /\/worktrees\/[^/]+\/(.+)$/.exec(s); return m ? m[1] : s.startsWith('/') ? T.shortPath(s) : s; };
  // Ferramentas usadas, na ordem. ok: null sem resultado gravado. O resultado volta na ordem dos pedidos de cada agente.
  function tools(doc) {
    const out = [], pending = new Map();
    for (const m of arr(doc?.conversation)) {
      const text = String(m?.content ?? ''), src = m?.source || 'main';
      const use = m?.role === 'assistant' ? /^\[tool_use ([^\]]+)\] ([\s\S]*)$/.exec(text) : null, result = m?.role === 'tool' ? /^\[tool_result( ERRO)?\] ?/.exec(text) : null;
      if (use) { const { input, whole } = T.inputOf(use[2]), t = { name: use[1], input: input || {}, whole, ok: null, said: '', at: m.timestamp || null }; out.push(t); if (!pending.has(src)) pending.set(src, []); pending.get(src).push(t); } else if (result) { const t = (pending.get(src) || []).shift(); if (t) { t.ok = !result[1]; t.said = text.slice(result[0].length, result[0].length + 200); } }
    }
    return out;
  }
  const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
  function contextOf(doc) {
    const first = arr(doc?.conversation).find(m => m?.role === 'user' && (m.source || 'main') === 'main'), seen = new Set(), files = [];
    for (const t of tools(doc)) if (t.name === 'Read' && t.ok !== false && t.input.file_path) { const p = relPath(t.input.file_path); if (!seen.has(p)) { seen.add(p); files.push(p); } }
    return { model: doc?.metadata?.model || null, prompt: first ? String(first.content || '') : null, files };
  }
  // Última nota deixada por outra etapa antes de esta tentativa começar.
  function previousNote(s, node, before) {
    const limit = at(before), list = arr(s.agent_log).filter(a => a?.note && !arr(a.nodes).includes(node));
    const known = limit == null ? [] : list.filter(a => at(a.at) != null && at(a.at) <= limit);
    const a = known.sort((x, y) => at(x.at) - at(y.at)).at(-1);
    return a ? { note: String(a.note), at: a.at, from: arr(a.nodes).filter(n => LABEL[n]).map(n => LABEL[n]).join(' e ') || null } : null;
  }

  // Diferença de linhas entre dois trechos. Trecho muito grande: tudo que saiu e depois tudo que entrou.
  function diffLines(a, b) {
    const x = a === '' ? [] : a.replace(/\n$/, '').split('\n'), y = b === '' ? [] : b.replace(/\n$/, '').split('\n');
    if (x.length * y.length > 250000) return [...x.map(t => ({ k: '-', t })), ...y.map(t => ({ k: '+', t }))];
    const w = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) w[i][j] = x[i] === y[j] ? w[i + 1][j + 1] + 1 : Math.max(w[i + 1][j], w[i][j + 1]);
    const out = [];
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out.push({ k: ' ', t: x[i] }); i++; j++; } else if (i < x.length && (j === y.length || w[i + 1][j] >= w[i][j + 1])) out.push({ k: '-', t: x[i++] }); else out.push({ k: '+', t: y[j++] });
    }
    return out;
  }
  // Arquivos mexidos pela ferramenta de edição. exact false: a gravação cortou o trecho ou a troca valeu para várias ocorrências.
  function changes(doc) {
    const by = new Map();
    let own = 0;
    for (const t of tools(doc)) {
      if (!EDITS.has(t.name) || t.ok !== true) continue;
      const file = relPath(t.input.file_path || t.input.notebook_path);
      // Nota, plano e spec da própria run não são código.
      if (/(?:^|\/)memory\/(?:runs|spec)\//.test(file)) { own++; continue; }
      if (!by.has(file)) by.set(file, { file, add: 0, del: 0, exact: true, wrote: false, over: false, hunks: [] });
      const f = by.get(file);
      if (!t.whole || t.name === 'NotebookEdit') { f.exact = false; continue; }
      const parts = t.name === 'Write' ? [{ old_string: '', new_string: t.input.content }] : t.name === 'MultiEdit' ? arr(t.input.edits) : [t.input];
      if (t.name === 'Write') f.wrote = true;
      // Escrito por cima: o que havia antes não fica na transcrição.
      if (t.name === 'Write' && !/\bfile created\b/i.test(t.said)) { f.exact = false; f.over = true; }
      for (const p of parts) {
        const lines = diffLines(String(p?.old_string ?? ''), String(p?.new_string ?? ''));
        f.add += lines.filter(l => l.k === '+').length; f.del += lines.filter(l => l.k === '-').length;
        if (p?.replace_all) f.exact = false;
        f.hunks.push(lines);
      }
    }
    const files = [...by.values()];
    return { files, own, add: files.reduce((a, f) => a + f.add, 0), del: files.reduce((a, f) => a + f.del, 0), exact: files.every(f => f.exact) };
  }

  // ------------------------------------------------------------------ testes e provas
  const LEVELS = ['e2e', 'integration', 'unit'], LEVEL_NAME = { e2e: 'Ponta a ponta', integration: 'Integração', unit: 'Unitários', none: 'Sem marca' };
  const WORST = ['FAIL', 'BLOCKED', 'PASS'];
  const levelOf = e => (LEVELS.includes(e.level) ? e.level : /^integration[-_]test$/.test(e.type || '') ? 'integration' : null);
  const isTest = e => /test$/.test(String(e?.type || ''));
  // Cada teste uma vez, mesmo provando dois critérios. Marca gravada (level) vale sobre o tipo; entre duas, a mais alta.
  function tests(data) {
    const by = new Map();
    for (const ac of arr(data?.acs)) for (const e of arr(ac.evidence).filter(isTest)) {
      const key = String(e.test || e.description || '').trim();
      if (!by.has(key)) by.set(key, { name: key || 'teste sem nome', acs: [], marks: [], types: new Set(), results: new Set(), artifacts: new Set() });
      const t = by.get(key);
      if (!t.acs.includes(ac.id)) t.acs.push(ac.id);
      t.marks.push({ level: levelOf(e), own: LEVELS.includes(e.level) }); t.types.add(e.type); t.results.add(e.result);
      if (e.artifact) t.artifacts.add(e.artifact);
    }
    const best = marks => LEVELS.find(l => marks.some(m => m.level === l)) || null;
    return [...by.values()].map(t => ({ name: t.name, acs: t.acs, types: [...t.types], artifacts: [...t.artifacts], result: WORST.find(w => t.results.has(w)) || [...t.results][0] || null,
      level: best(t.marks.filter(m => m.own)) || best(t.marks) }));
  }
  const tally = list => ({ total: list.length, pass: list.filter(t => t.result === 'PASS').length, fail: list.filter(t => t.result === 'FAIL').length });
  function pyramid(list) {
    const none = tally(list.filter(t => !t.level));
    return { ...tally(list), none, levels: LEVELS.map(id => { const c = tally(list.filter(t => t.level === id)); return { id, name: LEVEL_NAME[id], ...c, unknown: !c.total && none.total > 0 }; }) };
  }

  // ------------------------------------------------------------------ revisão e decisões
  // "Título - Dado x Quando y Então z" vira título e passos. Sem esse formato, o texto longo vira o começo dele.
  function criterion(text) {
    const full = String(text || '').replace(/\s+/g, ' ').trim(), given = /(?:^|\s[-–—]\s*|[.:;]\s+)(?=(?:Dad[oa]s?|Given)\s)/i.exec(full);
    const title = given ? full.slice(0, given.index).replace(/[\s:;–—-]+$/, '') : '';
    const steps = given ? full.slice(given.index + given[0].length).split(/[\s,;]+(?=(?:Quando|Então|When|Then)\s)/).map(x => { const m = /^(\S+)\s+(.*)$/.exec(x); return m ? [m[1], m[2].replace(/[\s,;–—-]+$/, '')] : ['', x]; }) : [];
    if (title) return { title, steps, rest: '' };
    return full.length > 160 ? { title: `${full.slice(0, 140).replace(/\s+\S*$/, '')}…`, steps, rest: steps.length ? '' : full } : { title: full, steps: [], rest: '' };
  }
  const POINTS = ['Nenhum segredo no código', 'Nada fora do escopo', 'Lint passa', 'Testes relacionados passam', 'Entrada validada', 'Log sem dado sensível', 'Dá para desfazer a mudança', 'Bate com o contrato da API'];
  const CHECKS = { restricoes: 'Restrições respeitadas', escopo: 'Só o que a spec pede', decisoes: 'Decisões de acordo com a spec', comportamento_nao_especificado: 'Nenhum comportamento novo por conta própria' };
  const CATEGORY = { IMPLEMENTATION_BUG: 'O código não faz o que a spec pede', SPEC_CHANGE_REQUIRED: 'Precisaria mudar a spec', SPEC_CHANGE: 'Precisaria mudar a spec', UNREGISTERED_TECHNICAL_DECISION: 'Decisão técnica sem registro' };
  // detail: só a última rodada tem os achados; das outras ficam o resultado e a origem.
  function review(s, attempt) {
    const rr = s.review_results;
    if (!rr) return null;
    const history = arr(rr.history), lastAt = history.at(-1)?.reviewed_at || rr.reviewed_at, round = attempt?.round || null;
    const isLast = !attempt || (round ? round.reviewed_at === lastAt : !history.length && at(rr.reviewed_at) != null && at(attempt.finishedAt) >= at(rr.reviewed_at));
    if (!isLast) return { detail: false, verdict: round?.verdict || null, origin: round?.failure_origin || null, at: round?.reviewed_at || null };
    const items = rr.engineering?.items || {}, acs = rr.spec_compliance?.acs || {}, checks = rr.spec_compliance?.checks || {};
    return { detail: true, verdict: rr.verdict || null, origin: rr.failure_origin || null, at: rr.reviewed_at || null,
      findings: arr(rr.findings).filter(f => f && typeof f === 'object').map(f => ({ kind: f.category === 'ENGINEERING' ? `Ponto técnico${POINTS[f.item - 1] ? `: ${POINTS[f.item - 1]}` : ''}` : CATEGORY[f.category] || String(f.category || 'Achado'), ac: f.ac || null, where: f.file ? `${f.file}${f.line ? `, linha ${f.line}` : ''}` : null, expected: f.expected || null, found: f.found || null, action: f.action || null })),
      acs: Object.entries(acs).map(([id, a]) => ({ id, result: a?.result || null, note: a?.evidence || a?.reason || '' })),
      points: !Object.keys(items).length ? [] : POINTS.map((label, i) => ({ label, result: items[i + 1]?.result || null, note: items[i + 1]?.note || '' })),
      checks: Object.entries(checks).map(([k, c]) => ({ label: CHECKS[k] || k, result: c?.result || null, note: c?.note || '' })) };
  }
  const ORIGIN = { spec_compliance: 'critérios da spec', engineering: 'pontos técnicos', both: 'critérios da spec e pontos técnicos' };
  const KIND = { TECHNICAL_DECISION: ['done', 'Decisão técnica: segue'], SPEC_CLARIFICATION: ['wait', 'Esclarecimento da spec: segue, e a Revisão confere'], SPEC_CHANGE: ['bad', 'Mudança de regra: para e pergunta a você'] };
  function decisions(s) {
    const checked = arr(s.review_results?.decision_reviews);
    const out = arr(s.technical_decisions).map((d, index) => {
      const c = checked.find(x => Number(x?.index) === index && (!x.description || x.description === String(d?.description || '')));
      return { type: d?.type in KIND ? d.type : 'TECHNICAL_DECISION', text: d?.description || d?.rationale || 'Decisão sem descrição', why: d?.description ? d?.rationale || null : null, at: d?.timestamp || d?.approved_at || null, ac: d?.ac || arr(d?.ac_affected).join(', ') || null,
        review: !c ? null : c.verdict === 'CONFIRMED' ? `A Revisão confirmou${c.note ? `: ${c.note}` : '.'}` : `A Revisão disse que isso muda a spec${c.note ? `: ${c.note}` : '.'}`, bad: !!c && c.verdict !== 'CONFIRMED' };
    });
    const change = (p, answer, bad) => out.push({ type: 'SPEC_CHANGE', text: p.proposed_behavior || p.id || 'Mudança de regra', why: p.rationale || null, at: p.timestamp || p.at || p.rejected_at || null, ac: arr(p.ac_affected).join(', ') || null, review: answer, bad });
    if (s.spec_change_pending) change(s.spec_change_pending, 'Esperando a sua resposta.', false);
    if (s.spec_change_rejected) change(s.spec_change_rejected, 'Você manteve a regra como estava.', false);
    const last = s.spec?.last_change;
    if (last?.spec_change_id) change({ proposed_behavior: `${last.spec_change_id}: a spec mudou da v${last.from_version} para a v${s.spec.version}`, at: last.at }, 'Aprovada. O que mudou está na aba Versões da Spec.', false);
    return out.sort((a, b) => (at(a.at) ?? 0) - (at(b.at) ?? 0));
  }

  // Eventos da etapa, e os gerais que caíram no meio dela não entram: sem etapa gravada, não dá para afirmar.
  const eventsOf = (s, node) => arr(s.events).filter(e => e && e.node === node).map((e, i) => ({ e, i, t: at(e.ts || e.at) ?? 0 })).sort((a, b) => a.t - b.t || a.i - b.i).map(x => x.e);

  const api = { ORDER, LABEL, HOW, POINTS, ORIGIN, KIND, LEVEL_NAME, view, attempts, coveredBy, tools, contextOf, previousNote, diffLines, changes, tests, pyramid, tally, review, decisions, eventsOf, pullRequests: M.pullRequests, prHistory: M.prHistory, criterion, ordinal, isTest };
  if (inNode) module.exports = api; else root.FlowStageModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
