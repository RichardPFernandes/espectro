---
name: modelar
description: Propõe o modelo de dados de uma tarefa (tabelas, relações e índices) e desenha o diagrama ER antes do código. A pessoa aprova, corrige ou dispensa, e só depois roda /espectro:entregar.
disable-model-invocation: true
argument-hint: "[caminho da spec] | aprovar [spec] | dispensar [spec] <motivo>"
---

Pedido: $ARGUMENTS

A spec é o arquivo do pedido; sem caminho, `SPEC.md`. O modelo fica ao lado dela: `SPEC.md` → `SPEC.modelo.md`.
`modelo.js` é `node "${CLAUDE_PLUGIN_ROOT}/scripts/modelo.js"`.

**Se o pedido é `aprovar` ou `dispensar`:** rode `modelo.js aprovar <spec>` ou
`modelo.js dispensar <spec> --motivo="<motivo da pessoa>"`, diga o resultado e pare. Deu certo: o próximo
passo é `/clear` e `/espectro:entregar <spec>`. Deu erro: diga o motivo. Aprovar e dispensar são da pessoa: nunca rode um dos dois sem esse pedido.

1. Leia a spec, as regras do projeto (`CLAUDE.md`) e como o banco é hoje: migrations, entidades e as consultas
   que a tarefa toca. Tabela que já existe entra com os nomes e tipos do código, não de memória.
2. Se nenhum critério cria nem muda tabela, coluna, relação, índice ou restrição do banco, não escreva arquivo: termine com `SEM MODELO: <motivo>`.
3. Escreva o modelo, no formato abaixo. Só as tabelas que a tarefa cria ou muda e as vizinhas ligadas a elas; da
   vizinha, só a chave e as colunas que a tarefa usa. Pense em:
   - o que identifica cada linha na vida real (e vira `UNIQUE`), o que pode ser nulo e o que o banco deve recusar;
   - dado repetido em duas tabelas: só com motivo escrito;
   - o que acontece com os filhos quando o pai é apagado, e com os dados que já existem;
   - um índice para cada consulta da tarefa e para cada FK usada em busca ou em exclusão, e nenhum a mais. O da PK, do
     `UNIQUE` e de outra restrição já conta.
4. Rode `modelo.js desenhar <spec>`. `FORMA`: corrija e repita.
5. Termine a resposta com o desenho que o script imprimiu, inteiro, num bloco de código; até 3 linhas com o que mais
   vale a pessoa olhar; as perguntas, se houver; e a última linha:
   `ESPERANDO APROVAÇÃO: /espectro:modelar aprovar <spec>, ou diga o que mudar`.
   Se a pessoa pedir mudança, corrija o arquivo e volte ao passo 4.

Não escreva migration, entidade nem outro código, e não mude a spec. Dúvida que muda o modelo e que a spec não
responde vai em `## Perguntas`; o resto, decida e escreva em `## Decisões`.

````markdown
# Modelo de dados: <tarefa>

Banco: <qual e versão, e de onde você tirou>

## Diagrama

```mermaid
erDiagram
    cliente ||--o{ pedido : "faz"
    cliente {
        bigint id PK
    }
    pedido {
        bigint id PK
        bigint cliente_id FK "cliente.id, não nulo"
        numeric total "12,2, não nulo"
        timestamptz criado_em "não nulo"
    }
```

## O que muda

- nova: `pedido` <para que serve; o que acontece com os dados que já existem, se houver>
- existe: `cliente`

## Índices e restrições

- `pedido (cliente_id, criado_em)`: lista os pedidos do cliente, do mais novo (AC-01)

## Decisões

- <o que escolheu e por quê>. Alternativa: <outra forma>, melhor quando <situação>.

## Perguntas

- <só o que a spec não responde; sem dúvida, tire a seção>
````

O script pede: tipo sem vírgula nem espaço (Mermaid mais antigo não desenha; a precisão vai na nota); toda tabela com `PK`; a nota de cada `FK` começando pelo destino (`"tabela.coluna"`), com a relação
desenhada; N:N só com tabela de ligação, em que a coluna pode ser `PK, FK`; uma relação para cada
`FK`; em 1:1, a `FK` também `UK` ou `PK`; toda tabela do diagrama em `O que muda`, como `nova`, `muda` (diga o quê),
`sai` ou `existe`; nas seções de lista, só itens.
