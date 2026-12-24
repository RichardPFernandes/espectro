# Plugin `espectro`

Duas skills do Claude Code para entregar uma tarefa com critérios de aceite, à mão, em duas sessões. São as
mesmas que o executor do Espectro 2 deve chamar (Fase 7 do [roadmap](../../roadmap/fase-7-espectro-2/FASE.md)).

| Comando | O que faz |
| -- | -- |
| `/espectro:entregar [spec]` | plano de até 5 linhas, código e testes, numa sessão |
| `/espectro:conferir [spec]` | em sessão limpa, prova cada critério; um script lê os relatórios de teste e dá PASS ou FAIL |
| `/espectro:entregar corrigir` | na sessão da entrega, corrige só o que a conferência apontou |

## Usar

1. Num repositório git, com `git status` limpo, escreva a tarefa em `SPEC.md`, com os critérios em itens de lista:
   `- AC-01: …`. O que já estava mudado entraria na entrega.
2. Abra `claude --plugin-dir <este repositório>/plugins/espectro` e rode `/espectro:entregar`.
3. `/clear` e `/espectro:conferir`. Se reprovar, volte à primeira sessão (`/resume`) e rode `/espectro:entregar corrigir`.

A conferência grava em `.espectro/`, que o git ignora. Nenhuma das duas faz commit nem push.

## Limites

- Medidas em 23/12/2026: [0,75× o agente direto](../../roadmap/DADOS.md#medida-das-skills-à-mão-f71), sem perder teste.
- Ainda não se sabe se a `conferir` pega tantos erros quanto a revisão comum. Em mudança de risco, rode também uma revisão.
- Arquivo que o `.gitignore` esconde não aparece na conferência.
- Mudou o texto de uma skill? A medida deixa de valer para ela.
