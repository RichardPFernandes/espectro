// flow-term.js — terminal da tela Run (flow.js, PRISMA_RUN_FLOW), sem DOM: transforma a transcrição
// da etapa (scripts/lib/transcript-writer.js) ou o log do ticket em linhas com tipo, para a tela dar
// cor e peso. Só resume e esconde: nenhuma linha é inventada, e o que foi resumido diz quanto falta.
// Script clássico (window.FlowTerm) e módulo CommonJS (flow-term.test.js).
(root => {
  'use strict';
  const OUT_MAX = 160, OUT_HEAD = 40, KEY_MAX = 3, LINE_MAX = 400, LINES_MAX = 600, RAW_MAX = 2000;
  // eslint-disable-next-line no-control-regex
  const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
  const cut = (s, n = LINE_MAX) => (s.length > n ? `${s.slice(0, n)}…` : s);
  const clean = s => String(s ?? '').replace(ANSI, '').replace(/\r/g, '').trimEnd();
  // Linha gigante (log sem limite) é cortada antes de qualquer regex.
  const splitLines = s => clean(s).split('\n').map(l => cut(l, RAW_MAX).trimEnd());

  // Saída de comando: npm, node --test, vitest, jest, maven, compilador.
  // `grep -n` põe "140:" ou "arquivo:140:" na frente. No Maven, ajuda e stack trace também vêm com [ERROR].
  const GREP = /^(?:[\w./-]+:)?\d+[:-]\s*/;
  const MAVEN_HELP = /^\[ERROR\]\s*(?:$|at |\.\.\. \d+ more|\[Help \d|-> \[Help|To see the full stack|Re-run Maven|For more information|After correcting|mvn |Please refer to|See )/;
  function kindOf(text) {
    const t = text.trim().replace(GREP, '');
    if (!t) return text.trim() ? 'dim' : 'blank';
    if (MAVEN_HELP.test(t)) return 'dim';
    if (/^\$ /.test(t)) return 'cmd';
    // Resumo com zero falha não é erro: "Tests run: 12, Failures: 0, Errors: 0", "# fail 0", "0 failed".
    const failed = /(?:Failures|Errors):\s*[1-9]|^(?:# |ℹ )?fail\s+[1-9]|\b[1-9]\d* (?:failed|failing)\b/.test(t);
    if (failed || /^(?:✗|✕|✖|×|not ok\b|FAIL\b|\[ERROR\]|ERROR\b|Error:|npm (?:ERR!|error)|fatal:|Exit code [1-9])|BUILD FAILURE|^\S*(?:Exception|Error)(?::|$)|\berror TS\d+/.test(t)) return 'err';
    if (/^(?:✓|✔|√|ok \d+|PASS\b)/.test(t)) return 'ok';
    if (/BUILD SUCCESS|Tests run:|^(?:# |ℹ )?(?:tests|pass|fail) \d+|\b\d+ (?:passing|passed)\b/.test(t)) return 'sum';
    if (/^(?:⚠|\[WARN(?:ING)?\]|WARN(?:ING)?\b|npm warn)/i.test(t)) return 'warn';
    return 'dim';
  }
  // Texto do agente (Markdown): título, item, tabela e bloco de código, sem os sinais. `fence` atravessa linhas.
  function proseLines(text, at) {
    const out = [];
    let fence = false;
    for (const line of splitLines(text)) {
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence) { out.push({ k: kindOf(line) === 'blank' ? 'blank' : 'code', t: line, at }); continue; }
      if (!line.trim()) { out.push({ k: 'blank', t: '', at }); continue; }
      const head = /^\s*#{1,6}\s+(.*)$/.exec(line), item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (/^[\s|:-]+$/.test(line) && line.includes('--')) continue;
      if (head) out.push({ k: 'head', t: head[1], at });
      else if (item) out.push({ k: 'item', t: item[2], at, in: Math.min(3, item[1].length >> 1) });
      else if (/^\s*\|.*\|\s*$/.test(line)) out.push({ k: 'item', t: line.trim().slice(1, -1).split('|').map(c => c.trim()).filter(Boolean).join(' · '), at });
      else out.push({ k: 'say', t: line.trim(), at });
    }
    return out;
  }

  // Caminho sem a pasta da máquina: os últimos 4 trechos bastam para reconhecer o arquivo.
  function shortPath(p) {
    const parts = String(p || '').split('/').filter(Boolean);
    return parts.length > 4 ? `…/${parts.slice(-4).join('/')}` : String(p || '');
  }
  // Linhas de verdade por trás de uma linha da tela: resumo (n) e repetição (times) contam todas.
  const realCount = lines => lines.reduce((a, l) => a + (l.n || l.times || 1), 0);
  const lineCount = s => (s ? String(s).replace(/\n$/, '').split('\n').length : 0);
  // O JSON da ferramenta é cortado em 20 mil caracteres: sem parse, pega só o campo pedido.
  function inputOf(json) {
    try { return { input: JSON.parse(json) || {}, whole: true }; } catch { /* cortado */ }
    const pick = k => { const m = new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)`).exec(json); try { return m ? JSON.parse(`"${m[1]}"`) : undefined; } catch { return undefined; } };
    return { input: Object.fromEntries(['command', 'description', 'file_path', 'path', 'pattern', 'skill'].map(k => [k, pick(k)])), whole: false };
  }
  // Comando sem o `cd` do começo e com caminho longo encurtado; o original aparece ao abrir a linha.
  const CD = /^\s*cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;|\n)\s*/;
  function shortCommand(command) {
    let c = cut(clean(command), RAW_MAX);
    for (let n = 0; n < 3 && CD.test(c); n++) c = c.replace(CD, '');
    return (c.split('\n').find(l => l.trim()) || '').trim().replace(/(?:\/[\w.@-]+){5,}/g, shortPath);
  }
  // Comando que só lê: um erro dentro do texto lido não é falha dele.
  const READS = /^(?:grep|rg|cat|head|tail|sed -n|less|ls|find|wc|awk|jq|git (?:log|show|diff|status|blame|grep))\b/;
  function toolLine(name, json, at) {
    const { input: i, whole } = inputOf(json), file = shortPath(i.file_path || i.notebook_path || i.path);
    if (name === 'Bash') {
      const cmd = shortCommand(i.command), title = clean(i.description).split('\n')[0];
      return { k: 'cmd', t: cut(title || cmd), cmd: title ? cut(cmd) : '', full: cut(clean(i.command), RAW_MAX), reads: READS.test(cmd), at };
    }
    if (name === 'Edit' || name === 'MultiEdit') {
      const edits = Array.isArray(i.edits) ? i.edits : [i];
      const sum = f => edits.reduce((a, e) => a + lineCount(e?.[f]), 0);
      return { k: 'edit', t: file, note: whole ? `+${sum('new_string')} −${sum('old_string')}` : '', at };
    }
    if (name === 'Write') return { k: 'edit', t: file, note: whole ? `${lineCount(i.content)} linhas` : '', verb: 'escreveu', at };
    if (name === 'Read') return { k: 'read', t: file, at };
    if (name === 'Grep' || name === 'Glob') return { k: 'read', t: `busca ${cut(String(i.pattern || ''), 120)}${file ? ` em ${file}` : ''}`, at };
    if (name === 'TodoWrite') return null;
    return { k: 'tool', t: `${name}${i.description || i.skill ? `: ${cut(String(i.description || i.skill), 160)}` : ''}`, at };
  }
  // Saída longa: começo e fim, com a conta do meio. Linha de falha do meio não some.
  function outputLines(all) {
    const lines = fold(all);
    if (lines.length <= OUT_MAX) return lines;
    const tail = OUT_MAX - OUT_HEAD, mid = lines.slice(OUT_HEAD, -tail), errs = mid.filter(l => l.k === 'err').slice(0, 20);
    const hidden = realCount(mid.filter(l => !errs.includes(l)));
    return [...lines.slice(0, OUT_HEAD), ...errs, { k: 'more', t: `mais ${hidden} linhas`, n: hidden, out: true }, ...lines.slice(-tail)];
  }
  // Contagem do último resumo de testes da saída: Maven, node --test, vitest e jest. null = não é teste.
  function testsOf(lines) {
    let found = null, tap = null;
    for (const { t } of lines) {
      const mvn = /Tests run: *(\d+), *Failures: *(\d+), *Errors: *(\d+)(?:, *Skipped: *(\d+))?/.exec(t);
      if (mvn) { found = { total: +mvn[1] - +(mvn[4] || 0), fail: +mvn[2] + +mvn[3] }; continue; }
      const node = /^(?:# |ℹ )(pass|fail) (\d+)$/.exec(t.trim());
      if (node) { tap = { ...tap, [node[1]]: +node[2] }; if (tap.pass != null && tap.fail != null) found = { total: tap.pass + tap.fail, fail: tap.fail }; continue; }
      const pass = /\b(\d+) pass(?:ed|ing)\b/.exec(t), fail = /\b(\d+) fail(?:ed|ing)\b/.exec(t);
      if (pass || (fail && /tests?\b/i.test(t))) found = { total: +(pass?.[1] || 0) + +(fail?.[1] || 0), fail: +(fail?.[1] || 0) };
    }
    return found;
  }
  // Guarda a saída no comando: fechada na tela, com o resumo na linha e as falhas à vista.
  function closeCommand(line, text, error) {
    const all = splitLines(text).filter(l => l.trim()).map(t => ({ k: kindOf(t), t: cut(t), out: true }));
    const code = /^Exit code (\d+)$/.exec(all[0]?.t || '')?.[1], tests = line.reads ? null : testsOf(all);
    // grep sem resultado sai com 1 e não é falha.
    const none = error && line.reads && all.length === 1 && code === '1';
    line.failed = (error && !none) || (!line.reads && (tests?.fail > 0 || all.some(l => /BUILD FAILURE|COMPILATION ERROR/.test(l.t))));
    line.lines = outputLines(all);
    line.count = all.length;
    line.sum = none ? 'nada encontrado' : tests ? (tests.fail ? `${tests.fail} de ${tests.total} falharam` : `${tests.total} passaram`)
      : line.failed ? (code ? `falhou, código ${code}` : 'falhou') : all.length ? `${all.length} linha${all.length === 1 ? '' : 's'}` : 'sem saída';
    line.good = !line.failed && !!tests;
    if (!line.failed) return;
    const rest = all.filter(l => !/^Exit code \d+$/.test(l.t)), errs = rest.filter(l => l.k === 'err');
    // O que o resumo da linha já diz não se repete, a não ser que seja só isso.
    const told = errs.filter(l => !/BUILD FAILURE|Tests run:|Failed to execute goal/.test(l.t)), best = told.length ? told : errs;
    const seen = new Set(), keys = (best.length ? best : rest).filter(l => !seen.has(l.t) && seen.add(l.t));
    line.keys = keys.slice(0, errs.length ? KEY_MAX : 2).map(l => ({ ...l, k: 'err', t: l.t.replace(/^\[ERROR\]\s*/, '') }));
    if (errs.length && keys.length > KEY_MAX) line.keys.push({ k: 'more', t: `mais ${keys.length - KEY_MAX} linhas de erro`, out: true });
  }

  // Repetição vira uma linha: testes que passaram, leituras seguidas e linha igual à anterior.
  const FOLDS = { ok: [6, n => `mais ${n} passaram`], read: [2, n => `mais ${n} leituras`] };
  function fold(lines) {
    const out = [];
    for (let i = 0; i < lines.length;) {
      let j = i + 1;
      while (j < lines.length && lines[j].k === lines[i].k) j++;
      const run = lines.slice(i, j), rule = FOLDS[run[0].k];
      if (rule && run.length > rule[0] + 1) out.push(...run.slice(0, rule[0]), { k: 'more', t: rule[1](run.length - rule[0]), n: run.length - rule[0], at: run.at(-1).at, out: run[0].out });
      else for (const l of run) {
        const last = out.at(-1);
        if (l.k === 'blank' && (!last || last.k === 'blank')) continue;
        if (last && !['blank', 'cmd'].includes(l.k) && last.k === l.k && last.t === l.t && last.note === l.note) last.times = (last.times || 1) + 1; else out.push({ ...l });
      }
      i = j;
    }
    return out;
  }
  function limit(lines) {
    if (lines.length <= LINES_MAX) return lines;
    const n = realCount(lines.slice(0, -LINES_MAX).filter(l => l.k !== 'blank'));
    return [{ k: 'more', t: `${n} linhas antes destas`, n }, ...lines.slice(-LINES_MAX)];
  }

  // Mesma leitura de scripts/lib/usage-limit.js: a frase abre a mensagem.
  const LIMIT = /^(?:You['’]ve hit your (?:\S+ )?limit\b|(?:Claude )?(?:AI )?(?:session|weekly|5-hour|usage) limit reached\b)/i;
  // Transcrição de uma etapa. O pedido inicial (user) e o raciocínio ficam em "Detalhe completo".
  function fromTranscript(doc) {
    const out = [], pending = new Map();
    let id = 0;
    for (const m of Array.isArray(doc?.conversation) ? doc.conversation : []) {
      if (!m) continue;
      const text = String(m.content ?? ''), at = m.timestamp || null, src = m.source || 'main';
      if (m.role === 'assistant' && LIMIT.test(text)) { out.push({ k: 'warn', t: `O limite de uso acabou e a etapa parou. ${cut(clean(text).split('\n')[0], 200)}`, at, limit: true }); continue; }
      if (m.apiError) { out.push(...splitLines(text).filter(Boolean).map(t => ({ k: 'err', t: cut(t), at }))); continue; }
      const use = /^\[tool_use ([^\]]+)\] ([\s\S]*)$/.exec(text), result = /^\[tool_result( ERRO)?\] ?([\s\S]*)$/.exec(text);
      if (m.role === 'assistant' && use) {
        const line = toolLine(use[1], use[2], at);
        if (!pending.has(src)) pending.set(src, []);
        pending.get(src).push(line);
        if (!line) continue;
        line.id = ++id;
        if (src !== 'main') line.sub = true;
        out.push(line);
      } else if (m.role === 'tool' && result) {
        // Os resultados voltam na ordem dos pedidos. De outra ferramenta só o erro interessa, em uma linha.
        const line = (pending.get(src) || []).shift();
        if (line?.k === 'cmd') closeCommand(line, result[2], !!result[1]);
        else if (result[1]) out.push({ k: 'err', t: cut(clean(result[2]).replace(/<\/?tool_use_error>/g, '').split('\n')[0], 200), at, out: true });
      } else if (m.role === 'assistant' && !text.startsWith('[thinking]')) out.push({ k: 'blank', t: '', at }, ...proseLines(text, at));
      else if (m.role === 'system' && text.startsWith('[saída do processo]')) out.push(...outputLines(splitLines(text.slice(20)).filter(l => l.trim()).map(t => ({ k: kindOf(t), t: cut(t), at, out: true }))));
    }
    return limit(fold(out));
  }

  const LOG = /^(\S+)\s+\[(\w+)\]\s?([\s\S]*)$/;
  // Log do ticket: início e fim de etapa ([watcher]) e o resumo final de cada agente em Markdown.
  function fromLog(raw, label = n => n) {
    const out = [];
    let text = [], at = null;
    const flush = () => { if (text.length) out.push(...proseLines(text.join('\n'), at)); text = []; };
    for (const full of raw) {
      // O JSON da etapa vem inteiro numa linha: só ele escapa do corte, e o texto dele é cortado depois.
      const line = full.includes('] {"type":"result"') ? full : cut(full, RAW_MAX);
      const m = LOG.exec(line);
      if (!m) { text.push(line); continue; }
      if (m[2] !== 'watcher') {
        // WATCHER_CLI_RESULT_JSON=on: a saída da etapa chega como um JSON só, com o texto em `result`.
        if (/^\{"type":"result"/.test(m[3])) {
          let r = null;
          try { r = JSON.parse(m[3]); } catch { /* linha cortada */ }
          if (typeof r?.result === 'string') { flush(); out.push(...proseLines(r.result, m[1])); continue; }
        }
        at = m[1]; text.push(m[3]); continue;
      }
      flush();
      const start = /^iniciando nós?:? (.+)$/.exec(m[3]), end = /^nós? "?([\w, ]+?)"? finalizados? \(code=(\w+)\)/.exec(m[3]);
      const names = s => s.split(',').map(n => label(n.trim())).join(', ');
      if (start) out.push({ k: 'blank', t: '', at: m[1] }, { k: 'step', t: names(start[1]), note: 'começou', at: m[1] });
      else if (end) out.push({ k: /^[1-9]/.test(end[2]) ? 'warn' : 'ok', end: true, t: `${names(end[1])} terminou${/^[1-9]/.test(end[2]) ? ` com erro (código ${end[2]})` : ''}`, at: m[1] });
      else out.push({ k: 'dim', t: m[3], at: m[1] });
    }
    flush();
    return limit(fold(out));
  }

  // Tentativa que caiu antes de trabalhar (limite da conta, por exemplo): quase sem mensagens e sem texto do modelo.
  const isEmpty = t => t.status === 'failed' && Number.isInteger(t.messages) && t.messages <= 6 && !(t.tokenUsage?.output_tokens > 0);
  // Etapas com transcrição, na ordem do grafo. `last` é a última que trabalhou; sem nenhuma, a última.
  function steps(state, order) {
    const by = new Map();
    for (const t of Array.isArray(state?.transcripts) ? state.transcripts : []) {
      if (!t || !order.includes(t.nodeId) || !Number.isInteger(t.attempt)) continue;
      if (!by.has(t.nodeId)) by.set(t.nodeId, []);
      by.get(t.nodeId).push(t);
    }
    return order.filter(n => by.has(n)).map(node => {
      const list = by.get(node).sort((a, b) => a.attempt - b.attempt), work = list.filter(t => !isEmpty(t)), last = work.at(-1) || list.at(-1);
      return { node, attempts: list.map(t => t.attempt), empty: list.filter(isEmpty).map(t => t.attempt), last: last.attempt, finishedAt: last.finishedAt || null };
    });
  }

  // Sinal de cada tipo, como no canvas. `esc` é o escape da página; negrito e código só depois dele.
  const MARK = { cmd: '$', ok: '✓', err: '✗', warn: '!', edit: '±', read: '·', tool: '▸', step: '▸', item: '•', live: '▸' };
  const inline = s => s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  // Comando: título, comando curto e resumo numa linha; a saída só entra no HTML aberta (`open`, por id).
  function commandHtml(l, esc, hour, open) {
    const when = hour(l.at), isOpen = open.has(String(l.id)), body = [{ k: 'code', t: l.full, out: true }, ...(l.lines || [])];
    const tone = l.failed ? 'bad' : l.good ? 'good' : '';
    return `<button type="button" class="t-cmd${l.sub ? ' sub' : ''}" data-fl="out" data-id="${esc(l.id)}" aria-expanded="${isOpen}"${when ? ` title="${esc(when)}"` : ''}><i aria-hidden="true">$</i><span>${esc(l.t)}</span><code>${esc(l.cmd || '')}</code><small class="${tone}">${l.lines ? esc(l.sum) : 'sem resultado gravado'}</small></button>${
      isOpen ? `<span class="t-out">${html(body, esc, hour)}</span>` : l.keys ? html(l.keys, esc, hour) : ''}`;
  }
  function html(lines, esc, hour = () => '', open = new Set()) {
    return lines.map(l => {
      if (l.k === 'cmd') return commandHtml(l, esc, hour, open);
      if (l.k === 'blank') return '<span class="t-blank"></span>';
      const md = ['head', 'item', 'say'].includes(l.k), body = md ? inline(esc(l.t)) : esc(['ok', 'err'].includes(l.k) ? l.t.replace(/^\s*[✓✔√✗✕✖×]\s*/, '') : l.t);
      const note = [l.note, l.times ? `${l.times} vezes` : ''].filter(Boolean).join(' · '), when = hour(l.at);
      return `<span class="t-${l.k}${l.out ? ' out' : ''}${l.sub ? ' sub' : ''}${l.end ? ' end' : ''}${l.in ? ` in${l.in}` : ''}"${when ? ` title="${esc(when)}"` : ''}><i aria-hidden="true">${MARK[l.k] || (l.k === 'more' ? '…' : '')}</i><span>${body}${note ? ` <small>${esc(note)}</small>` : ''}${l.k === 'step' && when ? ` <small>${esc(when)}</small>` : ''}</span></span>`;
    }).join('');
  }

  const api = { kindOf, shortCommand, proseLines, fromTranscript, fromLog, fold, steps, html, shortPath };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FlowTerm = api;
})(typeof window !== 'undefined' ? window : globalThis);
