---
id: portoes
tipo: capacidade
resumo: Conferências entre nós do fluxo, como plano, build, churn, revisão, evidência dos ACs e UI.
situacao: ligada
spec: viva
flags: [PRISMA_UI_VERIFY, SKIP_PRE_BUILD_VALIDATION, WATCHER_RUN_LEVEL]
modulos:
  - scripts/lib/plan-scorer.js
  - scripts/lib/run-level*
  - scripts/lib/ticket-diff.js
  - scripts/lib/build-validator.js
  - scripts/lib/pre-build-ai-fix.js
  - scripts/lib/churn-detector.js
  - scripts/lib/review-result.js
  - scripts/lib/acceptance-evidence.js
  - scripts/lib/openapi-validator.js
  - scripts/lib/service-detector.js
  - scripts/lib/ui-verify-verdict.js
  - scripts/ui-verify.js
---

# Portões

Portão é a conferência que o watcher faz entre dois nós antes de despachar o seguinte. O
`plan-scorer.js` dá nota ao plano por heurística, sem LLM, e manda refazer ou escalar para
humano. O `build-validator.js` roda `mvn compile` antes do `implement`, e o `churn-detector.js`
conta quantas rodadas mexeram no mesmo arquivo. O `review-result.js` guarda o veredito da revisão
em duas dimensões, e o `acceptance-evidence.js` mostra, por AC, como ele foi implementado e testado.

O `run-level.js` diz se a Run é Leve ou Completa; por enquanto só observa.

Plano e churn não têm flag. O build roda por padrão e `SKIP_PRE_BUILD_VALIDATION=true` o pula.
A verificação de UI é opcional: `PRISMA_UI_VERIFY` vem desligada e, sem ela, o veredito é
`SKIPPED`. O portão de spec está em `spec`.

## Propósito

Uma etapa cara não deve rodar sobre um erro que dá para ver antes sem agente: plano vago, base que
não compila, arquivo que já voltou várias vezes. O portão para e pede aceite a uma pessoa; não
trava para sempre nem decide por ela. O que ele não conseguiu conferir aparece como não conferido.

## Requisitos

| ID | Comportamento | Porquê |
| -- | -- | -- |
| PORTOES-R01 | Antes do `implement`, o plano recebe nota de 0 a 100 por heurística de texto, sem LLM. Abaixo do mínimo (60, `PLAN_SCORE_THRESHOLD`), volta ao `plan` com os pontos a corrigir, até 2 vezes; depois a Run para e pede revisão humana. | Plano vago vira implementação errada, que custa mais. |
| PORTOES-R02 | O aceite de um plano vale para aquele texto: plano reescrito é avaliado de novo. | Aceitar um plano não é aceitar o próximo. |
| PORTOES-R03 | Antes do primeiro `implement`, a base do ticket é compilada, sem rodar teste. Se falha, o `implement` não é despachado e os erros vão ao ticket. Compila de novo só se o worktree ou o JDK mudar, ou se alguém mandar retomar; com o aceite, segue com os erros no prompt. | O agente gastava a execução com erro que não era do ticket. |
| PORTOES-R04 | Problema de ambiente (Maven ausente, JDK errado, dependência local velha) pula o portão de build com o motivo gravado e aviso no log. | Não diz nada sobre o código. |
| PORTOES-R05 | A cada volta ao `implement`, conta-se em quantas rodadas cada arquivo mudou. Com 3 (6 para teste), a Run para e pede aceite; depois do aceite, a contagem recomeça dali. Falha de git não para a Run. | Arquivo que não converge costuma ser conflito entre spec e código. |
| PORTOES-R06 | A revisão tem duas dimensões, aderência à spec e engenharia, e só passa com as duas em PASS. Decisão técnica sem registro, ou que muda comportamento, reprova. | Código bom que não faz o pedido não é entrega. |
| PORTOES-R07 | Cada AC ativo precisa de evidência, conferida contra o arquivo e o relatório de teste, não só contra o resultado declarado. FAIL e BLOCKED reprovam; não automatizado com justificativa vira aviso. | "Passou" escrito pelo agente não prova que rodou. |
| PORTOES-R08 | Com `PRISMA_UI_VERIFY=on`, diff que toca a interface passa por navegador real; dado ausente nunca vira aprovação. Desligada, o veredito é `SKIPPED`. | O custo só se paga quando há tela. |
| PORTOES-R09 | Com `WATCHER_RUN_LEVEL=observe`, ao fim do `implement` a Run ganha nível, sem LLM: Completo se é recusa de QA (gravado já no `fetch_ticket`), se o ticket cita termo sensível, se o diff toca área sensível, banco, instrução ou memória, ou configuração, ou se toca arquivo citado em regra inviolável do consumidor. Fora disso, Leve. Os motivos ficam gravados em código. O pedido da pessoa ainda não tem por onde entrar. | O risco só era classificado no `verify`, depois de quase tudo pago. |
| PORTOES-R10 | O nível é só observado: nada escolhe nó, comando ou modelo por ele. Desligada a flag, ou com valor inválido, a Run fica sem nível e o estado não ganha campo. | Medir antes de mudar o caminho (F2.10, parte 1). |

## Invariantes

- PORTOES-I01: nota do plano, churn e nível da Run não chamam LLM.
- PORTOES-I02: portão que para a Run aceita o aceite de uma pessoa.
- PORTOES-I03: ticket, diff ou regras que não puderam ser lidos dão Completo, nunca Leve.
- PORTOES-I04: Run que já foi Completa não volta a Leve.

## Flags

`SKIP_PRE_BUILD_VALIDATION`, `PRISMA_UI_VERIFY` e `WATCHER_RUN_LEVEL`, em [`docs/flags.md`](../flags.md).

## Por onde começar

1. [`scripts/lib/plan-scorer.js`](../../scripts/lib/plan-scorer.js): os cinco critérios da nota do plano.
2. [`scripts/lib/build-validator.js`](../../scripts/lib/build-validator.js): a base compila? É só compilar, nunca testar.
3. [`scripts/lib/churn-detector.js`](../../scripts/lib/churn-detector.js): os snapshots em `refs/churn/*` e a contagem.
4. [`scripts/lib/review-result.js`](../../scripts/lib/review-result.js): as duas dimensões e quando o resultado é PASS.
5. [`scripts/lib/run-level.js`](../../scripts/lib/run-level.js): as condições de Completo e os motivos.
