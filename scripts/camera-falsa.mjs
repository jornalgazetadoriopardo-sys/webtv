// Câmera simulada: publica no MediaMTX um padrão de teste com relógio (ms) e um bip por segundo.
// Uso: npm run camera-falsa -- cam1 [720|1080]
// Serve para exercitar mosaico, corte, reserva e saída sem nenhum celular.
import { spawn } from 'node:child_process';
import { binario } from './lib/binarios.mjs';
import { vigiar, encerrando } from './lib/filhos.mjs';

const caminho = process.argv[2] || 'cam1';
const altura = Number(process.argv[3] || 1080);
const largura = Math.round((altura * 16) / 9);
const kbps = altura >= 1080 ? 6000 : 3500;

// No Windows o drawtext precisa de uma fonte explícita (com ':' escapado).
const fonte = process.platform === 'win32' ? "fontfile='C\\:/Windows/Fonts/arial.ttf':" : '';
// Hora do dia (com ms) desenhada a partir do tempo do vídeo + a hora em que o FFmpeg começou.
// Com o filtro realtime, fica a poucos ms do relógio real: serve para conferir atraso de forma aproximada.
// A medição oficial é com o celular filmando /relogio (docs/m0-prova-de-conceito.md).
function textoRelogio() {
  const agora = new Date();
  const meiaNoite = new Date(agora).setHours(0, 0, 0, 0);
  const offset = ((agora - meiaNoite) / 1000).toFixed(3);
  return (
    `drawtext=${fonte}text='${caminho.toUpperCase()}  %{pts\\:hms\\:${offset}}':` +
    `x=40:y=40:fontsize=${Math.round(altura / 12)}:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=12`
  );
}

const montarArgs = () => [
  '-hide_banner', '-loglevel', 'warning',
  // Filtros realtime em vez de -re: o -re do FFmpeg recente adianta ~0,5 s no começo e o relógio sairia errado.
  '-f', 'lavfi', '-i', `testsrc2=size=${largura}x${altura}:rate=30,realtime`,
  '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000,arealtime',
  '-filter_complex', `[0:v]${textoRelogio()}[v];[1:a]volume='if(lt(mod(t,1),0.1),0.5,0)':eval=frame,aformat=channel_layouts=stereo[a]`,
  '-map', '[v]', '-map', '[a]',
  // Sem B-frames: WebRTC não lida bem com eles.
  '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-profile:v', 'high', '-bf', '0',
  '-g', '60', '-b:v', `${kbps}k`, '-maxrate', `${kbps}k`, '-bufsize', `${kbps}k`, '-pix_fmt', 'yuv420p',
  '-c:a', 'libopus', '-b:a', '128k',
  '-f', 'rtsp', '-rtsp_transport', 'tcp', '-pkt_size', '1200', `rtsp://127.0.0.1:8554/${caminho}`,
];

function iniciar() {
  console.log(`câmera falsa ${caminho} ${largura}x${altura} → rtsp://127.0.0.1:8554/${caminho}`);
  const p = vigiar(spawn(binario('ffmpeg'), montarArgs(), { stdio: 'inherit' }));
  p.on('exit', (codigo) => {
    if (encerrando()) return;
    console.log(`ffmpeg saiu (${codigo}); tentando de novo em 2 s`);
    setTimeout(iniciar, 2000);
  });
}
iniciar();
