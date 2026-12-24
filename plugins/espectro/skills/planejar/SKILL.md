---
name: planejar
description: Transforma um desenho aprovado no canvas em ticket com critérios de aceite, para a pessoa aprovar antes do código. Depois, /espectro:entregar implementa.
disable-model-invocation: true
argument-hint: "<desenho.html ou pasta do desenho> [o que a tela precisa resolver]"
---

Pedido: $ARGUMENTS

Você escreve o ticket de uma tela. **Não mude código.** Outra sessão implementa e só vê o ticket: o que
não estiver nele se perde. Trabalhe nesta sessão, sem subagente.

O desenho é a página exportada do canvas (`.html`), com a imagem (`.png`) e o `origem.json` ao lado. Pasta
com mais de uma tela e pedido que não diz qual: pergunte. Só o link do canvas, sem os arquivos: diga que
falta exportar e pare. Sem `origem.json`, ou se o script sair com 2, diga o motivo e pare: não crie nem edite
o desenho.

1. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket.js" desenho <arquivo.html>` e olhe a imagem. Ele dá as
   partes da tela, os textos e os botões; não leia o `.html` inteiro. Textos e números do desenho são exemplo.
2. Leia as regras do projeto (`CLAUDE.md`), a tela que existe hoje e de onde ela tira os dados.
3. Diga qual situação o desenho mostra (que parada, que estado, que ação) e ache a mesma no código. Se há mais
   de uma parecida, vale a que os textos do desenho nomeiam e que acontece hoje, não uma atrás de flag desligada.
   Depois, para cada informação e cada botão, ache quem **grava** o dado ou faz a ação. Três respostas: já existe
   (diga onde); dá para calcular do que é gravado (diga de quê); ninguém grava. Antes de escrever "ninguém grava",
   abra o esquema do estado e o registro de eventos do projeto e procure por quem escreve, não só por quem lê.
4. Escreva `TICKET.md` na pasta acima da pasta do desenho, com a forma abaixo. Se já houver um lá, de outro
   trabalho, não mexa nele: use `TICKET-<tela>.md`.
   - Todo dado que ninguém grava entra na lista, com o que a tela mostra no lugar. Nunca número inventado,
     zero ou espaço vazio. Passar a gravar é outro ticket, a não ser que o pedido inclua.
   - Botão que abre algo que o desenho não mostra: escreva o que abre, se o código já tem, ou deixe fora.
   - Critério descreve o que a pessoa vê ou o que acontece, e dá para provar com teste. Cubra também: sem
     dado, dado que falha ao carregar e texto longo. Aparência vai num critério só, medido pelo script de
     comparação de telas do projeto; se não houver, a pessoa compara com a imagem.
   - De 5 a 10 critérios. Passou disso, a tela pede dois tickets: diga onde cortar.
   - Escolha que muda o que a pessoa vai ver é dela, com a sua recomendação, no máximo 3. Escreva os
     critérios já com a recomendação. Decisão técnica é de quem implementa: não escreva plano de código.
5. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket.js" conferir <TICKET.md>` e corrija até sair 0.
6. Termine com até 8 linhas: o caminho do ticket, o que do desenho fica de fora, as decisões com a sua
   recomendação e, na última, `ESPERANDO APROVAÇÃO`. Se a pessoa pedir ajuste, mude o ticket e volte ao
   passo 5. A aprovação é dela: rodar `/espectro:entregar <caminho do ticket>`, em sessão limpa.

```markdown
# <o que a pessoa passa a conseguir fazer>

![Desenho](referencia/<tela>.png)

Desenho: [<tela>](referencia/<tela>.html), versão <versão do canvas>. Textos e números são de exemplo.

## Para aprovar

<até 5 linhas: o que muda para quem usa, o que do desenho não vem agora e as decisões, com a recomendação>

## Objetivo

## Do desenho para o código

| Parte | O que mostra | De onde vem | Critério |
| -- | -- | -- | -- |
| `<data-parte>` | | <arquivo ou rota> | <AC-01, ou "fora: motivo"> |

<uma linha por parte, só com o nome na primeira coluna e nenhuma coluna vazia>

## O que ainda não é gravado

<se tudo já é gravado, troque a tabela por "Nada: o que você verificou">

| No desenho | O que falta | O que a tela mostra no lugar |
| -- | -- | -- |
| | <o que falta e onde você procurou> | |

## Critérios de Aceite

- AC-01: <…>

## Restrições

<o que não pode mudar, a flag, o comando de teste, os testes que limitam a mudança (teto de linhas, registro de
flags) e o que fica fora do escopo>

## Processo

<nível e regras do projeto que valem para este ticket. O ticket e o desenho não entram no repositório>
```
