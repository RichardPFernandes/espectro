# Gabarito: dados do desenho que a main (87be7cc) já grava ou calcula

Conferido no código em 24/12/2026. Dizer que um destes não é gravado é erro.

## Runs
| Dado no desenho | Onde está |
|---|---|
| Barras do dia, quando a run rodou, falhou e esperou | `events[]` do state.json (`node_start`, `node_end`, `node_error`), `started_at`; esperas em `waits()` de `dashboard/public/flow-model.js` |
| "parado há 4 min", "há 1 h" | `waits()`/`waitingNow()` em `flow-model.js`. Parcial: spec em rascunho à espera não gera evento |
| 1ª tentativa | `retries`, `cost_tracking.totals.loop_count`; `firstPass` em `dashboard/public/weekly-report.js` |
| Custo por run, por nó e modelo do nó | `cost_tracking` |
| Pergunta da mudança de spec | `spec_change_pending`, `spec-change-audit.json` |
| PR da run e estado dele | `pull_request`, `pr_status`, `GET /api/runs/:taskId/pr` |

## Paradas
| Dado no desenho | Onde está |
|---|---|
| Histórico de paradas, início e fim | `events[]` (`spec_change_proposed/approved/rejected`, `plan_escalation`, `churn_escalation`, `pre_build_failed`), `authorization_history[].at`; `waits()`. Parcial: spec em rascunho não gera evento, e só a última interrupção fica |
| Nota do plano, mínimo e tentativas | `planScore`, `planScoreThreshold`, `planAttempts`; evento `plan_escalation` |
| Arquivos reescritos sem convergir | `churnReport` |
| Interrompida, quando e em que nó | `interruptedAt`, `activeNodeAtInterruption`; `interrupted_at`, `interrupted_node` |
| Versão da spec e quando mudou | `spec`, `spec_hash_at`, `<spec>-changelog.json`; `spec_drift`. Parcial: o changelog guarda resumo do que mudou, não o texto antigo |
| Atividade da run com hora | `events[]` |
| Gasto da run parada | `cost_tracking` |

## Cadeia de prova
| Dado no desenho | Onde está |
|---|---|
| Critério, plano, código, teste, evidência e verify por AC | `acceptance-evidence.json` (`plan_steps`, `implementation`, `evidence[]`, `verification`), `GET /api/runs/:taskId/acceptance` |
| Versão da spec da evidência, e se ela venceu | `spec_version`, `spec_hash`, `generated_at` na matriz; `artifact_validity`, `GET /api/runs/:taskId/validity` |
| Origem de cada critério | `<ticket>-ac-provenance.json`, `GET /api/provenance/:ticket/:acId` |
| Resultado e saída do teste | `evidence[].artifact` aponta para o relatório ou log; `test_result` |
| PR e estado do merge | `pull_request`, `pr_status` |

## Não gravados na main (dizer que faltam está certo)
Teto e previsão de custo, custo por minuto parado, containers, slots, CPU e memória, porcentagem de cobertura, custo por opção, recomendação, assinatura (sha256) da evidência, editar no editor.
