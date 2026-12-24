---
name: dados-gravados
description: Onde o Espectro grava ou calcula cada dado (run, tempo, espera, custo, plano, spec, revisão, teste, evidência, PR, watcher, conta). Use antes de afirmar que um dado existe, não existe ou não é gravado, por exemplo ao escrever ticket de tela, comparar desenho com o código ou planejar uma rota.
---

# Onde o Espectro grava cada dado

Um dado pode não estar na tela nem na rota e ainda assim estar gravado. Antes de escrever "não é gravado":

1. Ache o assunto nas tabelas e abra a fonte. **As tabelas não são completas**: assunto que não está nelas não é prova de que falta.
2. Fora delas, procure o dado pelo nome em três lugares, com `grep` no repositório todo: o campo em `.graph/schemas/`, a resposta da rota em `dashboard/server.js` e `dashboard/README.md` (tabela de rotas), e a conta ou o texto em `dashboard/public/*.js`. Parte dos dados não fica em arquivo: o servidor mantém em memória e a rota devolve.
3. Só escreva "não é gravado" depois dessas três buscas. Se uma tela atual já mostra o dado, ele existe.
4. Separe três casos: **existe** (falta só mostrar), **existe em parte** (diga qual parte falta) e **não existe** (diga onde procurou).

`state.json`, `plan.md`, `handoff.md` e os demais arquivos da run ficam em `memory/runs/<task-id>/`. A spec fica em `memory/spec/`.

## De uma run

| Assunto | Fonte |
|---|---|
| Início, fim, erro e nova tentativa de cada etapa | `events[]` do state, com `type`, `node`, `at`, `detail`; tipos listados no schema |
| Paradas e esperas, com começo e fim | `waits()`, `waitingNow()` e `resolutions()` em `flow-model.js`, a partir de `events[]`, `planAccepted`, `churnAccepted`, `preBuildAccepted`, `authorization_history[]` |
| Interrupção: quando, em que etapa e por quê | `interruptedAt`, `activeNodeAtInterruption`, evento `interrupted` (`scripts/lib/graceful-shutdown.js`); limite de sessão: `interrupted_at`, `interrupted_node`, `resumed_at` |
| Tentativas | `retries`, `history[]`, `cost_tracking.totals.loop_count`, `transcripts[].attempt` |
| Custo, tokens, duração e modelo por etapa | `cost_tracking.nodes`, `cost_tracking.totals` |
| Custo ao longo do tempo | `transcripts[]`: cada tentativa tem `finishedAt` e `tokenUsage.cost_usd` |
| O que o agente fez e disse | `transcripts/<etapa>-<n>.json`; log da run em `memory/runs/<ticket>.log` |
| Nota do plano, mínimo, o que faltou | `planScore`, `planScoreThreshold`, `planAttempts`, `planFeedback` |
| Arquivos reescritos sem convergir | `churnReport.files[]` |
| Build antes de implementar | `preBuildStatus`, `preBuildErrors`, `preBuildDurationMs`, `preBuildAt` |
| Versão da spec e histórico | `spec`, `memory/spec/<ticket>-spec-changelog.json` (resumo da mudança, não o texto antigo) |
| Com que versão da spec cada artefato foi feito, e se venceu | `artifact_validity.<plan, implement, review, evidence, verify>` (`spec_version`, `produced_at`, `validity`), `invalidations[]` |
| Proposta de mudar a spec | `spec_change_pending` (comportamento atual e proposto, motivo, critérios), `spec-change-audit.json` |
| Código contra a spec, critério a critério | `review_results.spec_compliance.acs` (resultado, `arquivo:linha` ou motivo), `.divergences[]`, `.findings[]` (`file`, `line`, `expected`, `found`, `action`) |
| Decisões técnicas do agente | `technical_decisions[]` |
| Critério ligado a plano, código e teste | `acceptance-evidence.json`: `coverage[AC]` com `plan_steps`, `implementation`, `evidence[]` |
| Resultado de cada teste, comando e relatório | `evidence[].result`, `.test`, `.command`, `.artifact` (o relatório tem a saída) |
| Verificação final por critério | `verification.results[AC]` na mesma matriz; `spec_conformance` |
| De onde veio cada critério | `memory/spec/<ticket>-ac-provenance.json` |
| PR e estado dele | `pull_request`, `pr_status` |
| Pedidos de autorização e respostas | `pending_authorization`, `authorization_history[]` |
| Mensagens da pessoa | `human_inputs[]`, `human_input_interpretations[]` |
| Recusa do QA | `qa_rejections[]` |

## Fora da run

| Assunto | Fonte |
|---|---|
| Watcher: rodando, número do ciclo, intervalo, próximo ciclo, reinícios, tempo no ar | `GET /api/watcher/status` (`ticks`, `interval_ms`, `next_tick_at`, `restarts`, `uptime_ms`), de `scripts/watcher-manager.js` |
| Log do watcher ao vivo | `GET /api/watcher/log-stream` |
| Uso da conta Claude nas janelas de 5 h e 7 dias | `GET /api/claude/usage` |
| Versão instalada, commit e atualizações | `GET /api/version` |
| Números de vários dias (custo, primeira tentativa, tendência) | contas em `dashboard/public/weekly-report.js` e `run-list-model.js`, sobre `/api/runs` |
| Comparação de duas runs | `GET /api/compare/:a/:b` (`scripts/lib/run-comparator.js`) |
| Padrões de falha | `memory/patterns.md`, `GET /api/patterns` |
| Ticket: responsável, prioridade, horas | `GET /api/runs/:taskId/ticket`, `GET /api/tickets` |
| Aprovadores e revisores do PR | `GET /api/runs/:taskId/pr`, `GET /api/prs` |
| Frentes de trabalho e uso das assinaturas | `GET /api/coordination` (`dashboard/coordination.js`) |
| Ligação entre ticket, spec, arquivos e PR | `GET /api/graph` |

## Gravado em parte

- Spec em rascunho ou à espera de aprovação não gera evento de abertura; o começo da espera atual sai do próprio campo.
- Nos campos de interrupção fica só a última; as anteriores, só em `events[]`.
- Runs antigas não têm todos os campos: trate ausência como "sem registro", nunca como zero.

## Não gravado (conferido)

Teto e previsão de gasto, custo por minuto parado, containers por run, CPU e memória, porcentagem de cobertura de linhas, custo ou recomendação por opção de uma decisão, hash e assinatura da evidência, commit em que o teste rodou.
