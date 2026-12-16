// Prova de conceito M0, perguntas 3 e 4: fonte de navegador (WHEP) x fonte de mídia (RTSP) no OBS,
// e quanto tempo leva um corte pedido pelo websocket.
//
//   npm run m0:obs -- preparar [n]          cria cenas "M0 NAV CAM k" e "M0 RTSP CAM k" (k = 1..n, padrão 4)
//   npm run m0:obs -- corte nav|rtsp [vezes] alterna entre CAM 1 e CAM 2 e mede o tempo de cada corte
//   npm run m0:obs -- desempenho [segundos]  registra uso de CPU, quadros perdidos e atraso de renderização
//
// Senha do obs-websocket em OBS_SENHA (Ferramentas → Configurações do servidor WebSocket).
// Não mexe em cenas que não comecem com "M0 ". Pode ser repetido sem efeito colateral.
import { OBSWebSocket } from 'obs-websocket-js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESULTADOS = join(dirname(fileURLToPath(import.meta.url)), 'resultados');
mkdirSync(RESULTADOS, { recursive: true });
const PORTA_HTTP = Number(process.env.MESA_HTTP_PORT || 8787);
const [comando = 'ajuda', arg1, arg2] = process.argv.slice(2);
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

const obs = new OBSWebSocket();
try {
  await obs.connect(process.env.OBS_URL || 'ws://127.0.0.1:4455', process.env.OBS_SENHA);
} catch (e) {
  console.error(`✖ Não conectei no OBS (${e.message}). Ele está aberto, com o servidor WebSocket ligado? Senha em OBS_SENHA.`);
  process.exit(1);
}
const versao = await obs.call('GetVersion');
console.log(`✔ OBS ${versao.obsVersion} · obs-websocket ${versao.obsWebSocketVersion} · ${versao.platformDescription}`);

const cena = (tipo, k) => `M0 ${tipo} CAM ${k}`;

async function preparar(n) {
  const { scenes } = await obs.call('GetSceneList');
  const cenas = new Set(scenes.map((s) => s.sceneName));
  const { inputs } = await obs.call('GetInputList');
  const fontes = new Set(inputs.map((i) => i.inputName));
  const video = await obs.call('GetVideoSettings');

  for (let k = 1; k <= n; k++) {
    const defs = [
      {
        tipo: 'NAV',
        kind: 'browser_source',
        // A fonte não pode desligar nem recarregar ao sair de cena: o corte precisa ser instantâneo (spec 8).
        settings: { url: `http://127.0.0.1:${PORTA_HTTP}/viewer/cam${k}`, width: 1920, height: 1080, fps: 30, shutdown: false, restart_when_active: false, reroute_audio: true },
      },
      {
        tipo: 'RTSP',
        kind: 'ffmpeg_source',
        settings: { is_local_file: false, input: `rtsp://127.0.0.1:8554/cam${k}`, input_format: '', buffering_mb: 0, hw_decode: true, close_when_inactive: false, restart_on_activate: false, reconnect_delay_sec: 1 },
      },
    ];
    for (const d of defs) {
      const nomeCena = cena(d.tipo, k);
      const nomeFonte = `${nomeCena} fonte`;
      if (!cenas.has(nomeCena)) await obs.call('CreateScene', { sceneName: nomeCena });
      if (fontes.has(nomeFonte)) {
        await obs.call('SetInputSettings', { inputName: nomeFonte, inputSettings: d.settings });
      } else {
        const { sceneItemId } = await obs.call('CreateInput', { sceneName: nomeCena, inputName: nomeFonte, inputKind: d.kind, inputSettings: d.settings, sceneItemEnabled: true });
        await obs.call('SetSceneItemTransform', {
          sceneName: nomeCena, sceneItemId,
          sceneItemTransform: { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: video.baseWidth, boundsHeight: video.baseHeight, positionX: 0, positionY: 0 },
        });
      }
      console.log(`✔ ${nomeCena}`);
    }
  }
  console.log('Pronto. Compare as duas famílias de cena: atraso, uso de máquina e se o corte mostra tela preta.');
}

