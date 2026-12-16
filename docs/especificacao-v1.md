# Mesa de Corte: especificação da versão 1

Documento de projeto para o Claude Code. Leia inteiro antes de planejar.
"Mesa de Corte" é nome provisório.

- Seções 1 a 4: o que é, para quem e o que foi decidido.
- Seções 5 a 11: como cada parte deve se comportar.
- Seções 12 a 16: como construir, testar e entregar.

---

## 1. Contexto

O cliente é um comunicador autônomo que transmite esportes amadores ao vivo no YouTube e no Facebook e se mantém vendendo anúncios. Ele trabalha sozinho ou com poucos ajudantes.

Esta ferramenta transforma celulares comuns em câmeras sem fio, reúne todas em um computador, deixa uma pessoa cortar entre elas e envia o resultado para YouTube e Facebook ao mesmo tempo.

É o primeiro módulo de uma plataforma de WebTV. Os módulos seguintes (site, placar e gráficos, gestão de anunciantes) estão fora desta versão. Dois pontos de encaixe nascem aqui para eles: uma camada de gráficos vazia por cima do vídeo (seção 8) e um registro de eventos da transmissão (seção 10).

### Quem usa

| Pessoa | Situação | O que precisa |
|---|---|---|
| Operador | Uma pessoa no computador, muitas vezes narrando ao mesmo tempo. Não é técnico de vídeo. | Botões grandes, atalhos de teclado, avisos claros com a ação sugerida ao lado. |
| Cinegrafista | Ajudante com o próprio celular, Android ou iPhone. | Entrar por QR code, sem instalar e sem configurar nada. |

---

## 2. Objetivos, limites e o que seria um fracasso

### Objetivos da versão 1

1. Um celular vira câmera em até 30 segundos, lendo um QR code, sem instalar aplicativo.
2. Quatro câmeras simultâneas em 1080p a 30 quadros (a tela comporta seis).
3. Atraso da câmera até o programa abaixo de 300 ms na rede local.
4. Corte com um clique ou uma tecla, efetivo em até 150 ms, sem tela preta.
5. O celular que está no ar mostra isso na tela (tally).
6. Uma única codificação sai para YouTube e Facebook ao mesmo tempo.
7. Falhas comuns se resolvem sozinhas: câmera que cai reconecta; se a câmera no ar cair, o programa troca para uma reserva; destino que cai volta sem derrubar o outro.
8. O operador nunca precisa abrir o OBS durante a transmissão.

### Fora da versão 1

Site, placar e gráficos, gestão de anunciantes, replay instantâneo, intercomunicação por voz, câmera remota por 4G, saída vertical, aplicativo nativo, gravação separada de cada câmera, contas de usuário, instalador, criação de eventos pela API do YouTube ou do Facebook.

### Seria um fracasso mesmo funcionando

- O cinegrafista precisar digitar endereço, aceitar aviso de segurança ou mexer em configuração.
- A ligação das câmeras depender da internet do local. A internet só deve ser necessária para enviar o programa.
- O operador precisar entender de codificação de vídeo para entrar no ar.

---

## 3. Abordagens consideradas

| | Abordagem | A favor | Contra |
|---|---|---|---|
| A | **OBS como motor de vídeo, com mesa própria por cima** (escolhida) | Codificação, mixagem de áudio e gravação já maduras; o esforço vai para o que é novo (câmeras, tela de corte, falhas). | Depende do OBS instalado e configurado pelo app. |
| B | Motor próprio no navegador (compor em canvas, codificar e enviar via FFmpeg) | Nenhuma dependência externa; controle total. | A parte frágil (codificar duas horas sem falhar, áudio, sincronismo) teria de ser construída e provada do zero. |
| C | Ferramentas prontas (VDO.Ninja mais OBS operado à mão) | Zero desenvolvimento. | O operador mexe no OBS; sem avisos de saúde, sem reserva automática, sem encaixe com a plataforma. Serve de plano B e de comparação. |

**Decisão confirmada pelo Rafael:** abordagem A. O motor fica atrás de uma interface (`VideoEngine`), para que a B possa substituí-la depois sem refazer a tela de corte nem a página da câmera.

---

