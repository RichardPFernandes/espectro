---
id: portoes
tipo: capacidade
resumo: Conferências entre nós do fluxo, como plano, build, churn, revisão, evidência dos ACs e UI.
situacao: ligada
spec: viva
flags: [PRISMA_TEST_LEVEL, PRISMA_UI_VERIFY, SKIP_PRE_BUILD_VALIDATION, WATCHER_RUN_LEVEL]
modulos:
  - scripts/lib/plan-scorer.js
  - scripts/lib/run-level*
  - scripts/light-*
  - scripts/lib/light-receipt.js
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

O `run-level.js` diz se a Run é Leve ou Completa. Com a flag ligada, a Leve troca plano, revisão
e teste por entrega e conferência (`light-run.js`), e fecha por script (`light-close.js`). Plano e
churn não têm flag; `SKIP_PRE_BUILD_VALIDATION=true` pula o build. O portão de spec está em `spec`.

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
| PORTOES-R07 | Cada AC ativo precisa de evidência, conferida contra o arquivo e o relatório de teste, não só contra o resultado declarado. FAIL e BLOCKED reprovam; não automatizado com justificativa vira aviso. Com `PRISMA_TEST_LEVEL=on`, cada teste leva também o nível (`unit`, `integration` ou `e2e`); o `finalize` tira, com aviso, o que não se sustenta, e nível ausente ou retirado nunca reprova. | "Passou" escrito pelo agente não prova que rodou. O nível mostra de que prova o critério depende. |
| PORTOES-R08 | Com `PRISMA_UI_VERIFY=on`, diff que toca a interface passa por navegador real; dado ausente nunca vira aprovação. Desligada, o veredito é `SKIPPED`. | O custo só se paga quando há tela. |
| PORTOES-R09 | Com `WATCHER_RUN_LEVEL` em `observe` ou `on`, a Run ganha nível, sem LLM: Completo se a pessoa pede (linha "Nível da Run: completo" no ticket), se é recusa de QA, se o diff toca área sensível, banco, instrução ou memória, ou configuração, se toca arquivo citado em regra inviolável do consumidor, ou se o ticket cita termo sensível e um arquivo do diff também, no caminho. Termo só no texto do ticket não muda o nível: vira aviso na conferência e no recibo. `.java` só conta como banco se o conteúdo, antes ou depois, tem marca de persistência. Fora disso, Leve. Os motivos ficam gravados em código. | O risco só era classificado no `verify`, depois de quase tudo pago. |
| PORTOES-R10 | Em `observe` o nível não muda a Run. Em `on`, o ticket novo sem motivo de Completo faz a entrega na mesma sessão do `/fetch-ticket`, e outra sessão, que recebe só a spec, o diff e o caminho dos testes, confere. Com worktree em repo irmão nunca começa Leve. Desligada ou inválida, a flag não deixa campo no estado. | Duas sessões em vez do ciclo inteiro; quem confere não lê o relato de quem fez. |
| PORTOES-R11 | O diff da Leve é reclassificado antes da conferência e antes do fechamento. Risco, recusa de QA ou flag desligada no meio levam a Run ao `plan`, como Completa, com o motivo e o diff no lugar. Spec sem AC numerado nem começa como Leve. | O nível do ticket é palpite; o do diff é fato. |
| PORTOES-R12 | A conferência só passa com cada AC ativo provado por teste em relatório gerado depois que ela começou, ou declarado não automatizado com motivo (ao menos um tem de ser provado), sobre a spec selada e o mesmo código que foi a ela. Reprovam também teste que falhou fora dos ACs, teste novo que verifica menos do que o critério pede, defeito no código que muda o resultado para quem usa (mesmo sem teste que o mostre), restrição quebrada, decisão que muda critério e commit na branch que não seja o do fechamento. Reprovou, volta à entrega uma vez; na segunda, a Run para e chama a pessoa. | Sem revisão no meio, aviso não pode virar aprovação. |
| PORTOES-R13 | A entrega leve pode parar a Run uma vez, com a contradição e ao menos duas opções. Respondida, não pergunta de novo. | Uma rodada da prova de valor morreu perguntando. |
| PORTOES-R14 | O fechamento repete a conferência e, sem LLM, faz commit só do que foi conferido, push, PR em draft com o recibo (critérios, prova, custo, o que falta validar à mão e o que o `.gitignore` deixou fora) e move o ticket. Mensagem da pessoa ainda não lida segura o fechamento. Rodar de novo não repete commit nem PR. Falha para a Run com o motivo. Sem credencial, fica o commit local. | Fechar não pede julgamento, e custava uma sessão. |

## Invariantes

- PORTOES-I01: nota do plano, churn, nível da Run e fechamento da Leve não chamam LLM.
- PORTOES-I02: portão que para a Run aceita o aceite de uma pessoa.
- PORTOES-I03: ticket, diff ou regras que não puderam ser lidos dão Completo, nunca Leve.
- PORTOES-I04: Run que já foi Completa não volta a Leve.
- PORTOES-I05: a Run Leve não chega ao commit sem conferência aprovada sobre o código que está no disco.

## Flags

`SKIP_PRE_BUILD_VALIDATION`, `PRISMA_TEST_LEVEL`, `PRISMA_UI_VERIFY` e `WATCHER_RUN_LEVEL`, em [`docs/flags.md`](../flags.md).

## Por onde começar

1. [`scripts/lib/plan-scorer.js`](../../scripts/lib/plan-scorer.js): os cinco critérios da nota do plano.
2. [`scripts/lib/build-validator.js`](../../scripts/lib/build-validator.js): a base compila? É só compilar, nunca testar.
3. [`scripts/lib/churn-detector.js`](../../scripts/lib/churn-detector.js): os snapshots em `refs/churn/*` e a contagem.
4. [`scripts/lib/review-result.js`](../../scripts/lib/review-result.js): as duas dimensões e quando o resultado é PASS.
5. [`scripts/light-run.js`](../../scripts/light-run.js): os passos da Run Leve; as condições do nível estão em `run-level.js`.
