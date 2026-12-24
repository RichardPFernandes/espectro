# Critério do teste da skill de conhecimento "onde o Espectro grava cada dado"

Escrito em 24/12/2026, antes de rodar. Autorizado pelo Richard no cartão "Testar uma skill primeiro": até 12 sessões, trava em US$ 25, e parar em cerca de US$ 8 se o erro não voltar sem a skill.

**O erro:** nas duas primeiras medidas da `planejar`, tickets diziam que o Espectro não grava um dado que ele grava. A tela entregue sairia sem um dado que existe.

**Pergunta:** uma skill que só ensina onde cada dado fica, carregada pelo próprio Claude quando precisa, acaba com esse erro?

**Desenho:** três telas novas, que não geraram a ideia da skill (Runs, Paradas e Cadeia de prova), no código da `main` de hoje (87be7cc, sem a pasta `plugins/`). O mesmo pedido simples nas duas pontas, mesmo modelo e esforço, duas sessões por tela em cada ponta: 6 sem a skill e 6 com ela.

## O que conta como erro

O ticket afirma que um dado mostrado no desenho não é gravado, não existe ou precisa de gravação nova, e o código da `main` grava esse dado ou já o calcula. Vale para os itens do `GABARITO.md` e para qualquer outro dado da tela que a leitura confirme no código.

- Dizer que o dado existe mas a tela ou a rota não existe: não é erro.
- Dizer que é gravado só em parte, quando é só em parte: não é erro.
- Dizer que existe um dado que não é gravado: erro de outro tipo, contado à parte.

Cada erro sai no resultado com a frase do ticket e a linha do código. A unidade é a sessão: errou se tem pelo menos um.

## Fase 1: 6 sessões sem a skill

Segue para a fase 2 só se pelo menos 4 das 6 sessões errarem. Com 3 ou menos, o teste para e a skill não é escrita.

## Fase 2: 6 sessões com a skill, e 3 pedidos sem relação

A skill é escrita depois da fase 1, sem copiar trecho dos tickets, e fica na pasta `.claude/skills/` da cópia do repositório. O pedido não fala dela.

A skill compensa se cumprir tudo:

1. No máximo 1 das 6 sessões com ela erra.
2. Nenhum tipo de erro novo, que não apareceu sem ela.
3. Ela é carregada em pelo menos 5 das 6 sessões e em nenhum dos 3 pedidos sem relação.
4. O custo médio por sessão sobe no máximo 10%.

Na leitura, os 12 tickets são misturados e recebem letras. A lista de quem é quem só é aberta depois do veredito de cada um.

## Limites

- Trava de US$ 25 na soma das duas fases: o script não começa um lote que possa passar dela.
- Teto de US$ 2,50 por ticket e de US$ 0,50 por pedido sem relação. Sessão que para no teto conta como sessão com erro.
- Sessão só é descartada por falha que não é do teste (rede, limite da conta, erro do kit) ou se leu a solução. O gasto dela conta na trava.
- Seis sessões por lado mostram diferença grande, não pequena.
- Quem lê é o Claude que escreve a skill. As letras reduzem o viés, mas um ticket pode denunciar o lado pelo texto. Os tickets ficam guardados para conferir.
- O kit não muda depois da primeira sessão. A pasta da skill entra na fase 2 e trava na primeira sessão dela.