## 4. Arquitetura

```
 CELULARES (navegador)                COMPUTADOR DO OPERADOR
 ┌─────────────┐   HTTPS + WSS        ┌───────────────────────────────────┐
 │ página /cam │ ───────────────────► │ Servidor do app (Node)            │
 │             │   página, entrada,   │  - telas e páginas                │
 │             │   tally, recados     │  - estado, regras, registro       │
 │             │                      │  - controla OBS, MediaMTX, FFmpeg │
 │             │   WebRTC (UDP)       ├───────────────────────────────────┤
 │             │ ───────────────────► │ MediaMTX                          │
 └─────────────┘   vídeo e áudio      │  cam1..cam6 ──WHEP──► OBS Studio  │
                                      │                        │ RTMP     │
                                      │  program ◄─────────────┘ local    │
                                      │     │                             │
                                      │  FFmpeg (um processo por destino) │
                                      └─────┼──────────────┼──────────────┘
                                            ▼              ▼
                                         YouTube        Facebook
```

### Peças

| Peça | Papel | Observações |
|---|---|---|
| Servidor do app | Serve as páginas, guarda o estado, aplica as regras, supervisiona os outros processos. | Node.js LTS, TypeScript. Único ponto que os celulares acessam por HTTPS. |
| MediaMTX | Recebe cada celular por WebRTC (WHIP) e redistribui (WHEP) para o OBS e para a tela do operador, sem recodificar. Recebe também o programa do OBS por RTMP local. | Binário único, sem dependências. O celular codifica uma vez só, não importa quantos assistem. Aceita também RTMP, SRT e RTSP, o que abre a porta para câmeras externas (seção 5.6). |
| OBS Studio | Motor de vídeo: compõe, mistura o áudio, codifica uma vez e grava. | Versão 30 ou mais nova. Controlado por obs-websocket 5, que já vem embutido. Fica minimizado. |
| FFmpeg | Um processo por destino, copiando o programa sem recodificar. | Cada destino cai e volta de forma independente. |

### Decisões já tomadas

1. **MediaMTX no meio, e não celular direto para o OBS.** Um só fluxo por celular atende OBS e mosaico, e o servidor expõe estado e gravação.
2. **Uma codificação, repasse por FFmpeg.** O OBS não envia para dois destinos por conta própria; o plugin que faz isso tem relatos de instabilidade. O repasse local é a receita documentada no fórum do OBS e nos dá estado e reconexão por destino.
3. **Tudo local.** Nenhum serviço de nuvem no caminho das câmeras.
4. **Windows primeiro.** Código específico de sistema fica isolado em um módulo `platform/`.

### Portas

| Porta | Uso | Visível na rede? |
|---|---|---|
| 443 TCP (configurável) | Servidor do app (HTTPS e WSS para os celulares) | Sim |
| 8189 UDP | Mídia WebRTC do MediaMTX | Sim |
| porta local do app (HTTP) | Tela do operador e páginas usadas pelo OBS | Só 127.0.0.1 |
| 8889 TCP | WHIP e WHEP do MediaMTX | Só 127.0.0.1 (o app faz proxy do WHIP para os celulares) |
| 1935 TCP | RTMP do MediaMTX (programa) | Só 127.0.0.1 |
| 9997 TCP | API de controle do MediaMTX | Só 127.0.0.1 |
| 4455 TCP | obs-websocket | Só 127.0.0.1 |

Configure `webrtcAdditionalHosts` do MediaMTX com o IP do computador na rede.

---

## 5. Câmeras (página do celular)

### 5.1 Entrada

1. O operador clica em "+ Câmera". A tela mostra um QR code grande com `https://<endereço>/cam?t=<código do evento>`. O mesmo QR serve para todos.
2. O celular abre a página, que pede permissão de câmera e microfone e orienta a deitar o aparelho.
3. O servidor entrega o próximo lugar livre (`cam1` a `cam6`). A câmera aparece no mosaico em até 5 segundos depois da permissão.
4. O celular guarda um identificador próprio (localStorage). Se a página recarregar ou a conexão cair, ele volta para o mesmo lugar e o mesmo nome.

### 5.2 Captura e envio

