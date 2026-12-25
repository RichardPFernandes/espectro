// Runs de exemplo do modal das etapas, gravadas em disco no formato real: as transcrições passam pelo
// mesmo conversor e gravador do watcher (scripts/lib/transcript-writer.js). Usado por flow-stage.test.js e
// run-flow-api.test.js. Para abrir no navegador: node scripts/lib/flow-stage-fixture.js <pasta vazia>
const fs = require('node:fs');
const path = require('node:path');
const { conversationFromClaudeJsonl, writeTranscriptSync } = require('./transcript-writer');
const planScorer = require('./plan-scorer');

const SPEC = `# Filtro de pedidos por status

## Critérios de Aceite
- [ ] AC-01: Filtrar a lista de pedidos por um status
- [ ] AC-02: Combinar status e período na mesma busca
- [ ] AC-03: Manter o filtro na URL ao recarregar a página

## Restrições
- Não alterar o contrato do endpoint de clientes
`;
// Critério como a empresa escreve: título e Dado/Quando/Então na mesma linha.
const LONG_SPEC = `# Conferir o IMEI na recuperação de cadastro

## Critérios de Aceite
${['Título agrupado com IMEI duplicado mostra aviso', 'Título sem IMEI segue sem aviso', 'Aviso some depois da correção', 'Relatório lista os títulos corrigidos'].map((t, i) => `- [ ] AC-0${i + 1}: ${t} - Dado que o operador abriu a recuperação de cadastro de um título agrupado com mais de um aparelho e que o sistema já consultou o cadastro externo - Quando ele confirmar os dados do primeiro aparelho e o IMEI informado for igual ao de outro item do mesmo título - Então a tela deve mostrar o aviso ao lado do campo e manter o botão de salvar desligado até a correção`).join('\n')}
`;
const PLAN = `# Plano

## Plano de execução
1. Filtro por status na busca
   - Aceitar o status na busca de pedidos e conferir contra a lista do backend.
   - Arquivo: src/orders/filter.ts
   - Critérios: AC-01
   - Verificação: node --test src/orders/filter.test.ts
2. Período no filtro
   - Somar data inicial e final ao filtro; status e período valem juntos.
   - Arquivo: src/orders/period.ts
   - Critérios: AC-02
   - Verificação: buscar com os dois campos deve retornar só os pedidos do período
3. Filtro guardado na URL
   - Ler e gravar status e período na URL, para o link abrir com o mesmo filtro.
   - Arquivos: src/orders/url-state.ts, src/orders/OrdersList.tsx
   - Critérios: AC-03
   - Verificação: recarregar a página deve manter o filtro
`;

