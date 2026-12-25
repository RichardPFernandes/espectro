// flow-stage.js — modal que abre ao clicar numa etapa da trilha (canvas "Espectro — Redesign",
// aprovado em 24/12/2026). Só com PRISMA_RUN_FLOW=on, chamado por flow.js. Contas e textos fixos em
// flow-stage-model.js; aqui só HTML, eventos e leitura da API: nenhuma escrita.
// Cada parte só é reescrita quando o HTML dela muda, para a atualização da run não tirar foco nem rolagem.
// Script clássico, antes de flow.js; usa os globais do script principal.
(() => {
  'use strict';
  const M = window.FlowModel, S = window.FlowStageModel, T = window.FlowTerm;
  const ICONS = { ticket: 'M4 6h16v4a2 2 0 000 4v4H4v-4a2 2 0 000-4zM13 6v12', fetch_ticket: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4', plan: 'M4 6h16M4 12h10M4 18h13', implement: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
    review: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z', test: 'M9 3h6M10 3v6L4 20h16L14 9V3', verify: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4', commit: 'M6 8v8M6 8a2 2 0 100-4 2 2 0 000 4zM6 20a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM18 9c0 5-12 3-12 7',
    check: 'M5 12l5 5 9-11', back: 'M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3', x: 'M6 6l12 12M18 6L6 18', pause: 'M8 5v14M16 5v14', arrow: 'M5 12h14M13 6l6 6-6 6', prev: 'M15 6l-6 6 6 6', next: 'M9 6l6 6-6 6', lines: 'M4 6h16M4 10h16M4 14h10M4 18h7', talk: 'M4 5h16v11H9l-5 4z',
    pyramid: 'M12 3L2.5 20h19zM7.3 11.5h9.4M4.8 16h14.4', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', file: 'M14 3H6v18h12V7zM14 3v4h4', folder: 'M3 6h6l2 2h10v11H3z', star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2 6.4 20.3l1.2-6.3L3 9.6l6.3-.8z', clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', fork: 'M6 4v16M6 12h8M14 8l4 4-4 4' };
  const icon = (d, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[d]}"/></svg>`;
  const WHEN_DONE = 'Aparece quando a etapa terminar.';
  const ui = { taskId: null, node: null, from: null, tab: 'visao', picks: {}, docs: new Map(), data: new Map(), outs: new Map(), more: new Set(), html: {}, hooks: {} };
  let dialog = null, pressed = null;

  const run = () => runs.get(ui.taskId);
  const n1 = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
  const usd = v => (v == null ? null : fmtUsd(v));
  const hhmm = iso => { const t = Date.parse(iso); return t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; };
  // Run de mais de um dia: a hora sozinha pareceria voltar no tempo.
  const daysOf = s => new Set([...(s.events || []).map(e => e?.ts || e?.at), ...(s.transcripts || []).map(t => t?.finishedAt)].map(x => Date.parse(x)).filter(Boolean).map(t => new Date(t).toDateString())).size > 1;
  const clock = iso => (ui.days && Date.parse(iso) ? `${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hhmm(iso)}` : hhmm(iso));
  const at = iso => (hhmm(iso) ? `${ui.days ? 'em' : 'às'} ${clock(iso)}` : '');
  const days = () => (ui.days ? ' days' : '');
  const md = text => esc(text).replace(/`([^`]+)`/g, '<code class="mono">$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Com segundos abaixo de um minuto: a tela de trás arredonda, aqui a etapa curta importa.
  const dur = ms => (ms == null ? null : ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : M.dur(ms));
  const path = tail => `/api/runs/${encodeURIComponent(ui.taskId)}/${tail}`;

  // ------------------------------------------------------------------ dados
  // Uma leitura por chave. Erro fica guardado até "Tentar de novo"; dado antigo fica na tela enquanto o novo chega.
  function load(store, key, version, url, map = x => x) {
    const had = store.get(key);
    if (had && (had.loading || had.version === version)) return had;
    const entry = { ...(had || {}), loading: true, version };
    store.set(key, entry);
    api(url).then(x => { entry.data = map(x); entry.error = null; }).catch(e => { entry.error = e.message || 'sem resposta'; }).then(() => { entry.loading = false; paint(); });
    return entry;
  }
  function docOf(v) {
    if (!v.cur) return null;
    const key = `${ui.taskId}|${v.node}-${v.cur.n}`;
    if (!ui.docs.has(key) && ui.docs.size > 7) ui.docs.delete(ui.docs.keys().next().value);
    return load(ui.docs, key, v.cur.finishedAt || '', path(`transcript/${encodeURIComponent(`${v.node}-${v.cur.n}`)}`), doc => ({ meta: doc?.metadata || {}, messages: (doc?.conversation || []).length, lines: T.fromTranscript(doc), context: S.contextOf(doc), changes: S.changes(doc), tools: S.tools(doc) }));
  }
  const planOf = r => load(ui.data, `${ui.taskId}|plan`, r.updatedAt, path('plan'));
  const versionsOf = r => load(ui.data, `${ui.taskId}|versions`, r.updatedAt, path('spec-versions'));
  const acsOf = () => ui.hooks.acs?.(ui.taskId) || { loading: true };
  function retry(what) {
    if (what === 'acs') ui.hooks.reloadAcs?.(ui.taskId);
    else for (const store of [ui.docs, ui.data]) for (const [k, e] of store) if (e.error) store.delete(k);
    paint();
  }

  // ------------------------------------------------------------------ peças
  const chip = (tone, text) => `<span class="sm-chip ${tone}"><i aria-hidden="true"></i>${text}</span>`;
  // Critério inteiro atrás de um botão: o título diz o que é, os passos ficam para quem quer conferir.
  function acHtml(a, where) {
    const c = S.criterion(a.text), id = `${ui.node}|ac-${where}|${a.id}`, open = ui.more.has(id);
    if (!c.steps.length && !c.rest) return `<b>${esc(c.title)}</b>`;
    return `<b>${esc(c.title)}</b><button type="button" class="sm-ac-more" data-sm="more" data-id="${esc(id)}" aria-expanded="${open}">${open ? 'Recolher' : 'Ver o critério inteiro'}</button>${open ? (c.steps.length ? `<dl class="sm-gwt">${c.steps.map(([k, t]) => `<dt>${esc(k)}</dt><dd>${esc(t)}</dd>`).join('')}</dl>` : `<p>${esc(c.rest)}</p>`) : ''}`;
  }
  const acTitle = text => esc(S.criterion(text).title);
  const ac = id => `<span class="sm-ac mono">${esc(id)}</span>`;
  const head = (title, sub = '', extra = '') => `<div class="sm-h"><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${extra}</div>`;
  const note = (tone, title, body, more = '') => `<div class="sm-note ${tone}"><b>${title}</b><p>${body}</p>${more ? `<small>${more}</small>` : ''}</div>`;
  const empty = text => `<p class="sm-empty">${text}</p>`;
  const facts = rows => { const list = rows.filter(x => x && x[1] != null && x[1] !== ''); return list.length ? `<dl class="sm-facts">${list.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''; };
  const card = (tone, ic, big, label, sub = '') => `<li class="${tone}"><span class="sm-i" aria-hidden="true">${icon(ic)}</span><b class="num${big == null ? ' none' : ''}">${big == null ? 'sem medição' : big}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</li>`;
  const cards = list => `<ul class="sm-cards">${list.filter(Boolean).join('')}</ul>`;
  const go = (tab, label) => `<button type="button" class="sm-btn" data-sm="tab" data-tab="${tab}">${label}${icon('arrow', 14)}</button>`;
  const actions = (...list) => (list.filter(Boolean).length ? `<div class="sm-row">${list.filter(Boolean).join('')}</div>` : '');
  const cols = (left, right, kind = '') => `<div class="sm-cols${kind}"><div class="sm-left">${left}</div>${right}</div>`;
  const aside = html => `<aside class="sm-aside" aria-label="Resumo"><h4>Resumo</h4>${html}</aside>`;
  const big = list => `<div class="sm-big">${list.filter(Boolean).map(([v, label, tone = '']) => `<div class="${tone}"><b class="num">${v}</b><span>${label}</span></div>`).join('')}</div>`;
  // Carregando, com erro ou pronto. O erro fica só na parte que depende daquele dado.
  function need(entry, what, render, kind = '') {
    if (entry?.data && !entry.error) return render(entry.data);
    if (entry?.error) return `<div class="sm-note bad" role="status"><b>Não deu para ler ${what}</b><p>${esc(entry.error)}</p><button type="button" class="sm-btn" data-sm="retry" data-kind="${kind}">Tentar de novo</button></div>`;
    return empty('Carregando…');
  }
  const matrix = render => need(acsOf(), 'os critérios', d => (d.unreadable ? `<div class="sm-note bad"><b>Não deu para ler as provas</b><p>O arquivo acceptance-evidence.json da run está ilegível.</p><button type="button" class="sm-btn" data-sm="retry" data-kind="acs">Tentar de novo</button></div>` : render(d)), 'acs');
  const RESULT = { PASS: ['done', 'provado'], FAIL: ['bad', 'falhou'], BLOCKED: ['bad', 'bloqueado'], NOT_AUTOMATED: ['wait', 'conferir à mão'] };
  const status = s => { const [tone, text] = RESULT[s] || ['wait', 'sem prova ainda']; return `<span class="sm-st ${tone}"><i aria-hidden="true"></i>${text}</span>`; };
  // Saída longa ou lista grande começa curta; "mais" fica aberto entre atualizações.
  function few(key, list, max, render, word) {
    const id = `${ui.node}|${key}`, open = ui.more.has(id) || list.length <= max + 1;
    return `${(open ? list : list.slice(0, max)).map(render).join('')}${list.length > max + 1 ? `<li class="sm-more"><button type="button" data-sm="more" data-id="${esc(id)}" aria-expanded="${open}">${open ? 'Mostrar menos' : `Mostrar mais ${n1(list.length - max, word[0], word[1])}`}</button></li>` : ''}`;
  }
  const stale = d => (d.stale ? note('wait', 'Provas de uma versão anterior da spec', 'A spec mudou depois destes testes. Elas valem de novo quando a etapa Testes rodar.') : '');

  // ------------------------------------------------------------------ cabeçalho e desenho
  function headHtml(r, v) {
    const dots = M.trail(r).stations.map(s => `<li><button type="button" class="${s.node === v.node ? v.state : s.state}" data-sm="go" data-node="${s.node}" aria-label="Etapa ${s.index + 1}: ${s.label}"${s.node === v.node ? ' aria-current="step"' : ''}><i></i></button></li>`).join('');
    return `<div class="sm-title"><h2 id="sm-h" tabindex="-1">${v.label}</h2>${chip(`big ${v.status.tone}`, esc(v.status.text))}
      <ol aria-label="As 7 etapas da run">${dots}</ol><span class="num sm-of">Etapa ${v.index + 1} de 7</span><button type="button" class="sm-x" data-sm="close" aria-label="Fechar (Esc)">${icon('x')}</button></div>
      <p id="sm-d">${v.how.does}</p>`;
  }
  // Número embaixo do passo: só o que foi gravado.
  function stepNotes(r, v) {
    if (v.past || v.settled == null) return [];
    const plan = v.node === 'plan' ? ui.data.get(`${ui.taskId}|plan`)?.data : null, s = r.state || {};
    if (plan) return ['', plan.steps.length ? n1(plan.steps.length, 'passo', 'passos') : '', plan.total == null ? '' : `nota ${Math.round(plan.total)}`];
    if (v.node === 'review') { const x = S.review(s, v.cur); if (x?.detail) return [x.acs.length ? passed(x.acs) : '', x.points.length ? passed(x.points) : '', at(x.at)]; }
    if (v.node === 'test' && acsOf().data) { const c = S.tally(S.tests(acsOf().data)); return ['', '', c.total ? `${c.pass} de ${c.total} passaram` : '']; }
    return [];
  }
  // Por que o plano seguiu: só diz que passou na nota com a nota gravada; abaixo dela, só com o seu aceite.
  function planExit({ state: s }) {
    if (s?.planAccepted?.signature && s.planAccepted.signature === s.planSignature) return 'accepted';
    return typeof s?.planScore === 'number' && typeof s.planScoreThreshold === 'number' && s.planScore >= s.planScoreThreshold ? 'passed' : null;
  }
  function figureHtml(r, v) {
    const notes = stepNotes(r, v), state = v.settled === 'ok' || v.settled === 'back' ? 'done' : 'plain', [good, bad] = v.how.exits;
    const step = (text, i) => { const st = v.steps[i]; return `<li class="${st}"><span class="sm-dot">${st === 'done' ? icon('check', 22) : st === 'waiting' ? icon('pause', 20) : `<b class="num">${i + 1}</b>`}</span><span>${text}</span>${notes[i] ? `<small class="num">${esc(notes[i])}</small>` : ''}</li>`; };
    const word = v.node === 'plan' && v.exit === 0 && !v.past ? { accepted: 'Você aceitou', passed: 'Passou na nota' }[planExit(r)] || 'Seguiu' : good[0];
    const exit = (i, name, sub, to) => `<div class="sm-exit ${i ? 'bad' : 'good'}${v.exit === i ? ' on' : v.exit != null ? ' off' : ''}"><p>${`<span aria-hidden="true">${icon(i ? 'back' : 'check', 13)}</span>`}<b>${name}</b>${to ? `<span>→ ${to}</span>` : ''}</p>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const wire = (i, y) => `<g class="${v.exit === i ? (i ? 'bad' : 'good') : 'off'}"><path d="M0 100C40 100 30 ${y} 69 ${y}"/><path class="tip" d="M63 ${y - 5}l6 5-6 5"/></g>`;
    const out = v.exit === 0 ? `, saiu por ${word.toLowerCase()}` : v.exit === 1 ? `, saiu por ${bad[0].toLowerCase()}` : '';
    return `<figure class="sm-fig ${state}" aria-label="Como a etapa ${v.label} funciona${out}"><div class="sm-flow">
        <div class="sm-in"><div><span>Entra</span><i aria-hidden="true">${icon(v.how.input[0], 18)}</i><b>${v.how.input[1]}</b></div></div>
        <svg class="sm-w1" width="36" height="240" viewBox="0 0 36 240" aria-hidden="true"><path d="M0 100H32"/><path class="tip" d="M27 95l6 5-6 5"/></svg>
        <ol aria-label="Passo a passo">${v.how.steps.map(step).join('')}</ol>
        <svg class="sm-w2" width="72" height="240" viewBox="0 0 72 240" aria-hidden="true">${v.exit === 0 ? wire(1, 180) + wire(0, 60) : wire(0, 60) + wire(1, 180)}</svg>
        <div class="sm-outs">${exit(0, word, good[1] || '', v.node === 'commit' ? '' : v.next?.label || '')}${exit(1, bad[0], v.light && v.node === 'test' ? 'volta para a Implementação' : bad[1])}</div></div>
      <div class="sm-tries">${triesHtml(r, v)}</div></figure>`;
  }
  const TRY = { ok: 'done', back: 'bad', crash: 'bad', wait: 'wait' };
  function triesHtml(r, v) {
    const work = v.work, idle = v.attempts.length - work.length;
    const dots = `<span class="sm-dots" aria-hidden="true">${work.slice(-8).map(a => `<i class="${TRY[a.outcome] || (v.state === 'now' ? 'now' : 'idle')}"></i>`).join('') || `<i class="${v.by && v.state === 'done' ? 'done' : v.state === 'now' ? 'now' : ''}"></i>`}</span>`;
    const at = v.cur ? work.findIndex(a => a.n === v.cur.n) + 1 : 0;
    const text = v.state === 'skipped' ? 'A Run Leve não passa por esta etapa' : v.by ? `Rodou na mesma sessão de ${S.LABEL[v.by]}`
      : !v.attempts.length ? (v.state === 'now' ? 'Primeira tentativa' : v.ran ? 'Nenhuma tentativa gravada' : 'Ainda não começou')
        : !work.length ? n1(idle, 'tentativa parou sem trabalhar', 'tentativas pararam sem trabalhar') : work.length === 1 ? (v.state === 'now' ? 'Rodando de novo; já passou aqui uma vez' : 'Uma tentativa') : at ? `Tentativa ${at} de ${work.length}` : `${work.length} tentativas`;
    const more = work.length && idle ? ` · ${n1(idle, 'parou sem trabalhar', 'pararam sem trabalhar')}` : '';
    const mark = a => (a.outcome === 'ok' ? ' ✓' : a.outcome === 'back' || a.outcome === 'crash' ? ' ✗' : '');
    const picker = work.length < 2 ? '' : work.length <= 4
      ? `<div class="sm-pick" role="group" aria-label="Tentativa mostrada">${work.map((a, i) => `<button type="button" data-sm="try" data-n="${a.n}" aria-pressed="${a.n === v.cur?.n}"><i class="${TRY[a.outcome] || 'idle'}" aria-hidden="true"></i>${i + 1}ª tentativa${mark(a)}</button>`).join('')}</div>`
      : `<label class="sm-pick">Tentativa <select id="sm-try">${work.map((a, i) => `<option value="${a.n}"${a.n === v.cur?.n ? ' selected' : ''}>${i + 1}ª${mark(a)}</option>`).join('')}</select></label>`;
    return `${dots}<span>${text}${more}</span>${picker}`;
  }

  // ------------------------------------------------------------------ abas
  const OWN = { fetch_ticket: [['versoes', 'Versões']], plan: [['plano', 'O plano']], implement: [['mudancas', 'Mudanças'], ['decisoes', 'Decisões']], review: [['achados', 'Achados']],
    test: [['testes', 'Testes'], ['evidencias', 'Evidências']], verify: [['evidencias', 'Evidências']], commit: [['evidencias', 'Evidências']] };
  function tabsOf(r, v) {
    if (!v.ran) return [['visao', 'Visão geral', null]];
    const doc = v.cur ? ui.docs.get(`${ui.taskId}|${v.node}-${v.cur.n}`)?.data : null, d = acsOf().data, data = k => ui.data.get(`${ui.taskId}|${k}`)?.data, rev = v.node === 'review' ? S.review(r.state || {}, v.cur) : null;
    const count = { contexto: doc?.context.files.length, conversa: doc?.messages, versoes: data('versions')?.versions.length || null, plano: data('plan')?.steps.length, mudancas: doc?.changes.files.length,
      decisoes: v.node === 'implement' ? S.decisions(r.state || {}).length : null, achados: rev?.detail ? rev.findings.length : null, testes: d ? S.tests(d).length : null, evidencias: d ? d.acs.length : null };
    return [['visao', 'Visão geral'], ['contexto', 'Contexto'], ...OWN[v.node], ['conversa', 'Conversa'], ['registros', 'Registros']].map(([id, label]) => [id, label, count[id] ?? null]);
  }
  const tabsHtml = tabs => tabs.map(([id, label, count], i) => `<button type="button" role="tab" id="sm-tab-${id}" aria-controls="sm-body" aria-selected="${ui.tab === id}" data-sm="tab" data-tab="${id}" title="Tecla ${i + 1}">${label}${count == null ? '' : `<span class="num">${count}</span>`}</button>`).join('');

  // Sessão desta tentativa: ainda não terminou, foi a de outra etapa, ou não ficou gravada.
  function noSession(v) {
    if (v.by) return `<div class="sm-note info"><b>Esta etapa rodou na mesma sessão de ${S.LABEL[v.by]}</b><p>A conversa e o custo são os da outra etapa, e não se repetem aqui.</p><button type="button" class="sm-btn" data-sm="jump" data-node="${v.by}" data-tab="${ui.tab === 'registros' ? 'registros' : 'conversa'}">Ver em ${S.LABEL[v.by]}${icon('arrow', 14)}</button></div>`;
    return empty(v.state === 'now' ? WHEN_DONE : 'A sessão desta etapa não ficou gravada.');
  }
  const session = (v, render) => (v.cur ? need(docOf(v), 'a sessão desta tentativa', render) : noSession(v));
  const again = v => (v.state === 'now' && v.cur && !v.past ? note('info', 'A etapa está rodando de novo', `O que aparece aqui é da tentativa que já terminou. O da sessão de agora aparece quando a etapa terminar.`) : '');

  function contextHtml(r, v) {
    const s = r.state || {}, d = acsOf();
    const spec = `<section class="sm-box"><h4><i class="ok" aria-hidden="true">${icon('fetch_ticket')}</i>A spec</h4><b>${esc(titleOf(r).text)}</b>${Number.isInteger(s.spec?.version) ? `<p>versão atual: v${s.spec.version}</p>` : ''}
      ${need(d, 'os critérios', x => (x.acs.length ? `<p class="sm-chips">${x.acs.map(a => `<span title="${esc(a.text)}">${ac(a.id)}</span>`).join('')}</p>` : '<p>A spec não tem critérios numerados.</p>'), 'acs')}</section>`;
    return `${head('O que o agente recebeu para fazer esta etapa', 'Cada etapa começa numa sessão nova: o agente só sabia o que está aqui.')}${v.by ? `${noSession(v)}<div class="sm-grid2">${spec}</div>` : `${again(v)}${session(v, x => {
      const c = x.context, prev = S.previousNote(s, v.node, x.meta.startedAt || v.cur.startedAt);
      return `<div class="sm-grid3"><section class="sm-box"><h4><i aria-hidden="true">${icon('chip')}</i>Modelo</h4><b class="lg">${esc(c.model || 'não gravado')}</b><p>${x.meta.agent ? `agente ${esc(x.meta.agent)} · ` : ''}sessão nova</p></section>
        <section class="sm-box"><h4><i class="blue" aria-hidden="true">${icon('plan')}</i>Pedido que abriu a sessão</h4>${c.prompt ? `<pre class="sm-pre" tabindex="0" data-keep="prompt" aria-label="Pedido que abriu a sessão">${esc(c.prompt)}</pre>` : '<p>O pedido não ficou na transcrição.</p>'}</section>${spec}</div>
        <div class="sm-grid2"><section class="sm-box"><h4><i aria-hidden="true">${icon('folder')}</i>Arquivos que leu<small class="num">${c.files.length}</small></h4>${c.files.length ? `<ul class="sm-files mono">${few('files', c.files, 24, f => `<li>${esc(f)}</li>`, ['arquivo', 'arquivos'])}</ul>` : '<p>Nenhum arquivo aberto pela ferramenta de leitura.</p>'}<small>Arquivo lido por comando, como cat, aparece só na Conversa.</small></section>
        <section class="sm-box"><h4><i class="amber" aria-hidden="true">${icon('talk')}</i>Nota da etapa anterior</h4>${prev ? `<p>${[prev.from ? `de ${esc(prev.from)}` : '', at(prev.at)].filter(Boolean).join(', ')}</p><blockquote>${esc(prev.note)}</blockquote>` : '<p>Nenhuma nota gravada antes desta tentativa.</p>'}</section></div>`;
    })}`}`;
  }

  function talkHtml(r, v) {
    return `${again(v)}${session(v, x => {
      const did = [['Leu', ['Read', 'Grep', 'Glob']], ['Rodou comandos', ['Bash']], ['Escreveu ou editou', ['Edit', 'MultiEdit', 'Write', 'NotebookEdit']]].map(([label, names]) => [label, x.tools.filter(t => names.includes(t.name)).length]);
      const rest = x.tools.length - did.reduce((a, d) => a + d[1], 0), max = Math.max(1, ...did.map(d => d[1]), rest), key = `${ui.taskId}|${v.node}-${v.cur.n}`;
      const ms = Date.parse(x.meta.finishedAt) - Date.parse(x.meta.startedAt);
      return cols(`${head('A conversa do agente nesta etapa', 'O que o agente disse e fez, na ordem. Clique num comando para ver a saída.')}${x.lines.length ? `<div class="fl-term mono sm-term">${T.html(x.lines, esc, hhmm, ui.outs.get(key) || new Set())}</div>` : empty('A transcrição desta tentativa está vazia.')}`,
        `<aside class="sm-aside" aria-label="Esta sessão"><h4>Esta sessão</h4>${facts([['Modelo', x.meta.model && esc(x.meta.model)], ['Mensagens', x.messages], ['Levou', ms > 0 ? dur(ms) : null], ['Custo', v.cur.usd == null ? 'sem medição' : usd(v.cur.usd)]])}
          ${x.tools.length ? `<h4>O que o agente fez</h4><ul class="sm-did">${[...did, ['Outros', rest]].filter(d => d[1]).map(([label, n]) => `<li><i aria-hidden="true"><u style="width:${Math.max(6, (n / max) * 100)}%"></u></i><span>${label}</span><b class="num">${n}</b></li>`).join('')}</ul>` : ''}<small>A conversa completa fica guardada só neste computador. Saída longa aparece recolhida.</small></aside>`);
    })}`;
  }

  const tokens = v => (v == null ? '—' : v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: v >= 10000 ? 0 : 1 })} mil` : String(v));
  const EVENT = { node_start: 'Começou', node_end: 'Terminou', escalation: 'Parou e chamou você', retry: 'De novo', error: 'Erro', other: 'Aviso' };
  const TONE = { node_start: 'now', node_end: 'done', escalation: 'wait', retry: 'wait', error: 'bad', other: 'idle' };
  function recordsHtml(r, v) {
    const s = r.state || {}, ev = S.eventsOf(s, v.node), n = s.cost_tracking?.nodes?.[v.node], cell = x => `<td class="num">${x}</td>`;
    const cache = u => { const list = [u?.cache_read_input_tokens, u?.cache_creation_input_tokens].filter(x => typeof x === 'number'); return list.length ? list.reduce((a, b) => a + b, 0) : null; };
    const shared = v.covers.length ? note('info', `Inclui ${v.covers.map(x => S.LABEL[x]).join(' e ')}`, 'As duas etapas rodaram na mesma sessão. O custo e o tempo são das duas juntas.') : '';
    return `<div class="sm-half"><section>${head('Eventos', 'O que aconteceu nesta etapa, na ordem.')}${ev.length ? `<ol class="sm-line sm-panel${days()}">${few('events', ev, 40, e => { const c = evCategory(e.type), t = e.ts || e.at, d = String(e.detail || ''); return `<li class="${TONE[c]}"><time datetime="${esc(t || '')}" title="${esc(when(t))}">${esc(clock(t))}</time><i aria-hidden="true"></i><div><b>${EVENT[c]}</b>${d ? `<small>${esc(d)}</small>` : c === 'other' ? `<small>${esc(e.type || '')}</small>` : ''}</div></li>`; }, ['evento', 'eventos'])}</ol>` : empty('Nenhum evento gravado para esta etapa.')}</section>
      <section>${head('Custo', 'Quanto o modelo leu e escreveu em cada tentativa.')}${v.by ? noSession(v) : `${shared}${cards([card('', 'star', usd(typeof n?.cost_usd === 'number' ? n.cost_usd : null), 'custo da etapa', v.state === 'now' ? 'a sessão de agora entra no fim' : v.work.some(a => a.usd == null) ? 'há tentativa sem medição' : ''), card('', 'clock', dur(typeof n?.duration_ms === 'number' && n.duration_ms > 0 ? n.duration_ms : null), 'tempo do agente'), (n?.models || []).length ? card('text', 'chip', esc(n.models.join(', ')), 'modelo') : ''])}
        ${v.attempts.length ? `<div class="sm-table" data-keep="Custo por tentativa" tabindex="0" role="region" aria-label="Custo por tentativa"><table><thead><tr><th>Tentativa</th><th>Entrada</th><th>Saída</th><th>Cache</th><th>Tempo</th><th>Custo</th></tr></thead><tbody>${few('tries', [...v.attempts].reverse(), 12, a => { const at = v.work.findIndex(x => x.n === a.n) + 1; return `<tr><th>${a.empty ? 'Sem trabalho' : `${at}ª`}<small>${a.finishedAt ? esc(when(a.finishedAt)) : ''}</small></th>${cell(tokens(a.usage?.input_tokens))}${cell(tokens(a.usage?.output_tokens))}${cell(tokens(cache(a.usage)))}${cell(dur(a.ms) || '—')}${cell(usd(a.usd) || '—')}</tr>`; }, ['tentativa', 'tentativas']).replace(/<li class="sm-more">([\s\S]*?)<\/li>/, '<tr class="sm-more"><td colspan="6">$1</td></tr>')}</tbody></table></div><small>Cache: o que o modelo releu de mensagens anteriores, cobrado mais barato. Traço quer dizer sem medição.</small>` : empty(v.state === 'now' ? 'Os números de cada tentativa aparecem quando a etapa terminar.' : 'Nenhuma tentativa gravada.')}`}</section></div>`;
  }

  // ------------------------------------------------------------------ abas próprias
  const VERSION_WORD = { entrou: ['done', 'entrou'], mudou: ['wait', 'mudou'], saiu: ['bad', 'saiu'], igual: ['', 'igual'] };
  function versionsHtml(r) {
    return need(versionsOf(r), 'as versões da spec', d => {
      if (!d.versions.length) return `${head('As versões da spec')}${empty(`O histórico de versões desta spec não foi gravado.${d.current ? ` A run usa a v${d.current}.` : ''}`)}`;
      const text = Object.fromEntries((acsOf().data?.acs || []).map(a => [a.id, a.text])), ids = [...new Set(d.versions.flatMap(v => Object.keys(v.acs || {})))], last = d.versions.slice(-5);
      const who = v => ({ human: 'você' }[v.approvedBy] || v.approvedBy);
      return cols(`${head('As versões da spec', `Toda mudança aprovada nos critérios vira uma versão nova.${d.partial ? ' O histórico da spec não foi encontrado: estas são as versões que a run registrou.' : ''}${d.current ? ` Esta run usa a v${d.current}.` : ''}`)}<ol class="sm-vers">${d.versions.map(v => {
        const chips = Object.entries(v.acs || {}).filter(([, w]) => w && w !== 'igual');
        return `<li class="${v.version === d.current ? 'cur' : ''}"><span class="sm-v num">v${v.version}</span><div><p><b>${v.reason ? esc(v.reason) : 'Primeira versão'}</b><small>${esc(when(v.at))}</small>${v.version === d.current ? chip('now', 'usada nesta run') : ''}</p>${v.summary ? `<p>${esc(v.summary)}</p>` : ''}${v.approvedBy ? `<small>Aprovada por ${esc(who(v))}</small>` : ''}${chips.length ? `<p class="sm-chips">${chips.map(([id, w]) => chip(VERSION_WORD[w][0], `${esc(id)} ${VERSION_WORD[w][1]}`)).join('')}</p>` : ''}</div></li>`;
      }).join('')}</ol>`, `<aside class="sm-aside" aria-label="Critérios em cada versão"><h4>Critérios em cada versão</h4>${ids.length ? `<div class="sm-table" data-keep="Critérios em cada versão" tabindex="0" role="region" aria-label="Critérios em cada versão"><table><thead><tr><th>Critério</th>${last.map(v => `<th>v${v.version}</th>`).join('')}</tr></thead><tbody>${ids.map(id => `<tr><th><span class="mono">${esc(id)}</span>${text[id] ? `<small>${acTitle(text[id])}</small>` : ''}</th>${last.map(v => { const w = v.acs?.[id]; return `<td class="${w ? VERSION_WORD[w][0] : ''}">${w || '—'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>` : '<p>O histórico não guardou os critérios de cada versão.</p>'}<small>Se a spec mudar no meio da run, o que foi feito contra a versão antiga deixa de valer.</small></aside>`);
    });
  }
  const SCORE = { steps_count: 'Quantidade de passos', steps_files: 'Passos com arquivo definido', steps_verification: 'Passos com verificação', no_contradiction: 'Respeita as restrições', acs_covered: 'Cobre os critérios' };
  const planWord = p => (p.accepted ? 'você aceitou' : p.threshold != null && p.total != null ? (p.total >= p.threshold ? 'passou na nota' : 'abaixo da nota') : '');
  // planAttempts só conta o que a nota mandou refazer; replanejar depois de uma mudança de regra aparece nas sessões.
  const redone = (p, v) => { const times = v.work.filter(a => a.outcome !== 'crash').length - 1; return p.replans == null && times < 1 ? null : Math.max(p.replans || 0, times); };
  const replans = (p, v) => (redone(p, v) == null ? '' : redone(p, v) ? `O plano foi refeito ${n1(redone(p, v), 'vez', 'vezes')}. Só o texto atual fica guardado.` : 'O plano não foi refeito.');
  const feedback = p => (p.feedback.length ? `<div class="sm-note wait"><b>O que a conferência apontou</b><ul>${few('feedback', p.feedback, 5, f => `<li>${esc(f)}</li>`, ['ponto', 'pontos'])}</ul></div>` : '');
  const oldPlan = p => (p.steps.length && p.total != null && !p.samePlan ? note('wait', 'O plano mudou depois da nota', 'A nota gravada é de um texto anterior ao que aparece aqui.') : '');
  const oldPlanText = v => (v.past ? note('info', 'Este é o plano atual', 'O texto e a nota do plano de tentativas anteriores não ficam guardados.') : '');
  function planHtml(r, v) {
    return `${oldPlanText(v)}${need(planOf(r), 'o plano', p => {
      const steps = p.steps.length ? `<ol class="sm-steps">${p.steps.map((s, i) => `<li><span class="sm-n num">${i + 1}</span><div><b>${md(s.title)}</b>${s.text ? `<p>${md(s.text)}</p>` : ''}${s.check ? `<p><small>Verificação:</small> ${md(s.check)}</p>` : ''}${s.files.length || s.acs.length ? `<p class="sm-chips">${s.files.length ? `<small>Arquivos</small>${s.files.map(f => `<span class="sm-file mono">${esc(f)}</span>`).join('')}` : ''}${s.acs.length ? `<small>Atende</small>${s.acs.map(ac).join('')}` : ''}</p>` : ''}</div></li>`).join('')}</ol>` : empty('Não achei os passos do plano na pasta da run.');
      const items = p.items ? `<p>Uma conferência automática dá até 20 pontos em cada um dos 5 itens.</p>${p.items.map(i => `<div class="sm-meter ${i.points >= i.max * 0.8 ? 'done' : 'wait'}"><span>${SCORE[i.key] || esc(i.key)}</span><i aria-hidden="true"><u style="width:${(i.points / i.max) * 100}%"></u></i><b class="num">${i.points.toLocaleString('pt-BR')}/${i.max}</b></div>`).join('')}` : `<p>${p.total == null ? 'Este plano não tem nota gravada.' : 'Só a nota total ficou gravada para este plano.'}</p>`;
      return cols(`${head('O plano, passo a passo', [p.steps.length ? n1(p.steps.length, 'passo', 'passos') : '', p.file ? `<span class="mono">${esc(p.file)}</span>` : ''].filter(Boolean).join(' · '))}${oldPlan(p)}${steps}`,
        `<div class="sm-left">${head('O que pesou na nota')}<div class="sm-score">${items}${p.total == null ? '' : `<div class="sm-total"><b>Nota final</b><span>${p.threshold == null ? '' : `mínimo para seguir: ${p.threshold}`}</span><b class="num ${p.threshold != null && p.total < p.threshold ? 'wait' : 'done'}">${Math.round(p.total)}</b></div>`}</div>${feedback(p)}${replans(p, v) ? `<p class="sm-dim">${replans(p, v)}</p>` : ''}</div>`, ' plan');
    })}`;
  }
  const count = (sign, n, exact) => !n && !exact ? '' : `${exact ? '' : 'ao menos '}${sign}${n.toLocaleString('pt-BR')}`;
  const NO_COMMAND = 'Mudança feita por comando não aparece aqui.';
  function changesHtml(r, v) {
    return `${again(v)}${session(v, x => {
      const c = x.changes, top = head(v.work.length > 1 ? `O que a ${v.work.findIndex(a => a.n === v.cur.n) + 1}ª tentativa mudou` : 'O que mudou', `${n1(c.files.length, 'arquivo', 'arquivos')}${c.files.length ? ` · <span class="done">${count('+', c.add, c.exact)}</span> <span class="bad">${count('−', c.del, c.exact)}</span>` : ''}. ${NO_COMMAND}`);
      if (!c.files.length) return `${top}${empty('Nenhum arquivo do projeto mudou pela ferramenta de edição nesta tentativa.')}`;
      return `${top}<ul class="sm-diffs">${c.files.map(f => { const id = `${v.node}|diff|${v.cur.n}|${f.file}`, open = ui.more.has(id);
        return `<li><button type="button" data-sm="more" data-id="${esc(id)}" aria-expanded="${open}"${f.hunks.length ? '' : ' disabled'}><span class="mono">${esc(f.file)}</span><small>${f.wrote ? 'escrito inteiro' : ''}${!f.exact ? `${f.wrote ? ' · ' : ''}${f.over ? 'o que havia antes não é gravado' : f.hunks.length ? 'troca em várias ocorrências ou trecho cortado' : 'o trecho foi cortado na gravação'}` : ''}</small><b class="num done">${f.hunks.length ? `+${f.add}` : ''}</b><b class="num bad">${f.hunks.length && (f.del || !f.over) ? `−${f.del}` : ''}</b></button>${open ? `<div class="sm-diff mono" data-keep="${esc(id)}" tabindex="0" role="region" aria-label="Trecho de ${esc(f.file)}">${f.hunks.map(h => h.slice(0, 400).map(l => `<span class="${l.k === '+' ? 'add' : l.k === '-' ? 'del' : ''}"><i>${l.k === '-' ? '−' : l.k}</i><span>${esc(l.t)}</span></span>`).join('') + (h.length > 400 ? `<span><i>…</i><span>mais ${n1(h.length - 400, 'linha', 'linhas')}</span></span>` : '')).join('<hr>')}</div>` : ''}</li>`; }).join('')}</ul>`;
    })}`;
  }
  function decisionsHtml(r) {
    const list = S.decisions(r.state || {}), of = t => list.filter(d => d.type === t).length;
    const what = { TECHNICAL_DECISION: 'O agente escolhe, registra o porquê e segue. A Revisão confere.', SPEC_CLARIFICATION: 'A spec deixava dúvida. O agente registra como entendeu, segue, e a Revisão confere.', SPEC_CHANGE: 'Se for preciso mudar o que a spec pede, a run para e pede a sua aprovação.' };
    return cols(`${head('As decisões desta etapa', 'Cada escolha que a spec não dizia como fazer, com o porquê e o que a Revisão disse.')}${list.length ? `<ol class="sm-decs">${list.map(d => `<li><p>${d.at ? `<small>${esc(when(d.at))}</small>` : ''}${chip(S.KIND[d.type][0], S.KIND[d.type][1])}${d.ac ? ac(d.ac) : ''}</p><b>${esc(d.text)}</b>${d.why ? `<p><strong>Por quê:</strong> ${esc(d.why)}</p>` : ''}<small class="${d.bad ? 'bad' : ''}">${d.review ? esc(d.review) : 'A Revisão não registrou conferência desta decisão.'}</small></li>`).join('')}</ol>` : empty('Nenhuma decisão registrada nesta run.')}`,
      `<aside class="sm-aside" aria-label="Como o agente classifica"><h4>Como o agente classifica</h4>${Object.entries(S.KIND).map(([t, [tone, label]]) => `<div class="sm-kind">${chip(tone, label)}<p>${what[t]}</p><small>${of(t) ? `${of(t)} nesta run` : 'nenhuma nesta run'}</small></div>`).join('')}</aside>`);
  }
  const mark = res => `<i class="sm-mk ${res === 'PASS' ? 'done' : res === 'FAIL' ? 'bad' : 'idle'}" role="img" aria-label="${res === 'PASS' ? 'ok' : res === 'FAIL' ? 'falhou' : 'não se aplica'}">${icon(res === 'PASS' ? 'check' : res === 'FAIL' ? 'x' : 'minus', 12)}</i>`;
  // O que não se aplica fica fora da conta: "7 de 8" pareceria uma falha.
  const passed = list => (!list.length ? 'sem medição' : `${list.filter(x => x.result === 'PASS').length} de ${list.filter(x => x.result !== 'N/A').length}`);
  function findingsHtml(r, v) {
    const x = S.review(r.state || {}, v.cur), place = v.cur ? v.work.findIndex(a => a.n === v.cur.n) + 1 : 0;
    if (!x) return empty(v.state === 'now' ? WHEN_DONE : 'A Revisão não gravou resultado nesta run.');
    const title = x.verdict === 'FAIL' ? 'Reprovado' : x.verdict === 'PASS' ? 'Aprovado' : 'Sem resultado gravado', tone = x.verdict === 'FAIL' ? 'bad' : x.verdict === 'PASS' ? 'good' : 'info';
    const score = (label, items) => (items.length ? chip(items.some(i => i.result === 'FAIL') ? 'bad' : 'done', `${label} <small class="num">${passed(items)}</small>`) : '');
    const banner = more => `<div class="sm-note sm-verdict ${tone}"><span class="sm-i" aria-hidden="true">${icon(x.verdict === 'FAIL' ? 'x' : x.verdict === 'PASS' ? 'check' : 'minus')}</span><div><b>${title}${v.work.length > 1 && place ? ` na ${place}ª tentativa` : ''}${x.at ? ` · ${esc(clock(x.at))}` : ''}</b><p>${more}</p></div>${x.detail ? score('Critérios da spec', x.acs) + score('Pontos técnicos', x.points) : ''}</div>`;
    if (!x.detail) return `${banner(`${x.origin ? `O problema estava em: ${S.ORIGIN[x.origin] || esc(x.origin)}. ` : ''}Os achados desta tentativa não ficam guardados: o Espectro só mantém os da última.`)}${actions(go('conversa', 'Ver a conversa desta tentativa'))}`;
    const acText = Object.fromEntries((acsOf().data?.acs || []).map(a => [a.id, a.text]));
    const list = (items, name, grid = '') => `<ul class="sm-checks${grid}">${items.map(i => `<li class="${i.result === 'FAIL' ? 'bad' : ''}">${mark(i.result)}<div><b>${name(i)}</b>${i.note ? `<small>${esc(i.note)}</small>` : ''}</div></li>`).join('')}</ul>`;
    return `${again(v)}${banner(`${x.findings.length ? n1(x.findings.length, 'achado', 'achados') : 'Nenhum achado'}${x.origin ? ` em ${S.ORIGIN[x.origin] || esc(x.origin)}` : ''}.`)}
      ${x.findings.length ? `${head('O que reprovou')}${x.findings.map(f => `<div class="sm-find">${facts([['Tipo', esc(f.kind)], ['Critério', f.ac && `${esc(f.ac)}${acText[f.ac] ? ` · ${acTitle(acText[f.ac])}` : ''}`], ['Onde', f.where && `<span class="mono">${esc(f.where)}</span>`], ['Esperado', f.expected && esc(f.expected)], ['Encontrado', f.found && `<span class="bad">${esc(f.found)}</span>`], ['O que pediu', f.action && `<b>${esc(f.action)}</b>`]])}</div>`).join('')}` : ''}
      <div class="sm-half"><section>${head('Critérios da spec', x.acs.length ? `${passed(x.acs)} atendidos` : '')}${x.acs.length ? list(x.acs, i => `<span class="mono">${esc(i.id)}</span> ${acTitle(acText[i.id] || '')}`) : empty('A spec desta run não tem critérios numerados.')}${x.checks.length ? list(x.checks, i => esc(i.label)) : ''}</section>
      <section>${head('Pontos técnicos', `${passed(x.points)}${x.points.length ? ' ok' : ''}${x.points.some(p => p.result === 'N/A') ? ' · traço quer dizer que não se aplica' : ''}`)}${list(x.points, i => i.label, ' grid')}</section></div>`;
  }

  // ------------------------------------------------------------------ testes e provas
  const WIDTH = { e2e: 34, integration: 66, unit: 100 };
  function pyramidHtml(list) {
    const p = S.pyramid(list), pct = (n, total) => (total ? (n / total) * 100 : 0);
    const bar = l => (l.total ? `<div class="sm-bar ${l.id}" style="width:${WIDTH[l.id]}%"><span class="done" style="width:${pct(l.pass, l.total)}%"></span><span class="bad" style="width:${pct(l.fail, l.total)}%"></span></div>` : `<div class="sm-bar none ${l.unknown ? '' : 'zero'}" style="width:${WIDTH[l.id]}%"><span>${l.unknown ? 'sem marca ainda' : 'nenhum'}</span></div>`);
    const line = l => `<li><b>${l.name}</b><b class="num">${l.unknown ? '—' : l.total}</b><span class="${l.total ? '' : 'wait'}">${l.total ? `${n1(l.pass, 'passou', 'passaram')}${l.fail ? ` · ${n1(l.fail, 'falhou', 'falharam')}` : ''}` : l.unknown ? 'sem marca ainda' : 'nenhum nesta run'}</span></li>`;
    const why = p.none.total ? `${n1(p.none.total, 'teste ainda não diz', 'testes ainda não dizem')} de que tipo ${p.none.total === 1 ? 'é' : 'são'}. O Espectro só marca o de integração por enquanto.` : `Todos os ${p.total} testes dizem de que tipo são.`;
    return `<section class="sm-pyr" aria-labelledby="sm-pyr-h"><div><div class="sm-pyr-h"><span class="sm-i now" aria-hidden="true">${icon('pyramid')}</span><h4 id="sm-pyr-h">Pirâmide de testes</h4><span class="sm-leg"><span class="done">passaram</span>${p.fail ? '<span class="bad">falharam</span>' : ''}</span></div>
      <div class="sm-bars" aria-hidden="true">${p.levels.map(bar).join('')}</div></div><ul>${p.levels.map(line).join('')}${p.none.total ? `<li class="none"><b>Sem marca</b><b class="num">${p.none.total}</b><span>${n1(p.none.pass, 'passou', 'passaram')}${p.none.fail ? ` · ${n1(p.none.fail, 'falhou', 'falharam')}` : ''}</span></li>` : ''}<li class="why">${why}</li></ul></section>`;
  }
  const noTests = v => (v.state === 'now' ? 'A lista de testes aparece quando a etapa terminar.' : 'Nenhum teste automático foi ligado aos critérios desta run.');
  const oldMatrix = (v, d) => (v.past ? note('info', 'Resultado da última vez que a etapa rodou', `O Espectro só guarda a lista mais recente${d.generatedAt ? `, de ${esc(when(d.generatedAt))}` : ''}.`) : v.node === 'test' && v.state === 'now' && d.generatedAt ? note('info', 'A etapa está rodando de novo', `Esta lista é de ${esc(when(d.generatedAt))}. A nova aparece quando a etapa terminar.`) : '');
  function testsHtml(r, v) {
    return matrix(d => {
      const list = S.tests(d);
      if (!list.length) return `${stale(d)}${empty(noTests(v))}`;
      const groups = ['e2e', 'integration', 'unit', null].map(l => [l, list.filter(t => t.level === l)]).filter(g => g[1].length), word = { PASS: ['done', 'passou'], FAIL: ['bad', 'falhou'], BLOCKED: ['bad', 'bloqueado'] };
      return `${oldMatrix(v, d)}${stale(d)}${pyramidHtml(list)}<section>${head(`${list.length === 1 ? 'O teste' : `Os ${list.length} testes`}, por tipo`, 'Cada teste diz qual critério da spec ele prova.')}<div class="sm-tests">${groups.map(([l, items]) => `<h4>${S.LEVEL_NAME[l || 'none']}<small>${passed(items)} passaram</small></h4><ul>${few(`t-${l}`, [...items].sort((a, b) => (a.result === 'PASS') - (b.result === 'PASS')), 30, t => { const [tone, text] = word[t.result] || ['wait', 'sem resultado']; return `<li><span class="sm-st ${tone}"><i aria-hidden="true"></i>${text}</span><div><b>${esc(t.name)}</b>${t.artifacts.length ? `<small class="mono">${esc(t.artifacts.join(' · '))}</small>` : ''}</div><span class="sm-chips">${t.acs.map(ac).join('')}</span></li>`; }, ['teste', 'testes'])}</ul>`).join('')}</div></section>`;
    });
  }
  const TYPE = { 'automated-test': 'Teste automático', 'regression-test': 'Regressão', 'integration-test': 'Integração', build: 'Compilação', 'static-analysis': 'Análise do código', manual: 'Conferência à mão', 'not-applicable': 'Não se aplica' };
  const CONFER = { PASS: ['done', 'confirmada'], FAIL: ['bad', 'não confirmada'], BLOCKED: ['bad', 'bloqueada'], MISSING: ['bad', 'sem prova'], NOT_AUTOMATED: ['wait', 'conferir à mão'] };
  function evidenceHtml(r, v) {
    return matrix(d => {
      if (!d.acs.length) return empty('A spec desta run não tem critérios numerados.');
      const ver = v.node === 'verify', by = s => d.acs.filter(a => (s ? a.status === s : !RESULT[a.status])).length;
      const sum = [['done', by('PASS'), 'provado', 'provados'], ['bad', by('FAIL') + by('BLOCKED'), 'com problema', 'com problema'], ['wait', by('NOT_AUTOMATED'), 'para conferir à mão', 'para conferir à mão'], ['wait', by(null), 'sem prova', 'sem prova']].filter(x => x[1]);
      const conf = a => { const c = d.verification?.results?.[a.id]; if (!c) return '<td>—</td>'; const [tone, text] = CONFER[c.verdict] || ['idle', 'sem resultado']; return `<td><span class="sm-st ${tone}"><i aria-hidden="true"></i>${text}</span>${c.problems.map(p => `<small>${esc(p)}</small>`).join('')}</td>`; };
      return `${oldMatrix(v, d)}${stale(d)}${head('A prova de cada critério', 'O teste ou a conferência, o relatório que mostra que ele rodou e o resultado.', `<span class="sm-chips">${sum.map(([t, n, one, many]) => chip(t, `<b class="num">${n}</b> ${n === 1 ? one : many}`)).join('')}</span>`)}
        ${ver && !d.verification ? note('info', 'A conferência da Verificação ainda não foi gravada', v.state === 'now' ? WHEN_DONE : 'A tabela mostra só o que a etapa Testes registrou.') : ''}
        <div class="sm-table ev" data-keep="Prova de cada critério" tabindex="0" role="region" aria-label="Prova de cada critério"><table><thead><tr><th>Critério</th><th>Prova</th><th>Tipo</th><th>Relatório</th><th>Resultado</th>${ver ? '<th>Verificação</th>' : ''}</tr></thead><tbody>${d.acs.map(a => {
          const e = a.evidence, uniq = xs => [...new Set(xs.filter(Boolean))];
          return `<tr><th><span class="mono">${esc(a.id)}</span>${acHtml(a, 'ev')}</th><td>${e.length ? `<ul>${few(`e-${a.id}`, e, 6, x => `<li>${esc(x.test || x.description || 'sem descrição')}${x.result && x.result !== 'PASS' ? ` <small>${esc((RESULT[x.result] || ['', x.result])[1])}</small>` : ''}</li>`, ['prova', 'provas'])}</ul>` : 'Nenhuma ainda'}${a.justification ? `<small>${esc(a.justification)}</small>` : ''}</td><td>${uniq(e.map(x => x.type)).map(t => `<span class="sm-type">${esc(TYPE[t] || t)}</span>`).join('') || '—'}</td><td>${uniq(e.map(x => x.artifact)).slice(0, 4).map(f => `<small class="mono" title="${esc(f)}">${esc(f.length > 60 && f.includes('/') ? `…/${f.split('/').pop()}` : f)}</small>`).join('') || '—'}</td><td>${status(a.status)}</td>${ver ? conf(a) : ''}</tr>`;
        }).join('')}</tbody></table></div>`;
    });
  }

  // ------------------------------------------------------------------ visão geral
  const proof = d => `<h4 class="sm-sub">Prova de cada critério</h4><ul class="sm-list">${few('acs', d.acs, 12, a => `<li>${ac(a.id)}<div>${acHtml(a, 'proof')}<small>${a.evidence.length ? n1(a.evidence.length, 'prova', 'provas') : 'nenhuma prova gravada'}</small></div>${status(a.status)}</li>`, ['critério', 'critérios'])}</ul>`;
  const costOf = v => { const n = v.work.filter(a => a.usd != null).length; return n < v.work.length ? `Custo de ${n} das ${v.work.length} tentativas` : `Custo das ${n} tentativas`; };
  // Tempo e custo da tentativa, as tentativas em ordem e o que vem depois.
  function sumHtml(r, v, top, rows = []) {
    const s = r.state || {}, c = v.cur, node = s.cost_tracking?.nodes?.[v.node], many = v.work.length > 1, live = v.state === 'now' && !v.past ? s.node_started_at : null;
    const start = live || c?.startedAt, own = v.by ? [['Sessão', `a mesma de ${S.LABEL[v.by]}`]] : [['Começou', start ? esc(when(start)) : null], ['Levou', !live && c ? dur(c.ms) : null], [many ? 'Custo desta tentativa' : 'Custo', live && !many && c == null ? 'aparece quando a etapa terminar' : c ? usd(c.usd) || 'sem medição' : null], [many ? costOf(v) : '', many ? usd(typeof node?.cost_usd === 'number' ? node.cost_usd : null) : null]];
    const word = a => ({ ok: v.node === 'review' ? 'aprovou' : 'terminou', back: v.node === 'review' ? 'reprovou' : 'voltou', crash: 'a sessão caiu', wait: 'parou e chamou você', again: 'terminou, e a etapa rodou de novo' }[a.outcome] || 'terminou');
    const line = many ? `<h4>Tentativas</h4><ol class="sm-line${days()}">${few('line', v.work, 8, (a) => `<li class="${TRY[a.outcome] || 'idle'}"><time>${esc(clock(a.finishedAt))}</time><i aria-hidden="true"></i><div><b>${v.work.findIndex(x => x.n === a.n) + 1}ª tentativa ${word(a)}</b><small>${[dur(a.ms), usd(a.usd)].filter(Boolean).join(' · ')}</small></div></li>`, ['tentativa', 'tentativas'])}</ol>` : '';
    const after = v.past ? '' : v.state === 'waiting' ? 'a run segue quando você responder, na tela Decidir.' : v.exit === 0 && v.next ? `${v.next.label}${v.next.state === 'done' ? ', que já terminou.' : v.next.state === 'now' ? ', que está rodando agora.' : '.'}` : v.state === 'now' && v.next ? `se der certo, ${v.next.label}.` : '';
    return aside(`${top}${facts([...rows, ...own])}${line}${after && v.node !== 'commit' ? `<p class="sm-after"><b>Depois:</b> ${after}</p>` : ''}`);
  }
  const result = (v, good, bad) => (v.past && v.exit == null ? { wait: note('wait', 'Parou nesta tentativa', 'O agente parou e chamou você. A etapa rodou de novo depois.'), crash: note('bad', 'A sessão caiu', 'Esta tentativa não chegou ao fim.'), again: note('info', 'Rodou de novo', 'A mesma etapa rodou outra vez depois desta. O motivo não é gravado.') }[v.cur.outcome] || '' : v.exit === 0 ? note('good', 'Resultado', good) : v.exit === 1 ? note('bad', 'Resultado', bad) : v.state === 'waiting' ? note('wait', 'Parou aqui', 'A run espera a sua resposta.') : v.state === 'now' ? note('info', 'Agora', 'O agente está trabalhando. O resultado aparece quando a etapa terminar.') : '');
  const OVERVIEW = {
    fetch_ticket(r, v) {
      const s = r.state || {}, d = acsOf().data;
      const vers = ui.data.get(`${ui.taskId}|versions`)?.data?.versions || [];
      return cols(`${head(esc(titleOf(r).text), d?.acs.length ? `${n1(d.acs.length, 'critério de aceite', 'critérios de aceite')} para esta run provar.` : '', vers.length ? `<span class="sm-chips">${vers.slice(-4).map(x => chip(x.version === s.spec?.version ? 'now' : 'idle', `v${x.version}${x.version === s.spec?.version ? ' atual' : ''}`)).join('')}</span>` : '')}
        ${matrix(x => (x.acs.length ? proof(x) : empty('A spec desta run não tem critérios numerados.')))}${actions(go('versoes', 'Ver as versões'))}`,
      sumHtml(r, v, `${big([d ? [d.acs.length, d.acs.length === 1 ? 'critério' : 'critérios'] : null, Number.isInteger(s.spec?.version) ? [`v${s.spec.version}`, 'versão da spec', 'done'] : null])}${result(v, 'A spec está completa e a run seguiu.', 'Faltou algo na spec. A run parou e pediu para você.')}`));
    },
    plan(r, v) {
      return need(planOf(r), 'o plano', p => {
        const files = new Set(p.steps.flatMap(x => x.files)), acs = new Set(p.steps.flatMap(x => x.acs)), total = acsOf().data?.acs, hit = total?.filter(a => acs.has(a.id)).length, tone = p.threshold != null && p.total != null && p.total < p.threshold ? 'wait' : 'done';
        const ring = p.total == null ? '' : `<div class="sm-ring ${tone}"><svg width="104" height="104" viewBox="0 0 104 104" role="img" aria-label="Nota ${Math.round(p.total)} de 100"><circle cx="52" cy="52" r="44"/><circle class="v" cx="52" cy="52" r="44" pathLength="100" stroke-dasharray="${Math.max(0, Math.min(100, p.total))} 100" transform="rotate(-90 52 52)"/></svg><p><b class="num">${Math.round(p.total)}</b><small>de 100</small></p><div><b>${planWord(p) ? `${planWord(p).charAt(0).toUpperCase()}${planWord(p).slice(1)}` : 'Nota do plano'}</b>${p.threshold == null ? '' : `<small>mínimo ${p.threshold}</small>`}</div></div>`;
        return cols(`${head('O plano em resumo', 'O passo a passo completo está na aba O plano.')}${oldPlanText(v)}${oldPlan(p)}${cards([card('now', 'plan', p.steps.length || null, 'passos'), card('', 'file', p.steps.length ? files.size : null, 'arquivos'), card(tone === 'done' ? 'done' : 'wait', 'star', p.total == null ? null : Math.round(p.total), 'nota do plano', p.threshold == null ? '' : `mínimo ${p.threshold}`), total?.length ? card(hit === total.length ? 'done' : 'wait', 'check', `${hit} de ${total.length}`, 'critérios cobertos') : ''])}
          ${p.steps.length ? `<h4 class="sm-sub">Os passos</h4><ul class="sm-list">${few('steps', p.steps, 10, x => `<li><span class="sm-n num">${p.steps.indexOf(x) + 1}</span><div><b>${md(x.title)}</b>${x.files.length ? `<small class="mono">${esc(x.files.slice(0, 3).join(' · '))}${x.files.length > 3 ? ` e mais ${x.files.length - 3}` : ''}</small>` : ''}</div><small>${esc(x.acs.join(' · '))}</small></li>`, ['passo', 'passos'])}</ul>` : empty('Não achei os passos do plano na pasta da run.')}${feedback(p)}${actions(go('plano', 'Ver o plano completo'))}`,
        sumHtml(r, v, `${v.past ? '' : ring}${v.past ? (v.exit === 0 ? '' : result(v, '', 'O plano voltou para ser refeito.')) : v.exit === 0 ? note('good', 'Resultado', { accepted: 'O plano ficou abaixo da nota e você aceitou seguir com ele.', passed: 'O plano passou na nota e a run seguiu sozinha.' }[planExit(r)] || 'A run seguiu com este plano. Não há nota gravada que diga por quê.') : result(v, '', 'O plano ficou abaixo da nota.')}`, [['Refeito', redone(p, v) == null ? null : redone(p, v) ? n1(redone(p, v), 'vez', 'vezes') : 'não']]));
      });
    },
    implement(r, v) {
      const s = r.state || {}, dec = S.decisions(s), rules = dec.filter(d => d.type === 'SPEC_CHANGE');
      const body = session(v, x => { const c = x.changes;
        return `${cards([card('now', 'file', c.files.length, c.files.length === 1 ? 'arquivo' : 'arquivos', 'pela ferramenta de edição'), card('done', 'plus', count('+', c.add, c.exact) || 'sem medição', 'linhas novas'), card('bad', 'minus', count('−', c.del, c.exact) || 'sem medição', 'linhas removidas'), card('', 'fork', dec.length, dec.length === 1 ? 'decisão' : 'decisões', 'em toda a run')])}
          ${c.files.length ? `<h4 class="sm-sub">O que mudou</h4><ul class="sm-list two">${few('changed', c.files, 10, f => `<li><div><b class="mono">${esc(f.file)}</b></div><span class="num">${f.hunks.length ? `<span class="done">+${f.add}</span> ${f.del || !f.over ? `<span class="bad">−${f.del}</span>` : ''}` : 'trecho cortado'}</span></li>`, ['arquivo', 'arquivos'])}</ul>` : ''}<p class="sm-dim">${NO_COMMAND}</p>`; });
      const place = v.cur ? v.work.findIndex(a => a.n === v.cur.n) + 1 : 0;
      return cols(`${head(v.work.length > 1 && place ? `${place}ª tentativa` : 'O código em resumo', 'O que o agente mudou nesta tentativa.')}${again(v)}${body}
        ${note(rules.length ? 'wait' : v.state === 'now' ? 'info' : 'good', 'Regras da spec', rules.length ? `${n1(rules.length, 'pedido de mudança registrado', 'pedidos de mudança registrados')}.` : 'Nenhuma mudança de regra registrada.', 'Para mudar uma regra, a run para e pergunta a você.')}${actions(v.cur ? go('mudancas', 'Ver as mudanças') : '', go('decisoes', 'Ver as decisões'))}`,
      sumHtml(r, v, result(v, `O código ficou pronto${v.next ? ` e seguiu para ${v.next.label}` : ''}.`, 'A run parou ou voltou por causa de uma regra da spec.')));
    },
    review(r, v) {
      const x = S.review(r.state || {}, v.cur);
      const left = !x ? empty(v.state === 'now' ? WHEN_DONE : 'A Revisão não gravou resultado nesta run.') : !x.detail ? findingsHtml(r, v)
        : `${head(x.verdict === 'FAIL' ? 'Reprovou o código' : 'Aprovou o código', x.origin ? `O problema estava em: ${S.ORIGIN[x.origin] || esc(x.origin)}.` : 'O código faz o que a spec pede.')}${again(v)}${cards([x.acs.length ? card(x.acs.some(a => a.result === 'FAIL') ? 'bad' : 'done', 'check', passed(x.acs), 'critérios da spec') : '', card(!x.points.length ? '' : x.points.some(a => a.result === 'FAIL') ? 'bad' : 'done', 'verify', passed(x.points), 'pontos técnicos', x.points.some(p => p.result === 'N/A') ? n1(x.points.filter(p => p.result === 'N/A').length, 'não se aplica', 'não se aplicam') : ''), card(x.findings.length ? 'bad' : 'done', 'review', x.findings.length, x.findings.length === 1 ? 'achado' : 'achados'), v.cur?.ms == null ? '' : card('', 'clock', dur(v.cur.ms), 'levou', usd(v.cur.usd) || '')])}
          ${x.findings.length ? `<h4 class="sm-sub">O que reprovou</h4><ul class="sm-list two">${few('found', x.findings, 6, f => `<li><div><b>${esc(f.found || f.kind)}</b><small class="mono">${esc(f.where || '')}</small></div>${f.ac ? ac(f.ac) : ''}</li>`, ['achado', 'achados'])}</ul>` : ''}${actions(go('achados', 'Ver os achados'))}`;
      const verdict = x?.verdict ? big([[x.verdict === 'FAIL' ? 'Reprovado' : 'Aprovado', at(x.at), x.verdict === 'FAIL' ? 'bad' : 'done']]) : '';
      return cols(left, sumHtml(r, v, `${verdict}${result(v, 'O código faz o que os critérios pedem.', 'O código voltou para a Implementação.')}`));
    },
    test(r, v) {
      const d = acsOf().data, list = d ? S.tests(d) : [], c = S.tally(list), p = S.pyramid(list), pct = (a, b) => (b ? (a / b) * 100 : 0);
      const meter = (label, a) => (a.total ? `<div class="sm-tall ${a.fail ? 'bad' : 'done'}"><span>${label}</span><b class="num">${a.pass} / ${a.total}</b><i aria-hidden="true"><u style="width:${pct(a.pass, a.total)}%"></u></i></div>` : '');
      const left = matrix(x => `${head('Os testes em resumo', list.length ? `${n1(list.length, 'teste', 'testes')}, ${list.length === 1 ? 'ligado' : 'cada um ligado'} ao critério da spec que ${list.length === 1 ? 'ele prova' : 'prova'}.` : noTests(v))}${oldMatrix(v, x)}${stale(x)}${list.length ? pyramidHtml(list) : ''}${x.acs.length ? proof(x) : ''}${actions(list.length ? go('testes', list.length === 1 ? 'Ver o teste' : `Ver os ${list.length} testes`) : '', go('evidencias', 'Ver as provas por critério'))}`);
      return cols(left, sumHtml(r, v, `${list.length ? `${big([[`${c.pass} de ${c.total}`, `passaram · ${c.fail ? n1(c.fail, 'falhou', 'falharam') : 'nenhum falhou'}`, c.fail ? 'bad' : 'done']])}<div class="sm-talls">${meter('Todos', c)}${p.levels.slice().reverse().map(l => meter(l.name, l)).join('')}${meter('Sem marca', p.none)}</div>` : ''}${result(v, 'Os testes passaram.', 'A run voltou para corrigir o que falhou.')}`));
    },
    verify(r, v) {
      const s = r.state || {}, risk = { high: ['bad', 'Risco alto', 'o PR abre como rascunho'], low: ['good', 'Risco baixo', 'o PR abre normal'] }[s.risk_level];
      const left = matrix(d => { const ver = d.verification, all = Object.values(ver?.results || {}), ok = all.filter(x => x.verdict === 'PASS').length;
        return `${head('O que a Verificação conferiu', ver ? `Resultado de ${esc(when(ver.verifiedAt))}.` : v.state === 'now' ? WHEN_DONE : 'A conferência não ficou gravada nesta run.')}${oldMatrix(v, d)}${ver ? cards([card(ver.verdict === 'FAIL' ? 'bad' : 'done', 'verify', ver.verdict === 'FAIL' ? 'Reprovou' : ver.verdict === 'PASS' ? 'Passou' : null, 'resultado'), all.length ? card(ok === all.length ? 'done' : 'wait', 'check', `${ok} de ${all.length}`, 'provas confirmadas') : '']) : ''}${stale(d)}${d.acs.length ? proof(d) : ''}`; });
      return cols(`${left}${v.past ? '' : risk ? note(risk[0], risk[1], esc(s.risk_reason || 'O motivo não foi gravado.'), `Por isso ${risk[2]}.`) : v.settled === 'ok' ? note('info', 'Risco', 'O risco da mudança não foi gravado.') : ''}${actions(go('evidencias', 'Ver as provas'))}`,
        sumHtml(r, v, result(v, 'Cada critério tem prova, e a run seguiu para o Merge.', 'Faltou prova. A run voltou para os Testes.'), [['Risco', risk && !v.past ? risk[1].replace('Risco ', '') : null]]));
    },
    commit(r, v) {
      const s = r.state || {}, prs = v.past ? v.cur.prs : S.pullRequests(s), word = { OPEN: ['wait', 'aberto, espera você'], MERGED: ['done', 'mesclado'], DECLINED: ['bad', 'recusado'], SUPERSEDED: ['idle', 'substituído'] }, d = acsOf().data;
      const link = p => { const name = `${p.repo ? `${esc(p.repo)} · ` : ''}PR${p.id ? ` #${esc(p.id)}` : ''}`; return /^https?:\/\//.test(p.url || '') ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${name}</a>` : `<b>${name}</b>`; };
      return cols(`${head('O pull request', 'O agente abre o PR e nunca faz o merge.')}${prs.length ? `<ul class="sm-list two">${prs.map(p => { const [tone, text] = word[p.status] || ['idle', 'situação não gravada']; return `<li><div>${link(p)}${p.url ? `<small class="mono">${esc(p.url)}</small>` : ''}</div><span class="sm-st ${tone}"><i aria-hidden="true"></i>${text}</span></li>`; }).join('')}</ul>` : empty(M.prState(r) === 'handed_back' ? 'O ticket voltou para o QA sem mudança de código: não há PR.' : v.past ? 'Nenhum PR ficou gravado como aberto nesta tentativa.' : v.state === 'now' ? 'O link aparece quando o PR abrir.' : 'Nenhum PR gravado nesta run.')}
        ${matrix(x => (x.acs.length ? `${oldMatrix(v, x)}${proof(x)}` : ''))}${actions(go('evidencias', 'Ver as provas'))}`,
      sumHtml(r, v, v.past ? (v.cur.prs.length ? note(v.exit === 0 ? 'good' : 'info', 'Resultado', v.exit === 0 ? 'O PR desta tentativa foi mesclado.' : 'Esta tentativa abriu o PR.') : result(v, '', ''))
        : v.exit === 0 ? note('good', 'Resultado', 'O PR foi mesclado: o código entrou.') : { open: note('wait', 'Esperando você', 'O PR está aberto. O merge é seu.'), declined: note('bad', 'PR recusado', 'O PR foi fechado sem merge. A run fica parada aqui.') }[M.prState(r)] || (v.state === 'now' ? result(v) : ''), [['Critérios provados', d?.acs.length ? `${d.acs.filter(a => a.status === 'PASS').length} de ${d.acs.length}` : null], ['Risco', v.past ? null : { high: 'alto: abriu como rascunho', low: 'baixo' }[s.risk_level]]]));
    },
  };
  const beforeHtml = v => `${head('Como esta etapa funciona', v.state === 'skipped' ? 'A Run Leve pula esta etapa: ela vale para mudança pequena.' : 'Ela ainda não começou. Quando rodar, o que ela recebeu, fez e provou aparece aqui.')}<ol class="sm-steps">${v.how.steps.map((t, i) => `<li><span class="sm-n num">${i + 1}</span><div><b>${t}</b></div></li>`).join('')}</ol>`;
  const TABS = { contexto: contextHtml, conversa: talkHtml, registros: recordsHtml, versoes: versionsHtml, plano: planHtml, mudancas: changesHtml, decisoes: decisionsHtml, achados: findingsHtml, testes: testsHtml, evidencias: evidenceHtml };
  // Dado malformado estraga só a aba dele, não o modal nem a tela de trás.
  function bodyHtml(r, v) {
    if (!v.ran) return beforeHtml(v);
    try { return (TABS[ui.tab] || OVERVIEW[v.node])(r, v); } catch (e) { console.error(e); return note('bad', 'Não deu para mostrar esta aba', esc(e.message)); }
  }

  function footHtml(r, v) {
    const s = r.state || {}, order = S.ORDER, near = (i, dir) => { const n = order[i]; return n ? `<button type="button" class="sm-btn" data-sm="go" data-node="${n}">${dir < 0 ? icon('prev', 14) : ''}${S.LABEL[n]}${dir > 0 ? icon('next', 14) : ''}<kbd>${dir < 0 ? '←' : '→'}</kbd></button>` : ''; };
    const n = s.cost_tracking?.nodes?.[v.node], many = v.work.length > 1, cost = many ? v.cur?.usd : typeof n?.cost_usd === 'number' ? n.cost_usd : v.cur?.usd, ms = many ? v.cur?.ms : typeof n?.duration_ms === 'number' && n.duration_ms > 0 ? n.duration_ms : v.cur?.ms;
    const text = v.by ? `<span>Custo junto com ${S.LABEL[v.by]}</span>` : !v.ran ? `<span>${v.state === 'skipped' ? 'Fora da Run Leve' : 'Ainda não começou'}</span>` : cost == null && ms == null ? `<span>${v.state === 'now' ? 'O custo aparece quando a etapa terminar' : 'Custo sem medição'}</span>`
      : `<span>${many ? 'Custo desta tentativa' : v.covers.length ? `Custo com ${v.covers.map(x => S.LABEL[x]).join(' e ')}` : 'Custo desta etapa'} <b class="num">${[usd(cost) || 'sem medição', dur(ms)].filter(Boolean).join(' · ')}</b></span>`;
    return `${v.ran ? `<button type="button" class="sm-btn" data-sm="tab" data-tab="registros">${icon('lines', 14)}Ver os registros</button><button type="button" class="sm-btn" data-sm="tab" data-tab="conversa">${icon('talk', 14)}Ver a conversa do agente</button>` : ''}<span class="sm-cost">${text}</span><span class="sm-near">${near(v.index - 1, -1)}${near(v.index + 1, 1)}</span>`;
  }

  // ------------------------------------------------------------------ pintura
  const PARTS = ['head', 'fig', 'tabs', 'body', 'foot'];
  // Pede o que a etapa precisa antes de montar o HTML: as contagens das abas saem daqui.
  function fetchFor(r, v) { if (!v.ran) return; docOf(v); if (v.node === 'plan') planOf(r); if (v.node === 'fetch_ticket') versionsOf(r); }
  function build(r) {
    ui.days = daysOf(r.state || {});
    let v = S.view(r, ui.node, ui.picks[ui.node] ?? null);
    fetchFor(r, v);
    const tabs = tabsOf(r, v);
    if (!tabs.some(t => t[0] === ui.tab)) ui.tab = 'visao';
    return { head: headHtml(r, v), fig: figureHtml(r, v), tabs: tabsHtml(tabs), body: bodyHtml(r, v), foot: footHtml(r, v) };
  }
  const FOCUSABLE = 'a, button, select, [tabindex]';
  const focusKey = el => [...['sm', 'fl', 'node', 'tab', 'n', 'id', 'kind', 'keep'].map(k => el.dataset?.[k] || ''), el.getAttribute?.('href') || '', el.getAttribute?.('aria-label') || ''].join('|');
  function paint() {
    const r = run();
    if (!dialog?.open || !r) return;
    const html = build(r), active = document.activeElement;
    for (const part of PARTS) {
      if (html[part] === ui.html[part]) continue;
      const el = dialog.querySelector(`[data-part="${part}"]`), inside = el.contains(active) && active !== el, key = inside ? focusKey(active) : '', id = inside ? active.id : '';
      const keep = [...el.querySelectorAll('[data-keep]')].map(x => [x.dataset.keep, x.scrollTop, x.scrollLeft]), scroll = $('sm-scroll').scrollTop;
      el.innerHTML = ui.html[part] = html[part];
      for (const [k, top, left] of keep) { const x = [...el.querySelectorAll('[data-keep]')].find(y => y.dataset.keep === k); if (x) { x.scrollTop = top; x.scrollLeft = left; } }
      $('sm-scroll').scrollTop = scroll;
      if (inside) (id && $(id) ? $(id) : [...el.querySelectorAll(FOCUSABLE)].find(x => focusKey(x) === key) || $('sm-h'))?.focus({ preventScroll: true });
    }
    $('sm-body').setAttribute('aria-labelledby', `sm-tab-${ui.tab}`);
  }

  // ------------------------------------------------------------------ abrir, trocar e fechar
  function mount() {
    if (dialog) return;
    dialog = document.createElement('dialog');
    dialog.className = 'fl-stage'; dialog.id = 'fl-stage';
    dialog.setAttribute('aria-labelledby', 'sm-h'); dialog.setAttribute('aria-describedby', 'sm-d');
    dialog.innerHTML = '<div class="fl sm"><div id="sm-scroll"><header data-part="head" data-parte="modal-cabecalho"></header><div data-part="fig" data-parte="modal-desenho"></div><div role="tablist" aria-label="Partes da etapa" data-part="tabs" data-parte="modal-abas"></div><div role="tabpanel" id="sm-body" tabindex="-1" data-part="body" data-parte="modal-painel"></div></div><footer data-part="foot" data-parte="modal-rodape"></footer></div>';
    document.body.append(dialog);
    dialog.addEventListener('pointerdown', e => { pressed = e.target; });
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('change', e => { if (e.target.id === 'sm-try') pickTry(Number(e.target.value)); });
    // Na janela e antes de todos: a busca (⌘K) e os atalhos ouvem o documento.
    window.addEventListener('keydown', key, true);
    dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  }
  function open(taskId, node) {
    if (!S.HOW[node]) return;
    mount();
    // As escolhas valem enquanto a run é a mesma e o modal está aberto.
    Object.assign(ui, { taskId, node, from: node, tab: 'visao', picks: {}, html: {} }); ui.more.clear();
    if (!dialog.open) dialog.showModal();
    paint(); $('sm-scroll').scrollTop = 0; $('sm-h')?.focus({ preventScroll: true });
  }
  function close(back = true) {
    if (!dialog?.open) return;
    dialog.close();
    if (back) $('detail').querySelector(`[data-fl="stage"][data-stage="${ui.from}"]`)?.focus({ preventScroll: true });
  }
  function goStage(node, tab = 'visao') {
    if (!node) return;
    Object.assign(ui, { node, tab }); paint(); $('sm-scroll').scrollTop = 0; $('sm-h')?.focus({ preventScroll: true });
  }
  function goTab(tab) {
    const box = $('sm-scroll'), top = box.scrollTop;
    ui.tab = tab; paint();
    // Aba nova começa do início, com o desenho no lugar em que a pessoa deixou.
    const at = $('sm-body').offsetTop - box.offsetTop - 116; // título e abas ficam presos no topo
    box.scrollTop = Math.min(top, Math.max(0, at)); $(`sm-tab-${tab}`)?.focus({ preventScroll: true });
  }
  function pickTry(n) { ui.picks[ui.node] = n; paint(); }

  function onClick(e) {
    // Clique fora: o fundo é o próprio dialog. Selecionar texto e soltar o mouse fora não fecha.
    if (e.target === dialog) { if (pressed === dialog) close(); return; }
    const b = e.target.closest('[data-sm], [data-fl="out"]');
    if (!b) return;
    const d = b.dataset;
    if (d.fl === 'out') {
      const v = S.view(run(), ui.node, ui.picks[ui.node] ?? null), key = `${ui.taskId}|${v.node}-${v.cur.n}`, set = ui.outs.get(key) || new Set();
      if (!set.delete(d.id)) set.add(d.id);
      ui.outs.set(key, set); paint();
    } else if (d.sm === 'close') close();
    else if (d.sm === 'go') goStage(d.node);
    else if (d.sm === 'jump') goStage(d.node, d.tab);
    else if (d.sm === 'tab') goTab(d.tab);
    else if (d.sm === 'try') pickTry(Number(d.n));
    else if (d.sm === 'more') { if (!ui.more.delete(d.id)) ui.more.add(d.id); paint(); } else if (d.sm === 'retry') retry(d.kind);
  }
  // Com o modal aberto, nenhuma tecla chega à tela de trás.
  function key(e) {
    if (!dialog?.open) return false;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); close(); return true; }
    if (e.metaKey || e.ctrlKey || e.altKey) { if (e.key.toLowerCase() === 'k') e.preventDefault(); return true; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return true;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key], tab = /^[1-9]$/.test(e.key) ? [...dialog.querySelectorAll('[role="tab"]')][Number(e.key) - 1] : null;
    if (step) { e.preventDefault(); goStage(S.ORDER[S.ORDER.indexOf(ui.node) + step]); } else if (tab) { e.preventDefault(); goTab(tab.dataset.tab); }
    return true;
  }

  window.FlowStage = { open, close, paint, key, isOpen: () => !!dialog?.open, taskId: () => ui.taskId, attach: hooks => { ui.hooks = hooks; } };
})();