- Câmera traseira, 1920×1080 ideal, 30 quadros; se o aparelho não entregar, 1280×720.
- Vídeo em H.264 (preferência definida com `setCodecPreferences`), publicado por WHIP.
- Bitrate máximo definido explicitamente com `RTCRtpSender.setParameters` (sem isso o navegador limita bem abaixo do necessário). Confirme o valor real com `getStats`.
- Predefinições de qualidade: Alta (1080p, 6 Mbps), Média (720p, 3,5 Mbps), Baixa (540p, 1,5 Mbps). O operador troca à distância.
- `contentHint = "motion"` e preferência por manter a fluidez quando a rede apertar. Ajuste se os testes mostrarem resultado melhor de outro jeito.
- Áudio: desligado por padrão. Quando a câmera for a fonte de som ambiente, capturar com cancelamento de eco, redução de ruído e ganho automático desligados.

### 5.3 Tela do celular

```
┌──────────────────────────────────────────────┐  borda vermelha: no ar
│ CAM 2 · GOL ESQUERDO                  NO AR  │  borda verde: é a próxima
│                                              │  sem borda: em espera
│              (imagem da câmera)              │
│                                              │
│ sinal bom · 5,8 Mb · 30 qps · bateria 64%    │
│ zoom [−]──────●────[+]              [ajustes]│
└──────────────────────────────────────────────┘
```

- Tela sempre ligada (Screen Wake Lock, com alternativa quando não houver suporte).
- Se estiver em pé, cobrir a imagem com "deite o celular".
- Recados do operador aparecem grandes por 5 segundos.
- Nada de vibração: o aparelho pode estar em tripé.
- Zoom, lanterna e troca de câmera aparecem só quando `getCapabilities()` indicar suporte. No Android o zoom por restrição funciona no Chrome; no iPhone o suporte varia com a versão do sistema.

### 5.4 Saúde e telemetria

A cada segundo o celular envia ao servidor, pelo websocket: bitrate enviado, quadros por segundo, resolução, motivo de limitação (`qualityLimitationReason`), perda de pacotes, tempo de ida e volta, bateria (quando o navegador informar) e se a página está visível. O servidor cruza isso com o estado do caminho no MediaMTX.

Estados exibidos no mosaico: **bom**, **atenção** (bitrate abaixo de metade do alvo ou menos de 24 quadros por mais de 5 segundos; bateria abaixo de 15%; página em segundo plano) e **sem sinal**.

### 5.5 Reconexão

Ao perder a conexão, a página mantém a câmera aberta e tenta de novo em 0,5 s, 1 s, 2 s e depois a cada 5 s, mostrando "reconectando". Ao voltar do segundo plano, reconecta sozinha.

### 5.6 Câmeras externas (sem custo de desenvolvimento)

Qualquer aparelho ou aplicativo que publique em RTMP, SRT ou RTSP pode ocupar um lugar: câmera de ação, câmera IP, aplicativo de transmissão no celular. Essas câmeras não têm tally, recados nem telemetria do aparelho. Na versão 1 basta um botão "câmera externa" que mostra o endereço a usar e abre a porta correspondente só enquanto estiver ligado.

---

## 6. Endereço seguro (HTTPS na rede local)

Este é o ponto mais delicado do projeto. Trate com cuidado.

- Navegadores só liberam câmera e microfone em página segura. `http://localhost` conta como seguro, por isso a tela do operador e as páginas usadas pelo OBS abrem por `http://127.0.0.1`.
- Os celulares acessam pelo endereço da rede, então precisam de HTTPS com certificado confiável.
- Certificado autoassinado não resolve: o Safari do iPhone recusa, e só aceita se a autoridade certificadora for instalada em cada aparelho, o que é inviável para ajudantes.

### Solução

