# Medida da `planejar`

Regras em [CRITERIO.md](CRITERIO.md). Três sessões do Claude Code, só com a skill, com teto de US$ 3 cada (`--max-budget-usd`).

```
cd ~/Workspace/espectro-pilot/prova-f7-5-planejar-2
node prova.js ensaio      # monta tudo e confere, sem chamar o Claude (grátis)
node prova.js rodar       # as 3 sessões, ao mesmo tempo; GASTA DA CONTA
node prova.js resultado
```

Precisa do Node 20 ou mais novo. Tudo fica em `../prova-f7-5-rodadas-2`. `lacunas.json` é o gabarito: as sessões não podem ler esta pasta.
Sessão interrompida é refeita ao rodar de novo; as que terminaram não.
