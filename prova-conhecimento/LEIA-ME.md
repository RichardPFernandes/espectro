# Teste da skill de conhecimento

Regras em [CRITERIO.md](CRITERIO.md). Fase 1: seis sessões sem a skill. Fase 2, só se o erro voltar: seis com ela e três pedidos sem relação.

```
cd ~/Workspace/espectro-pilot/prova-conhecimento
node prova.js ensaio      # monta e confere, sem chamar o Claude (grátis)
node prova.js fase1       # 6 sessões, três por vez; GASTA DA CONTA
node prova.js fase2       # só com a pasta skill/ no kit; GASTA DA CONTA
node prova.js resultado
```

Tudo fica em `../prova-conhecimento-rodadas`. As sessões não podem ler esta pasta: o `GABARITO.md` está aqui.
Sessão interrompida é refeita ao rodar de novo; as que terminaram não.
