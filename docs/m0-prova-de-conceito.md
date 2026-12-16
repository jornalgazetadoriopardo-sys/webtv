# M0: prova de conceito

Roteiro para responder às cinco perguntas da seção 14 da [especificação](especificacao-v1.md) com medições de verdade, usando um Android e um iPhone. O código em `poc/m0/` é descartável: serve para medir, e o que der certo vira a base da M1 (que será em TypeScript).

> **Situação em 16/12/2026:** ainda sem domínio e com o iPhone em espera. Por enquanto o teste é só com Android, no modo sem HTTPS (abaixo). As perguntas 1 (parte iPhone) e 2 ficam para quando houver domínio.

Ao terminar, preencha a seção **Resultados** no fim deste arquivo e **pare para revisar antes de seguir para a M1**.

## O que já foi testado sem celular

Em uma máquina Linux, sem celular e sem OBS, com `npm run m0:teste` (um Chromium com câmera simulada faz o papel do celular) e a câmera falsa:

| Item | Resultado |
|---|---|
| Entrada pelo endereço `/cam?t=<código>`, lugar entregue pelo servidor | ok, vídeo no MediaMTX 0,6 s depois de abrir a página |
| Recarregar a página volta ao mesmo lugar | ok |
| Vídeo em H.264 publicado por WHIP, através do proxy HTTPS do app | ok |
| `maxBitrate` aplicado com `setParameters` | ok (6 Mb/s lido de volta) |
| Telemetria a cada segundo, gravada em arquivo | ok |
| Viewer (WHEP) toca o celular e a câmera falsa 1080p30 | ok, buffer de recepção de 15 a 20 ms |
| Viewer sem sinal mostra a tela neutra com o nome da câmera | ok |
| Recusas: sem código, painel e WHEP pelo endereço da rede | ok (403 e 404) |
| Câmera falsa → MediaMTX → viewer, atraso pelo relógio na imagem | cerca de 70 ms |
| Repasse para dois destinos simulados; derrubar um não afeta o outro, e ele volta sozinho | ok, volta em cerca de 5 s |

Nada disso responde às perguntas da M0, que dependem de celulares, Wi-Fi, OBS no Windows e das plataformas de verdade. Mostra que o kit funciona.

## Preparar o computador (Windows)

1. Node.js LTS (22 ou mais novo) e OBS Studio 30 ou mais novo.
2. No OBS: Ferramentas → Configurações do servidor WebSocket → ativar, anotar a senha.
3. Cabo de rede no computador, Wi-Fi 5 GHz do roteador da transmissão para os celulares, isolamento entre clientes desligado.
4. Reserve um IP fixo para o computador no roteador (por exemplo `192.168.8.10`).
5. Firewall do Windows: liberar entrada em **TCP 443** (ou **TCP 8080** no modo sem domínio) e **UDP 8189**, só para rede privada. Na primeira vez que o Node e o MediaMTX abrirem, o Windows pergunta: marque "Redes privadas".
6. Na pasta do projeto, dar dois cliques em `iniciar-m0.bat`. Na primeira vez ele instala as dependências e baixa MediaMTX e FFmpeg, conferindo o SHA-256 de cada arquivo.

Variáveis opcionais (defina antes de `npm run m0`):

| Variável | Para quê | Padrão |
|---|---|---|
| `MESA_HOST` | Nome que vai no QR, por exemplo `mesa.dominio.com.br` | IP da rede |
| `MESA_IP` | IP da rede, se a detecção automática errar a placa | primeira placa IPv4 |
| `MESA_HTTPS_PORT` | Porta para os celulares | 443 (8080 sem HTTPS) |
| `MESA_SEM_HTTPS` | `1` liga o modo de teste sem domínio, só Android | desligado |
| `MESA_HTTP_PORT` | Porta local do painel e dos viewers | 8787 |
| `MESA_CODIGO` | Código do evento no QR | sorteado a cada início |
| `MESA_CERT`, `MESA_KEY` | Certificado e chave | `certs/cert.pem`, `certs/key.pem` |
| `OBS_SENHA` | Senha do obs-websocket (scripts `m0:obs`) | nenhuma |

## Certificado

### Enquanto não há domínio: Android sem HTTPS (só teste)

