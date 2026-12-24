---
name: planejar
description: Transforma um desenho aprovado no canvas em ticket com critérios de aceite, para a pessoa aprovar antes do código. Depois, /espectro:entregar implementa.
disable-model-invocation: true
argument-hint: "<desenho.html ou pasta do desenho> [o que a tela precisa resolver]"
---

Pedido: $ARGUMENTS

Escreva um ticket para levar ao código a tela desenhada no `.html` do pedido (a imagem está ao lado, em `.png`). Outra
sessão vai implementar só com esse ticket. Ele precisa ter critérios de aceite (`- AC-01: …`), a imagem de referência e a
lista do que o desenho mostra e o projeto ainda não faz ou não grava. Não mude código.

- **Antes:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket.js" desenho <arquivo.html>` lista as partes, os textos e os botões da
  tela; não precisa ler o `.html` inteiro. O ticket cita cada parte. Se faltar o `.html`, o `.png` ou o `origem.json`
  (o script avisa `sem origem.json` e sai com 0), ou se ele sair com 2, diga o motivo e pare: não crie nem edite o desenho.
  Pasta com mais de uma tela e pedido que não diz qual: pergunte.
- **Onde:** `TICKET.md`, na pasta acima da pasta do desenho, com a forma abaixo e os critérios já escritos com a sua recomendação.
  Se já houver um lá, de outro trabalho, não mexa nele: use `TICKET-<tela>.md`.
- **Depois:** `node "${CLAUDE_PLUGIN_ROOT}/scripts/ticket.js" conferir <TICKET.md>`, e corrija até sair 0.
- **Fim:** até 8 linhas com o caminho do ticket, o que do desenho fica de fora, as decisões com a sua recomendação e, na
  última, `ESPERANDO APROVAÇÃO`. Se a pessoa pedir ajuste, mude o ticket e confira de novo. A aprovação é dela: rodar
  `/espectro:entregar <caminho do ticket>`, em sessão limpa.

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