function resumo(lista) {
  const o = [...lista].sort((a, b) => a - b);
  const q = (p) => o[Math.min(o.length - 1, Math.floor(p * o.length))];
  return { n: o.length, min: o[0], p50: q(0.5), p95: q(0.95), max: o[o.length - 1] };
}

async function corte(tipo, vezes) {
  tipo = (tipo || 'nav').toUpperCase();
  const a = cena(tipo, 1), b = cena(tipo, 2);
  const { scenes } = await obs.call('GetSceneList');
  if (!scenes.some((s) => s.sceneName === a) || !scenes.some((s) => s.sceneName === b)) {
    console.error('✖ Rode "preparar" antes.');
    process.exit(1);
  }
  const resposta = [], evento = [];
  for (let i = 0; i < vezes; i++) {
    const alvo = i % 2 ? a : b;
    const t0 = performance.now();
    const chegou = new Promise((ok) => {
      const f = (d) => { if (d.sceneName === alvo) { obs.off('CurrentProgramSceneChanged', f); ok(performance.now()); } };
      obs.on('CurrentProgramSceneChanged', f);
    });
    await obs.call('SetCurrentProgramScene', { sceneName: alvo });
    const t1 = performance.now();
    const t2 = await Promise.race([chegou, espera(5000).then(() => NaN)]);
    resposta.push(t1 - t0);
    evento.push(t2 - t0);
    process.stdout.write(`corte ${i + 1}/${vezes}: resposta ${(t1 - t0).toFixed(1)} ms · evento ${(t2 - t0).toFixed(1)} ms\n`);
    await espera(1500);
  }
  const r = { tipo, quando: new Date().toISOString(), resposta: resumo(resposta), evento: resumo(evento.filter(Number.isFinite)), semEvento: evento.filter((x) => !Number.isFinite(x)).length };
  console.table({ resposta: r.resposta, evento: r.evento });
  const arq = join(RESULTADOS, `corte-${tipo.toLowerCase()}-${Date.now()}.json`);
  writeFileSync(arq, JSON.stringify(r, null, 2));
  console.log(`Gravado em ${arq}. Lembre: isso mede o comando, não a imagem. Confira a olho se houve tela preta.`);
}

async function desempenho(segundos) {
  const amostras = [];
  const inicio = await obs.call('GetStats');
  for (let s = 0; s < segundos; s++) {
    await espera(1000);
    const st = await obs.call('GetStats');
    amostras.push(st);
    process.stdout.write(`\rCPU OBS ${st.cpuUsage.toFixed(1)}% · ${st.activeFps.toFixed(1)} qps · render ${st.averageFrameRenderTime.toFixed(2)} ms · perdidos render ${st.renderSkippedFrames - inicio.renderSkippedFrames} · codificação ${st.outputSkippedFrames - inicio.outputSkippedFrames}   `);
  }
  const fim = amostras.at(-1);
  const r = {
    quando: new Date().toISOString(), segundos,
    cpuObs: resumo(amostras.map((a) => a.cpuUsage)),
    renderMs: resumo(amostras.map((a) => a.averageFrameRenderTime)),
    quadrosPerdidosRender: fim.renderSkippedFrames - inicio.renderSkippedFrames,
    quadrosPerdidosCodificacao: fim.outputSkippedFrames - inicio.outputSkippedFrames,
  };
  console.log('\n', r);
  const arq = join(RESULTADOS, `desempenho-${Date.now()}.json`);
  writeFileSync(arq, JSON.stringify(r, null, 2));
  console.log(`Gravado em ${arq}. Anote também o uso total de CPU no Gerenciador de Tarefas.`);
}

if (comando === 'preparar') await preparar(Number(arg1 || 4));
else if (comando === 'corte') await corte(arg1, Number(arg2 || 20));
else if (comando === 'desempenho') await desempenho(Number(arg1 || 60));
else console.log('Comandos: preparar [n] · corte nav|rtsp [vezes] · desempenho [segundos]');
await obs.disconnect();