1. No computador: dois cliques em `iniciar-m0-android-sem-dominio.bat` (ou `MESA_SEM_HTTPS=1 npm run m0`). O terminal mostra o endereço, algo como `http://192.168.8.10:8080`.
2. No Chrome do Android, abra `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, ative a opção, escreva o endereço do passo 1 (só o começo, sem `/cam`) e toque em "Relaunch".
3. Leia o QR do painel. A câmera abre normalmente.

O vídeo continua criptografado (o WebRTC sempre é); só a página vai sem HTTPS. As medições das perguntas 1, 3, 4 e 5 valem do mesmo jeito. Não serve para iPhone nem para ajudantes: é só para destravar os testes.

Se o endereço do computador mudar, a opção do Chrome precisa ser editada. Por isso vale reservar o IP no roteador.

### Com domínio

A pergunta 2 testa justamente isto. Dois caminhos:

**A. Domínio próprio com Let's Encrypt (o que a spec propõe).**

1. No DNS do domínio, crie `mesa.<dominio>` tipo A apontando para o IP fixo do computador (`192.168.8.10`).
2. Emita o certificado por desafio DNS-01, em qualquer máquina com internet. Exemplo com o certbot e registro TXT manual:
   `certbot certonly --manual --preferred-challenges dns -d mesa.<dominio>`
3. Copie `fullchain.pem` para `certs/cert.pem` e `privkey.pem` para `certs/key.pem`.
4. Rode com `MESA_HOST=mesa.<dominio>`.

**B. Só para desenvolvimento: `mkcert`.** `mkcert -install`, depois `mkcert -cert-file certs/cert.pem -key-file certs/key.pem 192.168.8.10`, e instale a autoridade do mkcert em cada aparelho de teste. No iPhone também é preciso ativar a confiança total em Ajustes → Geral → Sobre → Ajustes de Confiança de Certificado. Não serve para ajudantes; serve para não travar a pergunta 1 enquanto o domínio não sai.

## Ferramentas do kit

| Comando | O que faz |
|---|---|
| `npm run m0` | Sobe o MediaMTX e o servidor. Painel em `http://127.0.0.1:8787/painel`, com o QR. |
| `npm run camera-falsa -- cam5 1080` | Padrão de teste com relógio e bip, sem celular. |
| `npm run m0:obs -- preparar 4` | Cria no OBS as cenas `M0 NAV CAM 1..4` (fonte de navegador, WHEP) e `M0 RTSP CAM 1..4` (fonte de mídia, RTSP). Não toca em outras cenas. |
| `npm run m0:obs -- corte nav 20` | Alterna 20 vezes entre CAM 1 e CAM 2 e mede o tempo de cada corte. Também `corte rtsp`. |
| `npm run m0:obs -- desempenho 120` | Registra CPU do OBS, tempo de renderização e quadros perdidos. |
| `npm run m0:repasse` | Um FFmpeg por destino, copiando o programa. Destinos em `poc/m0/resultados/destinos.json`. |
| `npm run m0:teste` | Teste de fumaça sem celular (precisa de Chromium e Playwright). |

Tudo o que é medido vai para `poc/m0/resultados/` (fora do git): telemetria dos celulares, cortes, desempenho, repasse.

## As cinco perguntas

### 1. Android e iPhone publicam 1080p30 em H.264? O que chega de fato?

1. Abra o painel e leia o QR com cada aparelho, no navegador padrão (Chrome no Android, Safari no iPhone).
2. Deixe cada um 5 minutos em **Alta**, filmando algo com movimento (a rua, uma TV ligada).
3. Anote do painel: codec, "Câmera entrega" (o que `getUserMedia` deu), "Sai" (o que o codificador mandou), qps, enviando e limitação.
4. Repita em **Média** e **Baixa** pelo seletor do celular.
5. Teste também: bloquear a tela e voltar, receber uma ligação (iPhone), trocar de aba. Anote se reconecta sozinho e quanto tempo leva.

Fique de olho em: H.264 de fato (e não VP8) no Safari; `limitação = bandwidth` com o alvo não sendo atingido (indica que o bitrate não pegou); `limitação = cpu` (aparelho esquentando); resolução abaixo da pedida.

### 2. O certificado em domínio próprio funciona nos dois, inclusive sem internet no roteador?

1. Com internet no roteador: os dois abrem `https://mesa.<dominio>/cam?t=…` sem nenhum aviso?
2. Tire o cabo de internet do roteador. Esqueça a rede no celular e conecte de novo. Abre?
3. Se não abrir sem internet: cadastre `mesa.<dominio>` → `192.168.8.10` no DNS local do roteador e repita.
4. Se não abrir nem com internet: o roteador pode estar barrando respostas DNS com IP privado ("DNS rebinding protection"). Anote o modelo do roteador e a opção que resolveu.

