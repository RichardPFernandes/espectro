# Plugin `espectro`

Skills do Claude Code para entregar uma tarefa com critérios de aceite, à mão: uma sessão entrega e outra confere.
São as mesmas que o executor do Espectro 2 deve chamar (Fase 7 do [roadmap](../../roadmap/fase-7-espectro-2/FASE.md)).

| Comando | O que faz |
| -- | -- |
| `/espectro:modelar [spec]` | só quando a tarefa muda o banco: propõe o modelo de dados e desenha o diagrama ER, antes do código |
| `/espectro:modelar aprovar [spec]` | a sua aprovação, escrita na spec; `dispensar [spec] <motivo>` segue sem modelo |
| `/espectro:entregar [spec]` | plano de até 5 linhas, código e testes, numa sessão |
| `/espectro:conferir [spec]` | em sessão limpa, prova cada critério; um script lê os relatórios de teste e dá PASS ou FAIL |
| `/espectro:entregar corrigir` | na sessão da entrega, corrige só o que a conferência apontou |

## Usar

1. Num repositório git, com `git status` limpo, escreva a tarefa em `SPEC.md`, com os critérios em itens de lista:
   `- AC-01: …`. O que já estava mudado entraria na entrega.
2. Abra `claude --plugin-dir <este repositório>/plugins/espectro` e rode `/espectro:entregar`.
3. `/clear` e `/espectro:conferir`. Se reprovar, volte à primeira sessão (`/resume`) e rode `/espectro:entregar corrigir`.

## Tarefa que muda o banco

1. Antes da `entregar`, rode `/espectro:modelar`. Ela lê a spec e o banco de hoje, escreve `SPEC.modelo.md` ao lado da
   spec e mostra o desenho no terminal: tabelas, para onde cada FK aponta, relações e índices, com o critério que cada
   índice atende. O arquivo tem o mesmo diagrama em Mermaid, que o GitHub e o Obsidian desenham, e as decisões, cada uma
   com a alternativa e quando ela seria melhor.
2. Peça mudança na mesma sessão, ou aprove com `/espectro:modelar aprovar`. A aprovação vira uma restrição na spec, com o
   hash do modelo: se o modelo mudar, ela cai.
3. `/clear` e `/espectro:entregar`. A `entregar` e a `conferir` já tratam restrição da spec como contrato.

Esqueceu a etapa? A `entregar` é impedida de gravar migration, entidade ou outro arquivo que muda o banco, e a `conferir`
recusa a entrega. Para mudança pequena, `/espectro:modelar dispensar <motivo>`.

## Tela nova

1. Numa pasta **fora do repositório**, ponha o desenho exportado em `referencia/`: `<tela>.html`, `<tela>.png` e
   `origem.json`, com a versão do canvas em `versao`. A exportação ainda é um passo à parte.
2. No repositório, abra `claude --plugin-dir <este repositório>/plugins/espectro --add-dir <pasta>` e peça o ticket:

   > Escreva em `<pasta>/TICKET.md` um ticket para levar ao código a tela desenhada em `<pasta>/referencia/<tela>.html`
   > (a imagem está ao lado, em `<tela>.png`). Outra sessão vai implementar só com esse ticket. Ele precisa ter critérios
   > de aceite (`- AC-01: …`), a imagem de referência e a lista do que o desenho mostra e o Espectro ainda não faz ou não
   > grava. Não mude código.

3. Leia o `TICKET.md`. Peça ajuste na mesma sessão, ou aprove rodando, depois de `/clear`,
   `/espectro:entregar <pasta>/TICKET.md`. Depois de outro `/clear`, `/espectro:conferir <pasta>/TICKET.md`.
   Antes de aprovar, veja se cada critério está em lista (`- AC-01: …`) e se o ticket não cita um `AC-N` do texto do
   desenho que não é critério dele: a `conferir` recusa os dois casos.

A conferência grava em `.espectro/`, que o git ignora. Nenhuma das skills faz commit nem push.

## Limites

- `entregar` e `conferir`, medidas em 23/12/2026: [0,75× o agente direto](../../roadmap/DADOS.md#medida-das-skills-à-mão-f71), sem perder teste.
- A `conferir` empatou com a revisão comum em 24/12/2026: 21 e 22 de 24 defeitos plantados. Em mudança de risco, rode
  também uma revisão.
- Não há skill para escrever o ticket de tela. A `planejar` foi medida três vezes em 24/12/2026, em três telas, contra o
  pedido simples acima, e saiu: na última, as duas avisaram 13 de 14 faltas e erraram em duas de três telas, dando por
  não gravado um dado que é gravado. A skill custou menos (USD 1,08 por ticket contra 1,42, a média das seis
  sessões do pedido simples), mas a regra não aceitava
  esse erro. Ao aprovar um ticket, desconfie de cada "não é gravado".
- A `modelar` ainda não foi medida. Na `entregar` só entrou o gancho, no cabeçalho, que o modelo não lê: o texto medido é
  o mesmo.
- O que muda o banco é reconhecido pelo arquivo (Flyway, Liquibase, Alembic, Prisma, JPA, TypeORM, Drizzle, SQL). O
  gancho não vê arquivo gravado por comando de terminal; a `conferir` vê. Com duas tarefas no mesmo checkout, o gancho
  aceita a última aprovada; a `conferir` olha a spec da tarefa.
- Arquivo que o `.gitignore` esconde não aparece na conferência.
- Mudou o texto de uma skill? A medida deixa de valer para ela.
