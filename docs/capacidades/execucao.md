---
id: execucao
tipo: capacidade
resumo: Monta o contexto e a linha de comando do agente de cada nó e lê os sinais de saída dele.
situacao: ligada
spec: viva
flags: [WATCHER_PLAN_IMPLEMENT_CHAIN, WATCHER_PLAN_DENY_SETTINGS, WATCHER_LIMIT_WAIT]
modulos:
  - scripts/lib/node-dispatcher.js
  - scripts/lib/fetch-segment.js
  - scripts/lib/prompt-context.js
  - scripts/lib/plan-implement-chain.js
  - scripts/lib/subagent-block.js
  - scripts/lib/agent-exit-signals.js
  - scripts/lib/usage-limit.js
  - scripts/lib/claude-account.js
  - scripts/sanitize-log.js
---

# Execução

Execução é o que acontece entre decidir despachar um nó e o agente sair. O `prompt-context.js`
pré-monta o que entra no prompt dos nós `plan` e `review` (descrição truncada, nomes de
arquivos, diff real), para não reler arquivos inteiros a cada turno. O `claude-account.js`
escolhe a conta do Claude Code e o `subagent-block.js` monta o bloqueio de subagente no argv do
`claude -p`. O `sanitize-log.js` apaga segredos de tudo o que o agente imprime e, quando o agente
sai, o `agent-exit-signals.js` separa "Claude indisponível" de "sessão estourou o contexto".

`WATCHER_PLAN_IMPLEMENT_CHAIN` (desligada por padrão) troca `plan` e `implement` por um segmento
numa sessão só. `WATCHER_PLAN_DENY_SETTINGS` (desligada por padrão) manda o bloqueio de
subagente por `permissions.deny`, em vez de `--disallowedTools`. O despacho em si está em
`dispatchTicket`, no watcher, e o `node-dispatcher.js` o reusa para o replay e o dashboard.

## Propósito

O agente roda fora do controle do watcher e pode sair por motivo que não é da tarefa. Esta capacidade
entrega a ele o contexto certo, impede que segredo chegue ao log e separa a falha do trabalho da falha do
ambiente, para a Run não pagar por um problema que se resolve sozinho.

## Requisitos

| ID | Comportamento | Porquê |
| -- | -- | -- |
| EXECUCAO-R01 | Toda saída do agente passa pela redação de segredos antes do log e do terminal. | Um token impresso ficaria no disco. |
| EXECUCAO-R02 | O agente roda na conta do Claude escolhida no painel, lida a cada despacho; sem escolha, vale `WATCHER_CLAUDE_CONFIG_DIR` e depois a conta padrão da CLI. | Trocar de conta não pode exigir reiniciar o watcher. |
| EXECUCAO-R03 | Sem `WATCHER_LIMIT_WAIT`, conta no limite de uso faz o nó sair com erro e ser redespachado no tick seguinte. Em `--follow`, "session limit" no stderr para a Run até retomada manual. | É o comportamento de origem; a F1.8 mediu o custo dele. |
| EXECUCAO-R04 | Com `WATCHER_LIMIT_WAIT=on`, saída com erro que termina na mensagem de limite da conta (sessão, 5 horas ou semanal) grava uma espera até o horário informado, mais um minuto. Sem horário legível, ou com prazo maior que a janela (5 horas na sessão, 8 dias nas demais), a espera é de 30 minutos. Limite de um só modelo não gera espera: segue a R03. | 99 % das falhas de despacho eram isso, e terminavam sozinhas no reset. |
| EXECUCAO-R05 | A espera vale para a conta: nenhum ticket é despachado, nem pelo dashboard, até ela vencer, inclusive os passos que são só script (como o commit da Run Leve). Outra conta escolhida no painel não espera. | A causa é da conta; cada Run gastaria a sua tentativa. |
| EXECUCAO-R06 | A Run que bateu no limite fica em `in_progress` no mesmo nó, com o evento `usage_limit_wait`, sem gastar retry nem o teto de subtarefa. O redespacho avisa que pode haver trabalho parcial no worktree. Exceção: na Run decomposta, subtarefa que já editou arquivos bloqueia a Run, pela regra de mutação parcial (PRI-311). | A Run espera e segue sem retomada manual, salvo na exceção. |

## Invariantes

- EXECUCAO-I01: com `WATCHER_LIMIT_WAIT` desligada, o comando do despacho e o estado da Run não mudam.
- EXECUCAO-I02: espera ilegível, vencida ou com prazo absurdo não segura o despacho.
- EXECUCAO-I03: texto do agente que só cita um limite não conta: vale a frase da CLI no começo de uma das últimas linhas, com saída de erro.

## Flags

`WATCHER_PLAN_IMPLEMENT_CHAIN`, `WATCHER_PLAN_DENY_SETTINGS` e `WATCHER_LIMIT_WAIT`, em [`docs/flags.md`](../flags.md).

## Por onde começar

1. [`scripts/lib/node-dispatcher.js`](../../scripts/lib/node-dispatcher.js): despachar um nó fora do tick, delegando ao watcher.
2. [`scripts/lib/prompt-context.js`](../../scripts/lib/prompt-context.js): o contexto de entrada de `plan` e `review` e por que ele existe.
3. [`scripts/lib/subagent-block.js`](../../scripts/lib/subagent-block.js): as duas formas de bloquear subagente e as duas flags.
4. [`scripts/lib/plan-implement-chain.js`](../../scripts/lib/plan-implement-chain.js): o segmento `plan` + `implement` e quando ele vale.
5. [`scripts/readmine-watcher.js`](../../scripts/readmine-watcher.js): `dispatchTicket`, onde tudo isso se junta.
