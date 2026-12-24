# Plugin `espectro`

Skills do Claude Code para entregar uma tarefa com critérios de aceite, à mão: uma sessão entrega e outra confere.
Tela nova começa antes, com o desenho virando ticket. São as mesmas que o executor do Espectro 2 deve chamar
(Fase 7 do [roadmap](../../roadmap/fase-7-espectro-2/FASE.md)).

| Comando | O que faz |
| -- | -- |
| `/espectro:planejar <desenho>` | só para tela: o desenho do canvas vira um ticket com critérios, a imagem e a lista do que ainda não é gravado, para você aprovar |
| `/espectro:entregar [spec]` | plano de até 5 linhas, código e testes, numa sessão |
| `/espectro:conferir [spec]` | em sessão limpa, prova cada critério; um script lê os relatórios de teste e dá PASS ou FAIL |
| `/espectro:entregar corrigir` | na sessão da entrega, corrige só o que a conferência apontou |

## Usar

1. Num repositório git, com `git status` limpo, escreva a tarefa em `SPEC.md`, com os critérios em itens de lista:
   `- AC-01: …`. O que já estava mudado entraria na entrega.
2. Abra `claude --plugin-dir <este repositório>/plugins/espectro` e rode `/espectro:entregar`.
3. `/clear` e `/espectro:conferir`. Se reprovar, volte à primeira sessão (`/resume`) e rode `/espectro:entregar corrigir`.

## Tela nova

1. Numa pasta **fora do repositório**, ponha o desenho exportado em `referencia/`: `<tela>.html`, `<tela>.png` e
   `origem.json`, com a versão do canvas em `versao`. A exportação ainda é um passo à parte.
2. Rode `/espectro:planejar <pasta>/referencia/<tela>.html`. Ele escreve `<pasta>/TICKET.md` e para
   (`TICKET-<tela>.md`, se a pasta já tiver um ticket).
3. Leia o `TICKET.md`. Peça ajuste na mesma sessão, ou aprove rodando, em sessão limpa,
   `/espectro:entregar <pasta>/TICKET.md`. Depois, `/espectro:conferir <pasta>/TICKET.md`.

`scripts/ticket.js` recusa ticket que esqueceu uma parte do desenho, que cita versão antiga do canvas ou que a
`conferir` não conseguiria ler.

A conferência grava em `.espectro/`, que o git ignora. Nenhuma das skills faz commit nem push.

## Limites

- `entregar` e `conferir`, medidas em 23/12/2026: [0,75× o agente direto](../../roadmap/DADOS.md#medida-das-skills-à-mão-f71), sem perder teste.
- A `conferir` empatou com a revisão comum em 24/12/2026: 21 e 22 de 24 defeitos plantados. Em mudança de risco, rode
  também uma revisão.
- `planejar`: a versão de seis passos foi medida duas vezes em 24/12/2026, em três telas, contra um pedido simples de um
  parágrafo, que rodou uma vez: 13 de 14 faltas avisadas, por USD 1,31 por ticket. A skill avisou 13 nas duas. Na
  primeira custou USD 1,16 e compensou por pouco; corrigida, custou USD 1,41 e não compensou. Nas duas errou em duas
  telas, inclusive dando por não gravado um dado que é gravado. Por isso virou o pedido simples, com o modelo do ticket
  e o `ticket.js`. **Essa mistura não foi medida.** Ao aprovar um ticket, desconfie de cada "não é gravado".
- Arquivo que o `.gitignore` esconde não aparece na conferência.
- Mudou o texto de uma skill? A medida deixa de valer para ela.
