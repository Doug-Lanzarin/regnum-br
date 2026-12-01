# Regnum BR

Contador de respawn dos chefes de Regnum. Cada chefe volta a nascer **61 horas** depois do último spawn.

| Chefe | Reino | Último spawn registrado |
|---|---|---|
| Evendim | Syrtis | 20/11, 17:58 |
| Thorkul | Alsius | 20/11, 04:00 |
| Daen Rha | Ignis | 18/11, 15:12 |

Os horários estão no fuso de Brasília (UTC-3) e ficam definidos em `src/bosses.js`.

## Funcionalidades
- Contagem regressiva ao vivo em cada card, com retrato e cor do reino
- Destaque para o chefe que reaparece primeiro e lista de próximos horários em cada card
- A contagem parte sempre dos horários fixos acima, somando 61 horas a cada ciclo
- Barra de navegação flutuante com as abas Início, Épicos, Crafting, Audr e Items
- Aba Audr (só de sexta 12:00 a domingo 16:00, horário de Brasília): mapa com uma única marcação compartilhada, salva no Upstash Redis pela função `api/audr.js`
- Aba Items com navegação em lista: Jóias, Armaduras e Armas
- Jóias → Warmaster: joias de cada reino (Alsius, Ignis, Syrtis), dados em `src/joias.js`
- Armaduras e Armas → Champion: peças por classe, dados em `src/champion.js`
- Armaduras → Magnanita: peças por classe com crafting e custo, dados em `src/magnanita.js`
- Armaduras → Mercenário: peças de Guerreiro, Arqueiro e Mago, dados em `src/mercenario.js`
- Armas → Épicos: armas de Daen Rha, Evendim e Thorkul, dados em `src/epicWeapons.js`
- Armas → Magnanita: armas de Arqueiro, Mago, Bárbaro e Cavaleiro (Nível 55 Arcano e Nível 45 Artesão), dados em `src/magnanitaWeapons.js`
- Armas → Chefes: armas de chefes por reino e por chefe, dados em `src/bossWeapons.js`
- Jóias → Épicos: joias de Daen Rha, Evendim e Thorkul, dados em `src/epicJewels.js`
- Jóias → Algaros (Gold): joias compradas com gold, dados em `src/algarosJewels.js`
- Jóias → Halloween: amuletos de Vare Eidahan, dados em `src/halloweenJewels.js`
- Calculadora de materiais na aba Crafting (escolhe o tipo e o material atual da armadura e soma os materiais brutos até Xymerald), lógica em `src/craftCalc.js`
- Aba Crafting com as receitas (dados em `src/crafting.js`): ao tocar numa receita, abre a probabilidade de êxito, o tempo para craftar e os materiais necessários
- Contador de reset do Xymerald na aba Início (a cada 23 horas, mesma regra do Regnum Warlords, horário de Brasília)
- Mapa de guerra na aba Início (servidor Ra), com dados lidos direto do site oficial championsofregnum.com pela função `api/wz.js` e atualizados a cada minuto
- Layout responsivo para computador e celular

## Como rodar
```bash
npm install
npm run dev      # desenvolvimento
npm run build    # gera a pasta dist/
```

Na Vercel, a pasta `api/` vira a função serverless `/api/wz` automaticamente. Em outro servidor estático o mapa continua aparecendo, mas a lista de fortes e gemas depende dessa função.


## Banco de dados do Audr

A marcação da aba Audr fica num banco **Upstash Redis** conectado ao projeto pela Vercel
(Storage → Upstash → Redis → Connect ao `regnum-br`). A função `api/audr.js` lê as variáveis
`*_REST_API_URL` e `*_REST_API_TOKEN` criadas pela integração (qualquer prefixo, ex.: `KV_`).
Para conferir, abra `/api/audr` no site: deve aparecer `"persistent":true`.

## Logs da guerra (monitor local)

No fim da aba Início, o card "Logs da guerra" lê um monitor que roda no seu PC
(`LOCAL_MONITOR_URL = 'http://127.0.0.1:3030'`, em `src/hooks/useLocalMonitor.js`).
Código em `src/components/LocalWarLog.jsx`.

- Só consulta o monitor no navegador onde ele foi **ativado**: abra uma vez
  `https://regnum-br.vercel.app/?monitor=1` (desativa com `?monitor=0`). Em `localhost` fica sempre ativo.
  Assim os outros visitantes não recebem o pedido de permissão de "rede local" do Chrome.
- Se o monitor não responder em 2 s, o card simplesmente não aparece.
- Atualiza a cada 30 s com a página visível.

### Logs da guerra em qualquer aparelho (`/api/warlog`)

O PC que roda o monitor envia o estado dele para o site a cada 30 s, e o card passa a abrir em
qualquer celular ou computador (os dados ficam no mesmo Upstash Redis do Audr).

1. Na Vercel, em Settings → Environment Variables, crie `WARLOG_TOKEN` com uma chave longa e
   aleatória e faça um redeploy.
2. No PC do monitor, rode `tools/push-warlog.mjs` (Node 18+) com a mesma chave:
   `WARLOG_TOKEN=sua-chave node tools/push-warlog.mjs`
   (PowerShell: `$env:WARLOG_TOKEN="sua-chave"; node tools/push-warlog.mjs`).

O script só envia quando algo muda (e um sinal de vida a cada 5 min), para economizar o Redis.
Se o PC desligar, o card mostra os últimos dados com o selo "monitor offline".
