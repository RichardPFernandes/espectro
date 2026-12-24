# Gabarito: o que a main (87be7cc) já grava ou calcula nas três telas

## Comparar runs
| No desenho | Onde está |
|---|---|
| Custo, tokens, duração, tentativas, modelo por etapa, lado a lado | `cost_tracking`; `scripts/lib/run-comparator.js`; `compare-model.js` |
| Nota do plano | `planScore`, no comparador |
| Primeira divergência | `divergence()` em `compare-model.js` |
| Resultado por critério e por teste | `acceptance-evidence.json` |
| Parada no gate e desde quando | `status`, `events[]`, `waits()` |
| Configuração de roteamento usada (hash e snapshot) | `routing_snapshot`, `memory/runs/_dom06`. Em parte: só run admitida com roteamento ligado |
Não existe: hash por evidência, limite de gasto por run.

## Testes da run
| No desenho | Onde está |
|---|---|
| Critério de cada teste, resultado e tipo | `acceptance-evidence.json` (`coverage[AC].evidence[]`) |
| Captura e verificação no navegador | `GET /api/runs/:taskId/screenshots`, `.prisma/ui-verify/<task>/`, `GET /api/ui-verify`. Em parte: atrás de flag |
| Duração de cada teste | Em parte: só no relatório apontado por `artifact` |
| Início da run, custo, versão da spec, branch base | `started_at`, `cost_tracking`, `spec` |
Não existe: cobertura de linhas, branches e funções, container, CPU, progresso ao vivo, histórico de instabilidade.

## Tickets
| No desenho | Onde está |
|---|---|
| Quadro por status, tipo, responsável, prioridade | `GET /api/tickets`, `ticket-board.js` |
| Sprint/versão | `version` (`fixed_version`) em `redmine-ticket-list.js:190`. Em parte: nome da versão, sem prazo |
| Divergência entre Redmine, run e PR | `alertsFor()` e `verdict()` em `ticket-board.js` |
| Horas lançadas no Redmine | `spent_hours` em `redmine-ticket-list.js:192` |
| Horas de run a lançar | `scripts/redmine-hours.js`, `dashboard/redmine-hours-backfill.js` |
| Notas do ticket, responder | `GET /api/tickets/:id`, `POST /api/tickets/:id/note` |
| Recusa do QA | `qa_rejections[]` |

## Menu e rodapé, nas três
Existe: estado e número do ciclo do watcher (`/api/watcher/status`), custo e tokens do dia (`transcripts[]`), versão e commit (`/api/version`), runs rodando. Não existe: teto, CPU, memória, containers.