1. Um nome em domínio próprio, por exemplo `mesa.dominio.com.br`, com registro DNS tipo A apontando para o IP fixo do computador na rede da transmissão (por exemplo `192.168.8.10`).
2. Certificado público (Let's Encrypt) emitido por desafio DNS-01, que não exige que o computador seja alcançável pela internet.
3. Roteador próprio da transmissão, com reserva de IP para o computador. Se o roteador barrar respostas DNS com IP privado, cadastrar o nome no DNS local do roteador; isso também permite ligar as câmeras sem internet.

### Em etapas

- Etapa M1: o app aceita arquivos de certificado e chave importados (emitidos à mão) e mostra a validade.
- Etapa M4: emissão e renovação automáticas, com o provedor de DNS atrás de uma interface. Aviso 15 dias antes de vencer.
- Desenvolvimento: `mkcert`, com a autoridade instalada nos aparelhos de teste.

---

## 7. Tela do operador

Abre no navegador do computador, em `http://127.0.0.1:<porta>`.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Final da Copa Regional     ✔ OBS  ✔ Servidor  ✔ YouTube  ⚠ Facebook        │
│ AO VIVO 00:42:17 · 6,0 Mb · 0 quadros perdidos               [ ENCERRAR ]  │
├──────────────────────────────────────────────────────────┬─────────────────┤
│ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐       │ PROGRAMA        │
│ │ 1 ABERTA     │ │ 2 GOL ESQ.   │ │ 3 REPÓRTER   │       │ (miniatura)     │
│ │ ■ NO AR      │ │              │ │ ⚠ instável   │       ├─────────────────┤
│ │ ✔ 6,0 Mb 30  │ │ ✔ 5,8 Mb 30  │ │ 1,2 Mb · 18  │       │ ÁUDIO           │
│ │ bateria 82%  │ │ bateria 64%  │ │ [Baixar      │       │ Narração ▮▮▮▮▯  │
│ └──────────────┘ └──────────────┘ │  qualidade]  │       │ Ambiente ▮▮▯▯▯  │
│ ┌──────────────┐ ┌──────────────┐ └──────────────┘       ├─────────────────┤
│ │ 4 (livre)    │ │ E ESPERA     │                        │ RECADOS         │
│ │ [+ Câmera]   │ │              │                        │ [Abre] [Fecha]  │
│ └──────────────┘ └──────────────┘                        │ [Segue a bola]  │
├──────────────────────────────────────────────────────────┴─────────────────┤
│ 1–6 corta · E espera · F fusão · M marca lance          [ M  MARCAR LANCE ]│
└────────────────────────────────────────────────────────────────────────────┘
```

### Regras da tela

- **Padrão de todo item com estado:** ícone (✔ bom, ⚠ atenção, ✖ falha) e, ao lado, o botão da ação sugerida para aquele problema. Vale para câmeras, destinos, OBS e a lista de verificação.
- **Mosaico:** vídeo ao vivo de cada câmera (WHEP), nome, borda vermelha na que está no ar, saúde em uma linha.
- **Câmera sem sinal não aceita corte:** o quadro fica desabilitado até o sinal voltar.
- **Dois modos de corte:** "direto" (padrão: clicar ou teclar corta na hora) e "prévia e programa" (clicar escolhe a próxima, Espaço ou Enter coloca no ar).
- **Transições:** corte seco (padrão) e fusão de 300 ms.
- **Atalhos**, ativos quando a tela está em foco: `1` a `6` câmeras, `E` espera, `F` alterna corte e fusão, `Espaço`/`Enter` coloca a prévia no ar, `M` marca lance. Entrar e sair do ar só por botão, com confirmação.
- **Programa:** miniatura do que está saindo, atualizada cerca de duas vezes por segundo, só para conferência.
- **Áudio:** medidores e botão de mudo para narração e ambiente.
- **Recados:** botões prontos ("Abre", "Fecha", "Segue a bola", "Fica no gol", "Valeu") e texto livre, para uma câmera ou para todas.
- **Por câmera** (menu no quadro): nome, papel, qualidade, prioridade como reserva, "usar como som ambiente", zoom remoto quando houver suporte, recarregar a página do celular, remover.
- **Marcar lance:** grava no registro o instante e a câmera no ar. Não corta vídeo nesta versão.

### Lista de verificação antes de entrar no ar

Tela própria, com o mesmo padrão de ícone e ação:

- OBS aberto e conectado · [Abrir OBS]
- Cenas e perfil do app aplicados · [Preparar OBS]
- MediaMTX rodando · [Reiniciar]
- Endereço seguro válido, com dias restantes · [Configurar]
- Computador ligado por cabo e com o IP esperado · [Ver como ajustar]
- Portas liberadas no firewall · [Corrigir]
- Destinos preenchidos · [Configurar]
- Microfone de narração detectado · [Escolher]
- Espaço em disco para gravar · [Trocar pasta]
- Teste de envio, opcional: mede o upload e sugere a predefinição · [Testar]

---

## 8. Motor de vídeo (OBS)

Toda conversa com o OBS passa pela interface `VideoEngine`: preparar, listar estado, cortar, transição, iniciar e parar transmissão e gravação, medidores de áudio, miniatura, eventos.

### Preparar o OBS

Botão "Preparar OBS", que pode ser repetido sem efeito colateral. Cria uma coleção de cenas e um perfil próprios do app, sem tocar no que o usuário já tem:

- Cenas `CAM 1` a `CAM 6`, cada uma com uma fonte de navegador apontando para a página de visualização daquela câmera (`http://127.0.0.1:<porta>/viewer/camN`), em 1920×1080.
- A página de visualização reconecta sozinha e, sem sinal, mostra uma tela neutra com o nome da câmera, nunca uma mensagem de erro.
- Cena `ESPERA`: imagem escolhida pelo usuário.
- Cena `BASE`, incluída em todas as outras, com:
  - `GRAFICOS`: fonte de navegador transparente (`/overlay`), acima das câmeras. Fica vazia na versão 1; é o encaixe do placar e dos patrocinadores.
  - `AMBIENTE`: página que toca só o áudio da câmera marcada como som ambiente. Assim o som não muda a cada corte.
- As fontes de câmera ficam mudas e **não** podem ser desligadas nem recarregadas quando saem de cena; a conexão precisa ficar viva para o corte ser instantâneo.
- Microfone de narração como entrada de áudio global, com atraso de sincronia ajustável (comece em 150 ms e calibre nos testes).
- Saída: 1920×1080, 30 quadros, H.264 perfil alto, bitrate constante, quadro-chave a cada 2 segundos, AAC 128 kbps, 48 kHz, estéreo. Codificador por hardware quando existir.
- Serviço de transmissão: `rtmp://127.0.0.1:1935/program`.

O que não puder ser aplicado pelo websocket vira item da lista de verificação, com instrução.

### Predefinições de envio

| Predefinição | Vídeo | Upload necessário para dois destinos |
|---|---|---|
| Padrão | 1080p30, 6.000 kbps | cerca de 15 Mbps |
| Internet fraca | 720p30, 3.500 kbps | cerca de 9 Mbps |

Os dois valores cabem nas faixas do YouTube e do Facebook. Como o programa sai duas vezes, o upload necessário dobra.

### Corte e tally

- Cortar é trocar a cena de programa. No modo "prévia e programa", usar o modo estúdio do OBS.
- A fonte da verdade do tally é o evento de troca de cena do OBS. Se alguém cortar direto no OBS, os celulares e a tela acompanham.

---

## 9. Saída ao vivo

- O OBS envia o programa para o MediaMTX local.
- Para cada destino ligado, o app mantém um FFmpeg lendo `rtmp://127.0.0.1:1935/program` e copiando, sem recodificar, para o endereço do destino.
- Cadastro de destino: nome, endereço do servidor, chave de transmissão, ligado ou desligado. Predefinições "YouTube" e "Facebook" preenchem o endereço de costume, e o usuário cola o endereço e a chave que a plataforma mostrar. O Facebook exige RTMPS.
- Estado por destino: conectando, no ar (com bitrate e tempo), reconectando, falhou. Ação ao lado: [Reconectar].
- "Entrar ao vivo" faz, nesta ordem: confere a lista de verificação, inicia a gravação local se estiver ligada, inicia a transmissão do OBS e, quando o programa estiver disponível no MediaMTX, sobe os FFmpeg.
- Gravação local do programa pelo OBS, ligada por padrão, em pasta configurável.

---

## 10. Falhas, registro e dados

### Comportamento em falha

| Situação | O que acontece |
|---|---|
| Câmera fora do ar cai | "Sem sinal" no mosaico; o celular reconecta sozinho e volta ao mesmo lugar. |
| Câmera no ar fica sem sinal por mais de 1,5 s | Corte automático para a reserva saudável de maior prioridade; sem reserva, cena `ESPERA`. Aviso com [Voltar para CAM n] quando ela retornar. Nunca voltar sozinho. |
| Câmera degradada por mais de 5 s | Estado "atenção" com [Baixar qualidade]. |
| Página do celular em segundo plano | "Em segundo plano" no mosaico; aviso no celular ao voltar. |
| OBS fecha ou desconecta | Faixa vermelha, corte desabilitado, nova tentativa a cada 2 s, [Abrir OBS]. |
| MediaMTX cai | O app reinicia o processo; as câmeras reconectam. |
| Um destino cai | Só o FFmpeg dele reinicia, com espera crescente de 1 a 30 s. O outro segue. |
| Internet cai por completo | Destinos em "reconectando"; a gravação local continua. |
| O app reinicia | Ao subir, lê o estado do OBS e, se ele estiver transmitindo, religa os destinos sozinho. |

### Registro de eventos

Um arquivo por transmissão (`eventos/<data>-<nome>/registro.jsonl`), uma linha por evento: horário, tempo desde o início da transmissão, tipo (`corte`, `lance`, `incidente`, `transmissao`), câmera e detalhe. É o que os módulos futuros usarão para gerar melhores momentos e relatórios.

### Configuração

Arquivo local na pasta de dados do usuário: câmeras (nome, papel, qualidade, prioridade), destinos, conexão com o OBS, endereço e certificado, preferências. Chaves de transmissão nunca aparecem em registro nem na tela depois de salvas.

### Segurança

- O QR leva um código do evento; sem ele não há websocket nem publicação. [Trocar código] invalida os QR antigos.
- A tela do operador só responde em 127.0.0.1.
- Nada é exposto para a internet.

---

## 11. Desempenho esperado

Computador de referência: Windows 11, processador intermediário recente, 16 GB de memória, codificador de vídeo por hardware.

- Quatro câmeras em 1080p30 com o mosaico aberto: uso de processador abaixo de 70%.
- Duas horas no ar sem quadros perdidos por atraso de renderização ou de codificação.
- Cada câmera aparece duas vezes (OBS e mosaico), então é decodificada duas vezes. Se isso pesar, o mosaico cai para miniaturas tiradas do OBS a cerca de 5 por segundo ("modo econômico"). Meça antes de decidir.

---

## 12. Como construir

- Um repositório: `server/` (Node, TypeScript), `web/` (as quatro páginas: operador, `/cam`, `/viewer`, `/overlay`), `scripts/`, `docs/`.
- `scripts/setup` baixa MediaMTX e FFmpeg em versões fixas, conferindo a integridade.
- Sobe com um comando (`npm start`) e por um atalho `.bat`.
- Biblioteca para o OBS: `obs-websocket-js`.
- O estado vive no servidor e chega às páginas por websocket.

### Fica a seu critério

Estrutura de pastas interna, framework da interface, biblioteca de QR, formato exato das mensagens, forma de aplicar o perfil do OBS, nomes internos. Ao escolher, prefira o mais simples que cumpra a seção 2.

### Não faça nesta versão

Nada da lista "Fora da versão 1". Nenhum serviço de nuvem. Nenhuma tela de login.

---

## 13. Como testar

- **Câmera simulada:** script que publica um padrão de teste com relógio e bip no MediaMTX. Permite exercitar mosaico, corte, reserva e saída sem nenhum celular.
- **Destino simulado:** um caminho do próprio MediaMTX no papel de "YouTube" e outro no de "Facebook", para testar repasse e reconexão.
- **Testes automatizados** das regras: distribuição de lugares, tally, troca automática para reserva, supervisão dos destinos, com OBS e MediaMTX simulados.
- **Roteiro manual de campo** em `docs/`, para rodar com celulares de verdade antes de cada entrega.

---

## 14. Etapas

### M0. Prova de conceito (descartável, antes de tudo)

Responder com medições, usando um Android e um iPhone:

1. Os dois publicam 1080p30 em H.264 a partir de uma página HTTPS na rede local? Qual resolução e bitrate chegam de fato?
2. O caminho do certificado em domínio próprio funciona nos dois aparelhos, inclusive sem internet no roteador?
3. No OBS, fonte de navegador (WHEP) ou fonte de mídia (RTSP)? Comparar atraso, uso de máquina com quatro câmeras e corte sem tela preta.
4. Qual o atraso da câmera ao programa e o do comando de corte? Há relato de dois segundos de demora na troca de cena por websocket; confirmar que não ocorre.
5. A cadeia inteira aguenta 20 minutos em uma transmissão não listada no YouTube e uma restrita no Facebook?

Entrega: nota curta em `docs/` com os números e as mudanças que eles pedem nesta especificação. **Pare e mostre ao Rafael antes de seguir.**

### M1. Câmeras no mosaico

Pronto quando: três celulares entram por QR em menos de 30 segundos cada, aparecem com nome e saúde, e voltam ao mesmo lugar depois de recarregar a página.

### M2. Corte e tally

Pronto quando: "Preparar OBS" monta tudo do zero; o corte responde em até 150 ms por clique e por tecla; o celular no ar fica com a borda vermelha; a cena de espera e a troca automática para reserva funcionam.

### M3. Ao vivo

Pronto quando: um clique leva o programa a dois destinos; derrubar um não afeta o outro, e ele volta sozinho; a gravação local e o registro de eventos saem corretos.

### M4. Robustez e acabamento

Pronto quando: toda a tabela de falhas da seção 10 foi provocada e se comportou como descrito; a lista de verificação aponta e corrige os problemas comuns; o certificado se renova sozinho; uma transmissão de duas horas com quatro câmeras fecha dentro da seção 11.

---

## 15. Riscos conhecidos

| Risco | Como tratar |
|---|---|
| Wi-Fi do local congestionado | Roteador próprio em 5 GHz, computador por cabo, isolamento entre clientes desligado. Vira item da lista de verificação e do roteiro de campo. |
| iPhone interrompe a câmera ao bloquear a tela, receber ligação ou sair do navegador | Tela sempre ligada, aviso ao operador, orientação de modo avião com Wi-Fi ligado. |
| Celular esquenta ou a bateria acaba | Telemetria, aviso antecipado, troca de qualidade à distância. |
| Upload insuficiente para dois destinos | Teste de envio e predefinição "Internet fraca". |
| Decodificação em dobro pesa no computador | Modo econômico do mosaico (seção 11). |
| Recursos de câmera variam por aparelho | Mostrar controle só quando o aparelho declarar suporte. |

---

## 16. Premissas

Confirmada pelo Rafael: o motor da versão 1 é o OBS (abordagem A).

Ainda a confirmar com ele antes de começar:

1. Computador com Windows 10 ou 11 e codificador de vídeo por hardware.
2. Celulares Android e iPhone dos últimos anos, usando o navegador padrão.
3. Existe um domínio em que se pode criar um registro DNS, e um roteador dedicado à transmissão.
4. Quatro câmeras bastam para começar.
5. Uma pessoa opera tudo.

---

## Referências conferidas

- MediaMTX (protocolos, WHIP e WHEP, gravação, autenticação, API): https://github.com/bluenviron/mediamtx
- Protocolo do obs-websocket 5: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
- Biblioteca obs-websocket-js: https://npmjs.com/package/obs-websocket-js
- Repasse para várias plataformas com servidor RTMP local e FFmpeg: https://obsproject.com/forum/resources/obs-studio-stream-to-multiple-platforms-or-channels-at-once.932/
- Configurações de envio do YouTube: https://support.google.com/youtube/answer/2853702
- Configurações de envio do Facebook: https://developers.facebook.com/docs/live-video-api/reference
- Certificados autoassinados e Safari do iOS: https://doc-kurento.readthedocs.io/en/stable/knowledge/selfsigned_certs.html
- Zoom de câmera por restrições no Chrome: https://web.dev/articles/camera-pan-tilt-zoom.md.txt
- Celular como câmera pelo navegador (referência de comportamento): https://docs.vdo.ninja/getting-started/mobile-phone-camera-into-webcam
