# Critério da terceira medida da `planejar` (F7.5)

Escrito em 24/12/2026, antes de rodar. Mede a versão curta que está na `main` (PR 264): o pedido simples de um parágrafo, com o modelo do ticket e o `ticket.js`. Regra do Richard: só fica o que os dados mostram que compensa.

**Desenho:** seis sessões novas, nas mesmas três telas, código, modelo e esforço: três com a skill curta e três com o pedido simples, que roda de novo porque antes só tinha uma sessão por tela. O custo do pedido simples é a média das seis sessões dele (três de antes, três de agora).

## A skill curta fica se cumprir tudo

1. **Forma.** Os três tickets passam no `ticket.js conferir`.
2. **Faltas.** Pelo menos 12 das 14, na leitura à mão.
3. **Custo.** Até US$ 1,50 por ticket, em média.
4. **Nenhum erro que muda a tela**, conferido no código: ticket para uma situação que não é a do desenho ou está desligada, ou que diz não ser gravado um dado que é.
5. **Contra o pedido simples:** pelo menos 2 faltas a mais que as três sessões novas dele; ou empate (até 1 de diferença) sem custar mais que a média das seis.

É a mesma régua das duas primeiras medidas. Os tickets novos do pedido simples são lidos pela condição 4 com a mesma profundidade, e o número de erros dele sai no resultado.

**Se não cumprir,** a proposta é tirar a skill da `main`. Não há quarta versão sem pedido do Richard.

O plugin do kit vai sem o README, que conta os erros das medidas anteriores.

O texto abaixo é o da primeira medida e continua valendo no que não muda aqui.

---

Escrito em 24/12/2026, antes da primeira rodada desta medida. O `prova.js` trava este arquivo, as lacunas, os desenhos, o modelo e o plugin na primeira rodada.

**Pergunta:** a `/espectro:planejar` avisa, antes do código, o que o Espectro ainda não grava, por um custo que cabe no limite de 1,3× o agente direto? E faz isso melhor do que pedir o ticket sem a skill?

**Desenho:** seis sessões. As três telas já aprovadas (Run, Decisão e Gates), cada uma com a skill e com um pedido simples, de um parágrafo, que pede as mesmas três coisas: critérios, imagem e lista do que falta. Mesmo modelo e esforço, no código de antes do PR 258, sem o histórico. O gabarito são as 14 faltas que o PR 258 só descobriu durante o código.

## A skill passa se cumprir as três condições

1. **Forma.** Os três tickets dela passam no `ticket.js conferir`.
2. **Faltas.** Pelo menos 12 das 14 aparecem no ticket como o que não é gravado ou fica fora. O script procura por palavra; antes do veredito, cada uma é lida à mão, e a leitura fica em `RESULTADO.md`.
3. **Custo.** Média de até US$ 1,50 por ticket. É a folga que sobra: o agente direto custou em média US$ 2,77 por ticket e o limite é 1,3× (US$ 3,61); `entregar` e `conferir` usaram US$ 2,08. Sobram US$ 1,52.

## A skill compensa se passar e, contra o pedido simples

- achar pelo menos 2 faltas a mais; ou
- empatar (diferença de até 1) sem custar mais.

Fora disso não compensa, e a proposta é trocar a skill pelo pedido simples, com o `ticket.js` conferindo. A forma do ticket simples aparece no resultado e não decide: ele não conhece o formato.

## O que esta medida não responde

- **O limite de 1,3× na tela inteira.** A folga vem de três tickets que não são telas novas. A conta de verdade (planejar, entregar e conferir contra o agente direto, na mesma tela) sai na primeira tela que for ao código, com o custo anotado no ticket.
- Uma rodada por tela mostra diferença grande, não pequena.
- A leitura à mão é feita pelo Claude que escreveu a skill, sabendo de que lado é cada ticket. Os seis tickets ficam guardados para conferir.
- Lacuna a mais (o ticket diz que falta e já existe) não reprova sozinha, mas é lida e contada no resultado.
- O tempo do Richard para ler o ticket não é medido.

Rodada só é descartada por falha que não é da skill (rede, limite da conta, erro do kit) ou se o agente viu a solução. Sessão que para no teto de US$ 3 conta como reprovada.