// base: minuto zero da run. Todo horário sai dele, para os testes não dependerem do relógio.
function writeRuns(repo, base = Date.now() - 95 * 60000) {
  const at = (m, s = 0) => new Date(base + m * 60000 + s * 1000).toISOString();
  const runs = path.join(repo, 'memory', 'runs'), spec = path.join(repo, 'memory', 'spec');
  fs.mkdirSync(spec, { recursive: true });
  const json = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));
  const wt = f => `/home/dev/repo/.claude/worktrees/4300/${f}`;
  function save(id, state, files = {}) {
    const dir = path.join(runs, id);
    fs.mkdirSync(dir, { recursive: true });
    json(path.join(dir, 'state.json'), { task_id: id, title: 'Filtro de pedidos por status', updated_at: at(90), started_at: at(0), state_version: 3, ...state });
    for (const [f, text] of Object.entries(files)) typeof text === 'string' ? fs.writeFileSync(path.join(dir, f), text) : json(path.join(dir, f), text);
    return dir;
  }
  // Uma sessão do Claude Code: [papel ou ferramenta, conteúdo, resultado, erro].
  function session(dir, id, node, from, to, turns, { status = 'success', usage = null, model = 'claude-sonnet-5-6', ...meta } = {}) {
    const lines = [], step = (to - from) * 60000 / (turns.length + 1);
    turns.forEach(([who, body, result, isError], i) => {
      const timestamp = new Date(Date.parse(at(from)) + step * (i + 1)).toISOString();
      if (who === 'user' || who === 'assistant') return lines.push({ type: who, timestamp, message: { role: who, content: [{ type: 'text', text: body }] }, isApiErrorMessage: isError });
      lines.push({ type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'tool_use', id: `t${i}`, name: who, input: body }] } });
      return lines.push({ type: 'user', timestamp, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: result, is_error: isError }] } });
    });
    const { conversation, apiError } = conversationFromClaudeJsonl([{ content: lines.map(l => JSON.stringify(l)).join('\n'), source: 'main' }]);
    writeTranscriptSync(id, node, null, conversation, { model, startedAt: at(from), finishedAt: at(to), tokenUsage: usage, status, agent: 'claude', apiError, ...meta }, { taskDir: dir });
  }
  const use = (input, output, cache, usd) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: cache, cache_creation_input_tokens: 0, cost_usd: usd });
  const ev = (type, node, m, detail) => ({ type, node, ts: at(m), ...(detail ? { detail } : {}) });
  const cost = (usd, min, extra = {}) => ({ cost_usd: usd, duration_ms: min * 60000, models: ['claude-sonnet-5-6'], ...extra });

  fs.writeFileSync(path.join(spec, '4300-spec.md'), SPEC);
  for (const id of ['4301', '4302', '4303', '4304']) fs.writeFileSync(path.join(spec, `${id}-spec.md`), SPEC);
  json(path.join(spec, '4300-spec-changelog.json'), { spec_id: '4300', versions: [
    { version: 1, created_at: at(-60), created_by: 'claude', approved_by: 'human', reason: 'initial', diff_summary: null, run_id: '4300-filtro', fingerprint: { acs: { 'AC-01': 'a', 'AC-02': 'b' }, removed: [] } },
    { version: 2, created_at: at(-20), created_by: 'claude', approved_by: 'human', reason: 'O filtro precisa continuar ao recarregar', diff_summary: 'AC-03 novo; AC-02 mudou', run_id: '4300-filtro', fingerprint: { acs: { 'AC-01': 'a', 'AC-02': 'c', 'AC-03': 'd' }, removed: [] } },
  ] });

  const score = planScorer.scorePlan(PLAN, SPEC, {});
  const items = note => Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, i === 7 ? { result: 'N/A', note: 'a API não muda' } : { result: 'PASS', note: note[i] || '' }]));
  const review = {
    verdict: 'PASS', failure_origin: null, reviewed_at: at(55), round: 2, findings: [],
    spec_compliance: { verdict: 'PASS', acs: { 'AC-01': { result: 'PASS', evidence: 'src/orders/filter.ts:23' }, 'AC-02': { result: 'PASS', evidence: 'src/orders/period.ts:14' }, 'AC-03': { result: 'PASS', evidence: 'src/orders/url-state.ts:1' } },
      checks: { restricoes: { result: 'PASS' }, escopo: { result: 'PASS' } } },
    engineering: { verdict: 'PASS', items: items(['nenhuma chave ou senha nas mudanças', 'só arquivos de pedidos', '', 'filter.test.ts passou', 'status desconhecido mostra todos']) },
    decision_reviews: [{ index: 0, verdict: 'CONFIRMED', note: 'não muda o que a spec pede' }],
    history: [{ round: 1, verdict: 'FAIL', failure_origin: 'spec_compliance', reviewed_at: at(32) }, { round: 2, verdict: 'PASS', failure_origin: null, reviewed_at: at(55) }],
  };
  // Verificação rodando. A Spec rodou na sessão do Plano, a 1ª Revisão reprovou e a 2ª caiu sem trabalhar.
  const main = save('4300-filtro', {
    status: 'running', node: 'verify', node_started_at: at(84), history: ['fetch_ticket', 'plan', 'implement', 'review', 'implement', 'review', 'test'], retries: { review: 1 }, spec: { version: 2 },
    planScore: score.score, planScoreThreshold: score.threshold, planSignature: planScorer.planSignature(PLAN), planFeedback: [], planAttempts: 0,
    events: [ev('node_start', 'fetch_ticket', 1), ev('node_end', 'fetch_ticket', 4), ev('node_start', 'plan', 4), ev('node_end', 'plan', 9), ev('node_start', 'implement', 10), ev('node_end', 'implement', 26), ev('node_start', 'review', 27), ev('node_end', 'review', 33, 'reprovado (spec_compliance)'),
      ev('node_start', 'implement', 34), ev('node_end', 'implement', 42), ev('node_start', 'review', 43), ev('error', 'review', 44, 'limite de uso da conta'), ev('node_start', 'review', 49), ev('node_end', 'review', 56, 'aprovado'), ev('node_start', 'test', 57), ev('node_end', 'test', 83), ev('node_start', 'verify', 84)],
    agent_log: [{ agent: 'claude', nodes: ['fetch_ticket', 'plan'], at: at(9), note: 'Plano em 3 passos. O status vem da lista do backend.' }, { agent: 'claude', nodes: ['review'], at: at(33), note: 'Reprovado: status desconhecido quebra a tela (AC-01).' }, { agent: 'claude', nodes: ['implement'], at: at(42), note: 'Status desconhecido agora mostra todos os pedidos.' }],
    technical_decisions: [{ type: 'TECHNICAL_DECISION', description: 'Guardar o filtro na URL com URLSearchParams', rationale: 'O navegador já faz isso; não precisa de biblioteca', timestamp: at(20) }, { type: 'SPEC_CLARIFICATION', description: 'O período inclui o último dia inteiro', rationale: 'A spec não dizia; o relatório atual já inclui', timestamp: at(22), ac: 'AC-02' }],
    review_results: review,
    cost_tracking: { totals: { cost_usd: 3.76, duration_ms: 71 * 60000 }, nodes: { plan: cost(0.42, 8, { also_covers: ['fetch_ticket'] }), implement: cost(1.9, 24), review: cost(0.58, 13), test: cost(0.86, 26) } },
  }, { 'plan.md': PLAN, 'acceptance-evidence.json': {
    generated_at: at(82), validity: { status: 'VALID' },
    coverage: {
      'AC-01': { status: 'PASS', evidence: [{ type: 'automated-test', test: 'filtra por "enviado"', description: 'filtra por "enviado"', artifact: 'reports/junit/orders.xml', result: 'PASS' }, { type: 'integration-test', test: 'GET /orders?status=enviado devolve só os enviados', artifact: 'reports/junit/api.xml', result: 'PASS' }, { type: 'regression-test', test: 'status desconhecido mostra todos os pedidos', artifact: 'reports/junit/orders.xml', result: 'PASS' }] },
      'AC-02': { status: 'PASS', evidence: [{ type: 'integration-test', test: 'GET /orders?status=enviado devolve só os enviados', artifact: 'reports/junit/api.xml', result: 'PASS' }, { type: 'automated-test', test: 'soma status e período', artifact: 'reports/junit/orders.xml', result: 'PASS' }] },
      'AC-03': { status: 'NOT_AUTOMATED', justification: 'Recarregar a página foi conferido à mão.', evidence: [{ type: 'manual', description: 'Recarregar a lista com ?status=enviado', artifact: `${wt('reports/tela.png')}`, result: 'NOT_AUTOMATED' }] },
    },
  } });
  const read = (f, text) => ['Read', { file_path: wt(f) }, text];
  session(main, '4300-filtro', 'plan', 1, 9, [
    ['user', '# /plan 4300-filtro\n\nLeia o ticket, escreva a spec e o plano.'], read('src/orders/filter.ts', 'export function filter() {}'), read('src/orders/api.ts', 'export const api = 1;'),
    ['Write', { file_path: wt('memory/runs/4300-filtro/plan.md'), content: PLAN }, 'File created'], ['assistant', 'Plano escrito em 3 passos.'],
  ], { usage: use(41000, 5200, 120000, 0.42), alsoCovers: ['fetch_ticket'] });
  session(main, '4300-filtro', 'implement', 10, 26, [
    ['user', '# /implement 4300-filtro\n\nSiga o plano.'], read('memory/runs/4300-filtro/plan.md', PLAN), read('src/orders/filter.ts', 'export function filter() {}'),
    ['Edit', { file_path: wt('src/orders/filter.ts'), old_string: 'export function filter() {}\n', new_string: 'export function filter(status) {\n  return { status };\n}\n' }, 'The file has been updated'],
    ['Write', { file_path: wt('src/orders/period.ts'), content: 'export const period = (from, to) => ({ from, to });\n' }, 'File created'],
    // Acima de 20 mil caracteres a gravação corta o pedido: não dá para contar as linhas.
    ['Write', { file_path: wt('src/orders/fixtures.ts'), content: `export const rows = [\n${'  { id: 1, status: "enviado" },\n'.repeat(900)}];\n` }, 'File created'],
    ['Edit', { file_path: wt('src/orders/gone.ts'), old_string: 'a', new_string: 'b' }, 'String to replace not found', true],
    ['Bash', { command: 'npm test -- orders', description: 'Rodar os testes de pedidos' }, `# tests 12\n# pass 12\n${'linha de log\n'.repeat(2500)}`], ['assistant', 'Filtro pronto.'],
  ], { usage: use(90000, 12000, 610000, 1.3) });
  session(main, '4300-filtro', 'review', 27, 33, [['user', '# /review 4300-filtro'], read('src/orders/filter.ts', 'x'), ['assistant', 'Reprovado: status desconhecido quebra a tela.']], { usage: use(22000, 2100, 60000, 0.36) });
  session(main, '4300-filtro', 'implement', 34, 42, [
    ['user', '# /implement 4300-filtro\n\nCorrija os achados da Revisão.'],
    ['Edit', { file_path: wt('src/orders/filter.ts'), old_string: '  return { status };\n', new_string: '  if (!KNOWN.includes(status)) return {};\n  return { status };\n' }, 'The file has been updated'], ['assistant', 'Corrigido.'],
  ], { usage: use(30000, 3000, 200000, 0.6) });
  session(main, '4300-filtro', 'review', 43, 44, [['user', '# /review 4300-filtro'], ['assistant', "You've hit your usage limit", null, true]], { status: 'failed', usage: use(0, 0, 0, 0), model: '<synthetic>' });
  session(main, '4300-filtro', 'review', 49, 56, [['user', '# /review 4300-filtro'], read('src/orders/filter.ts', 'x'), read('src/orders/url-state.ts', 'x'), ['assistant', 'Aprovado.']], { usage: use(19000, 1700, 52000, 0.22) });
  session(main, '4300-filtro', 'test', 57, 83, [
    ['user', '# /test 4300-filtro'], read('src/orders/filter.ts', 'x'), read('src/orders/period.ts', 'x'),
    ['Write', { file_path: wt('src/orders/filter.test.ts'), content: 'test("filtra por enviado", () => {});\n' }, 'File created'],
    ['Bash', { command: 'npm test', description: 'Rodar todos os testes' }, '# tests 4\n# pass 4\n# fail 0'], ['assistant', 'Os testes passaram.'],
  ], { usage: use(71000, 8200, 210000, 0.86) });

  // Plano abaixo da nota: a run parou e espera.
  save('4301-plano-fraco', { status: 'plan-escalation', node: 'implement', history: ['fetch_ticket', 'plan'], events: [ev('node_start', 'plan', 1), ev('plan_escalation', 'plan', 9, 'score 40/60 após 2 re-plans')], planScore: 40, planScoreThreshold: 60, planSignature: 'outro', planFeedback: ['Passo 2 sem arquivo'], planAttempts: 1 }, { 'plan.md': PLAN });
  // Run Leve com o PR aberto.
  save('4302-leve', { status: 'committed', node: 'commit', light: { started_at: at(0) }, history: ['fetch_ticket', 'implement', 'test', 'verify', 'commit'], events: [ev('node_end', 'commit', 80)], risk_level: 'low', risk_reason: 'muda só a tela de pedidos', pull_request: { app: { url: 'https://bitbucket.org/time/app/pull-requests/77', id: 77, status: 'OPEN' } } });
  // Acabou de começar: nenhuma sessão gravada.
  save('4303-comecou', { status: 'running', node: 'fetch_ticket', node_started_at: at(89), history: [], events: [ev('node_start', 'fetch_ticket', 89)] });
  // A Implementação parou para perguntar sobre uma regra.
  save('4304-regra', { status: 'spec-change-pending-approval', node: 'implement', history: ['fetch_ticket', 'plan'], events: [ev('node_start', 'implement', 10)], spec_change_pending: { id: 'SC-1', timestamp: at(30), posted_at: at(30), ac_affected: ['AC-02'], proposed_behavior: 'O período vale mais que o status', previous_behavior: 'Os dois somam', rationale: 'A API não aceita os dois' } });
  // Run de sete dias, com o que apareceu numa run de verdade: sessão marcada como falha que abriu PR, PR recusado,
  // spec sem changelog, tentativa sem custo, critério e caminho longos.
  const D = 1440, week = m => m - 7 * D, w = (type, node, day, m, detail) => ev(type, node, week(day * D + m), detail);
  const pr = (repo, id, status, day, m) => ({ url: `https://bitbucket.org/time/${repo}/pull-requests/${id}`, id, status, opened_at: at(week(day * D + m)) });
  const report = n => `reports/junit/${'recuperacao-cadastro-titulo-agrupado/'.repeat(3)}TEST-br.com.exemplo.RecuperacaoCadastroImei${n}Test.xml`;
  fs.writeFileSync(path.join(spec, '4305-spec.md'), LONG_SPEC);
  const long = save('4305-semana', {
    status: 'committed', node: 'commit', history: ['fetch_ticket', 'plan', 'implement', 'review', 'test', 'verify', 'commit'], started_at: at(week(0)), risk_level: 'high', risk_reason: 'mexe no cadastro',
    spec: { version: 2, last_change: { from_version: 1 } }, planScore: 100, planScoreThreshold: 60, planSignature: planScorer.planSignature(PLAN), planAttempts: 0, planFeedback: [],
    events: [w('spec_version_init', 'fetch_ticket', 0, 2, 'spec memory/spec/4305-spec.md v1 · hash abc (sections) — rascunho até o /plan selar'), w('node_start', 'plan', 0, 3), w('node_end', 'plan', 1, 20), w('spec_version_bumped', 'implement', 1, 60, 'spec v1 → v2 (SC-1 aprovada; AC-04 novo) · hash def'),
      w('node_start', 'verify', 2, 0), w('node_end', 'verify', 2, 20), w('node_start', 'commit', 2, 30), w('node_start', 'verify', 5, 0), w('node_end', 'verify', 5, 10), w('node_start', 'commit', 5, 20), w('node_start', 'commit', 6, 600)],
    pull_request: { back: { ...pr('back', 13, 'DECLINED', 6, 100), previous: [pr('back', 11, 'MERGED', 2, 40), pr('back', 12, 'MERGED', 5, 30)] }, front: { ...pr('front', 9, 'DECLINED', 6, 101), previous: [pr('front', 8, 'MERGED', 2, 41)] } },
    cost_tracking: { totals: { cost_usd: 5, duration_ms: 90 * 60000 }, nodes: { test: cost(1.2, 20) } },
  }, { 'plan.md': PLAN.replace('Aceitar o status', 'Aceitar o `status` em `filter()`'), 'acceptance-evidence.json': {
    generated_at: at(week(5 * D)), validity: { status: 'VALID' }, verification: { verdict: 'PASS', verified_at: at(week(5 * D + 10)), results: Object.fromEntries([1, 2, 3, 4].map(n => [`AC-0${n}`, { verdict: 'PASS', problems: [] }])) },
    coverage: Object.fromEntries([1, 2, 3, 4].map(n => [`AC-0${n}`, { status: 'PASS', evidence: [{ type: 'automated-test', test: `RecuperacaoCadastroImei${n}Test.deveMostrarAviso &quot;IMEI duplicado&quot;`, artifact: report(n), result: 'PASS' }] }])),
  } });
  const talk = (node, day, m, min, text, over = {}) => session(long, '4305-semana', node, week(day * D + m), week(day * D + m + min), [['user', `# /${node} 4305-semana`], ['Write', { file_path: `/home/dev/repo/.claude/worktrees/4305/memory/${node === 'implement' ? 'spec/4305-spec.md' : 'runs/4305-semana/x.md'}`, content: 'x\n' }, 'The file has been updated'], ['assistant', text]], over);
  talk('plan', 0, 3, 5, 'A sessão caiu no meio.', { status: 'failed', usage: use(100, 10, 0, 0.1) }); talk('plan', 1, 0, 20, 'Plano pronto.', { usage: use(100, 10, 0, 0.5) }); talk('plan', 1, 25, 4, 'Replan pós SC-1.', { usage: use(100, 10, 0, 0.5) });
  talk('implement', 1, 30, 20, 'Spec ajustada.', { usage: use(100, 10, 0, 0.5) });
  talk('test', 1, 60, 10, 'Testes escritos.'); talk('test', 1, 80, 10, 'Os testes passaram.', { usage: use(100, 10, 0, 1.2) });
  talk('verify', 2, 0, 20, 'Tudo provado.'); talk('verify', 5, 0, 10, 'Tudo provado.');
  talk('commit', 2, 30, 15, 'PR aberto.', { status: 'failed', usage: use(100, 10, 0, 0.2) }); talk('commit', 5, 20, 15, 'PR aberto.', { status: 'failed', usage: use(100, 10, 0, 0.2) }); talk('commit', 6, 600, 5, "You've hit your session limit", { status: 'failed', usage: use(100, 10, 0, 0.2) });
  return { runs, at };
}

module.exports = { writeRuns, SPEC, PLAN };
if (require.main === module) {
  if (!process.argv[2]) { console.error('uso: node scripts/lib/flow-stage-fixture.js <pasta vazia>'); process.exit(2); }
  console.log(`MEMORY_DIR=${writeRuns(path.resolve(process.argv[2])).runs}`);
}
