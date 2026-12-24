---
name: dados-gravados
description: Onde o Espectro grava cada dado de uma run (tempo, espera, custo, plano, spec, revisão, teste, evidência, PR). Use antes de afirmar que um dado existe, não existe ou não é gravado, por exemplo ao escrever ticket de tela, comparar desenho com o código ou planejar uma rota.
---

# Onde o Espectro grava cada dado

Um dado pode não estar na tela nem na rota e ainda assim estar gravado. Antes de escrever "não é gravado":

1. Ache o assunto na tabela e abra a fonte.
2. Se não estiver nela, procure o campo em `.graph/schemas/state.schema.json` (as descrições dizem quem grava e quando) e a conta pronta em `dashboard/public/flow-model.js`.
3. Separe três casos: **gravado** (falta só mostrar), **gravado em parte** (diga qual parte falta) e **não gravado** (diga onde procurou).

`state.json`, `plan.md`, `handoff.md` e os demais arquivos da run ficam em `memory/runs/<task-id>/`. A spec fica em `memory/spec/`.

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

## Gravado em parte

- Spec em rascunho ou à espera de aprovação não gera evento de abertura; o começo da espera atual sai do próprio campo.
- Nos campos de interrupção fica só a última; as anteriores, só em `events[]`.
- Runs antigas não têm todos os campos: trate ausência como "sem registro", nunca como zero.

## Não gravado

Teto e previsão de gasto, custo por minuto parado, containers por run, CPU e memória, porcentagem de cobertura de linhas, custo ou recomendação por opção de uma decisão, hash e assinatura da evidência, commit em que o teste rodou.
