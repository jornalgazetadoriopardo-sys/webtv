// Prova de conceito M0, pergunta 5: um FFmpeg por destino copiando o programa sem recodificar.
//
//   npm run m0:repasse
//
// Lê os destinos de poc/m0/resultados/destinos.json (pasta fora do git), por exemplo:
//   [
//     { "nome": "YouTube",  "url": "rtmp://a.rtmp.youtube.com/live2/CHAVE" },
//     { "nome": "Facebook", "url": "rtmps://live-api-s.facebook.com:443/rtmp/CHAVE" }
//   ]
// Para testar sem internet, use destinos simulados no próprio MediaMTX:
//   rtmp://127.0.0.1:1935/teste-youtube  e  rtmp://127.0.0.1:1935/teste-facebook
//
// Cada destino cai e volta sozinho, com espera crescente de 1 a 30 s, sem afetar o outro (spec 9 e 10).
// A chave nunca aparece no terminal nem no registro.
import { spawn } from 'node:child_process';
import { readFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { binario } from '../../scripts/lib/binarios.mjs';
import { vigiar, encerrando } from '../../scripts/lib/filhos.mjs';

const RESULTADOS = join(dirname(fileURLToPath(import.meta.url)), 'resultados');
mkdirSync(RESULTADOS, { recursive: true });
const ARQ = join(RESULTADOS, 'destinos.json');
const ORIGEM = process.env.MESA_PROGRAMA || 'rtmp://127.0.0.1:1935/program';
const REGISTRO = join(RESULTADOS, `repasse-${Date.now()}.jsonl`);

if (!existsSync(ARQ)) {
  console.error(`✖ Crie ${ARQ} com a lista de destinos (veja o comentário no topo deste arquivo).`);
  process.exit(1);
}
const destinos = JSON.parse(readFileSync(ARQ, 'utf8'));
const mascarar = (url) => url.replace(/\/([^/]{6})[^/]*$/, '/$1…');

function registrar(nome, estado, detalhe = '') {
  const linha = { t: new Date().toISOString(), destino: nome, estado, detalhe };
  appendFileSync(REGISTRO, JSON.stringify(linha) + '\n');
  console.log(`[${linha.t.slice(11, 19)}] ${nome.padEnd(10)} ${estado}${detalhe ? ' · ' + detalhe : ''}`);
}

function manter(dest) {
  let espera = 1000;
  let noArDesde = 0;
  const iniciar = () => {
    registrar(dest.nome, 'conectando', mascarar(dest.url));
    const formato = dest.url.startsWith('rtsp') ? 'rtsp' : 'flv';
    const p = vigiar(spawn(binario('ffmpeg'), [
      '-hide_banner', '-loglevel', 'error', '-stats_period', '1', '-progress', 'pipe:1',
      '-rw_timeout', '10000000', '-i', ORIGEM,
      '-c', 'copy', '-f', formato, dest.url,
    ], { stdio: ['ignore', 'pipe', 'pipe'] }));
    let ultimo = '';
    p.stdout.on('data', (b) => {
      const txt = b.toString();
      if (!noArDesde && txt.includes('progress=continue')) {
        noArDesde = Date.now();
        espera = 1000;
        registrar(dest.nome, 'no ar');
      }
    });
    p.stderr.on('data', (b) => { ultimo = b.toString().trim().split('\n').pop().replaceAll(dest.url, mascarar(dest.url)); });
    p.on('exit', (codigo) => {
      if (encerrando()) return;
      const durou = noArDesde ? Math.round((Date.now() - noArDesde) / 1000) + ' s no ar' : 'não chegou a entrar';
      noArDesde = 0;
      registrar(dest.nome, 'reconectando', `ffmpeg saiu (${codigo}), ${durou}; nova tentativa em ${espera / 1000} s. ${ultimo}`);
      setTimeout(iniciar, espera);
      espera = Math.min(espera * 2, 30000);
    });
  };
  iniciar();
}

console.log(`Repassando ${ORIGEM} para ${destinos.length} destino(s). Registro em ${REGISTRO}`);
for (const d of destinos.filter((d) => d.ligado !== false)) manter(d);