### 3. No OBS: fonte de navegador (WHEP) ou fonte de mídia (RTSP)?

1. Quatro câmeras no ar (celulares, ou celulares mais câmeras falsas).
2. `npm run m0:obs -- preparar 4`.
3. Para cada família de cena (NAV e RTSP), com só ela aberta:
   - Atraso: celular filmando `http://127.0.0.1:8787/relogio` em tela cheia em outro monitor. No OBS, tire um print da prévia com o relógio filmado e o relógio real lado a lado (ou use o viewer com `?relogio=1`). Faça 5 prints.
   - Uso de máquina: `npm run m0:obs -- desempenho 120`, mais o Gerenciador de Tarefas (CPU total e GPU).
   - Corte: corte 20 vezes à mão entre CAM 1 e CAM 2 olhando o programa. Teve tela preta, quadro congelado ou piscada?
4. Atenção à fonte de mídia: ela tende a acumular buffer. Se o atraso crescer com o tempo, anote.

### 4. Atraso da câmera ao programa e do comando de corte

1. Atraso da câmera: o da pergunta 3, medido no **programa** (não só na prévia). Meta: abaixo de 300 ms.
2. Corte: `npm run m0:obs -- corte nav 50` e `corte rtsp 50`. O script mede a resposta do websocket e o evento de troca de cena. Meta: até 150 ms. Os relatos de dois segundos de demora costumam vir de fontes que recarregam ao entrar em cena; as cenas da M0 são criadas com isso desligado. Confira a olho que a imagem troca junto com o evento.

### 5. A cadeia aguenta 20 minutos no YouTube (não listada) e no Facebook (restrita)?

1. Configure no OBS: Transmissão → Serviço personalizado → `rtmp://127.0.0.1:1935`, chave `program`. Saída: 1080p30, H.264, CBR 6000 kbps, quadro-chave a cada 2 s, AAC 128 kbps 48 kHz.
2. Crie a transmissão não listada no YouTube e a restrita no Facebook, copie endereço e chave de cada uma para `poc/m0/resultados/destinos.json` (formato no topo de `poc/m0/repasse.mjs`; o Facebook usa `rtmps://`).
3. Inicie a transmissão no OBS, depois `npm run m0:repasse`.
4. Durante os 20 minutos: `npm run m0:obs -- desempenho 1200` em outro terminal. Corte entre câmeras de vez em quando.
5. No meio do teste, tire o cabo de internet por 30 s e devolva. Anote quanto cada destino demora para voltar.
6. Anote: quedas no registro do repasse, saúde da transmissão no YouTube Studio e no Facebook, quadros perdidos no OBS.

## Resultados

Preencher depois do teste de campo.

| Pergunta | Android (modelo, navegador) | iPhone (modelo, iOS) | Observações |
|---|---|---|---|
| 1. Codec, resolução, qps e bitrate reais em Alta | | | |
| 1. Em Média e Baixa | | | |
| 1. Reconexão (tela bloqueada, ligação, troca de aba) | | | |
| 2. Certificado com internet | | | |
| 2. Certificado sem internet | | | Roteador: |

| Pergunta | Fonte de navegador (WHEP) | Fonte de mídia (RTSP) |
|---|---|---|
| 3. Atraso câmera → prévia (5 medidas) | | |
| 3. CPU do OBS e total com 4 câmeras | | |
| 3. Tela preta ou piscada no corte? | | |
| 4. Atraso câmera → programa | | |
| 4. Corte: resposta e evento (p50, p95, máx.) | | |

| Pergunta | YouTube | Facebook |
|---|---|---|
| 5. 20 min sem queda? | | |
| 5. Tempo para voltar depois de 30 s sem internet | | |
| 5. Quadros perdidos no OBS (render, codificação) | | |

### Mudanças que os números pedem na especificação

(preencher)

### Premissas da seção 16 confirmadas

- [ ] Computador com Windows 10 ou 11 e codificador por hardware (qual?)
- [ ] Celulares Android e iPhone recentes, navegador padrão
- [ ] Domínio com DNS editável e roteador dedicado
- [ ] Quatro câmeras bastam para começar
- [ ] Uma pessoa opera tudo
