// Servidor da prova de conceito M0 (descartável).
//
// - HTTPS na rede (porta MESA_HTTPS_PORT, padrão 443): página /cam dos celulares,
//   entrada e telemetria, proxy do WHIP para o MediaMTX. Exige o código do evento (?t=).
// - HTTP só em 127.0.0.1 (porta MESA_HTTP_PORT, padrão 8787): painel, viewer para o OBS,
//   relógio, estado, proxy do WHEP.
// - Sobe o MediaMTX com uma configuração gerada e o reinicia se cair.
// - Grava toda a telemetria em poc/m0/resultados/telemetria-<data>.jsonl para a nota de medições.
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { binario, RAIZ } from '../../scripts/lib/binarios.mjs';
import { vigiar, encerrando } from '../../scripts/lib/filhos.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const PUBLICO = join(AQUI, 'public');
const RESULTADOS = join(AQUI, 'resultados');
mkdirSync(RESULTADOS, { recursive: true });

// Só para teste sem domínio: celulares entram por http://IP:porta e o Chrome do Android
// trata esse endereço como seguro pela opção "unsafely-treat-insecure-origin-as-secure".
// Não serve para iPhone nem para ajudantes (veja docs/m0-prova-de-conceito.md).
const SEM_HTTPS = process.env.MESA_SEM_HTTPS === '1';
const PORTA_HTTPS = Number(process.env.MESA_HTTPS_PORT || (SEM_HTTPS ? 8080 : 443));
const PORTA_HTTP = Number(process.env.MESA_HTTP_PORT || 8787);
const CERT = process.env.MESA_CERT || join(RAIZ, 'certs', 'cert.pem');
const CHAVE = process.env.MESA_KEY || join(RAIZ, 'certs', 'key.pem');
const CODIGO = process.env.MESA_CODIGO || randomBytes(4).toString('hex');
const IP = process.env.MESA_IP || ipDaRede();
const NOME = process.env.MESA_HOST || IP; // ex.: mesa.dominio.com.br
const SEM_MEDIAMTX = process.env.MESA_SEM_MEDIAMTX === '1';
const MTX_WEBRTC = 'http://127.0.0.1:8889';
const MTX_API = 'http://127.0.0.1:9997';
const LUGARES = ['cam1', 'cam2', 'cam3', 'cam4', 'cam5', 'cam6'];

const esquema = SEM_HTTPS ? 'http' : 'https';
const portaPadrao = SEM_HTTPS ? 80 : 443;
const origemCelulares = `${esquema}://${NOME}${PORTA_HTTPS === portaPadrao ? '' : ':' + PORTA_HTTPS}`;
const urlCamera = `${origemCelulares}/cam?t=${CODIGO}`;
const arqTelemetria = join(RESULTADOS, `telemetria-${new Date().toISOString().slice(0, 10)}.jsonl`);

function ipDaRede() {
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) return i.address;
  }
  return '127.0.0.1';
}

// ---------- estado ----------
const aparelhos = new Map(); // id do aparelho -> lugar (cam1..cam6)
const telemetria = new Map(); // lugar -> última amostra

function lugarPara(id) {
  if (aparelhos.has(id)) return aparelhos.get(id);
  const ocupados = new Set(aparelhos.values());
  const livre = LUGARES.find((l) => !ocupados.has(l));
  if (livre) aparelhos.set(id, livre);
  return livre || null;
}

// ---------- MediaMTX ----------
function configMediaMTX() {
  return `# Gerado por poc/m0/server.mjs. Não edite: será sobrescrito.
logLevel: info
api: yes
apiAddress: 127.0.0.1:9997
metrics: no
pprof: no
playback: no
hls: no
srt: no
moq: no
rtsp: yes
rtspAddress: 127.0.0.1:8554
rtspTransports: [tcp]
rtmp: yes
rtmpAddress: 127.0.0.1:1935
webrtc: yes
webrtcAddress: 127.0.0.1:8889
webrtcLocalUDPAddress: :8189
webrtcLocalTCPAddress: ''
webrtcIPsFromInterfaces: no
webrtcAdditionalHosts: [${IP}]
webrtcICEServers2: []
paths:
  all_others:
`;
}

function iniciarMediaMTX() {
  const arq = join(RESULTADOS, 'mediamtx.yml');
  writeFileSync(arq, configMediaMTX());
  const p = vigiar(spawn(binario('mediamtx'), [arq], { stdio: ['ignore', 'pipe', 'pipe'] }));
  const log = (b) => process.stdout.write(b.toString().replace(/^(?=.)/gm, '[mediamtx] '));
  p.stdout.on('data', log);
  p.stderr.on('data', log);
  p.on('error', (e) => console.error(`✖ não consegui iniciar o MediaMTX (${e.message}). Rode "npm run setup".`));
  p.on('exit', (codigo) => {
    if (encerrando()) return;
    console.error(`⚠ MediaMTX saiu (${codigo}); reiniciando em 1 s`);
    setTimeout(iniciarMediaMTX, 1000);
  });
}

// ---------- utilidades HTTP ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function enviar(res, status, corpo, tipo = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': tipo, 'cache-control': 'no-store' });
  res.end(typeof corpo === 'string' || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo));
}

function arquivo(res, nome) {
  const caminho = normalize(join(PUBLICO, nome));
  if (!caminho.startsWith(PUBLICO) || !existsSync(caminho)) return enviar(res, 404, { erro: 'não encontrado' });
  enviar(res, 200, readFileSync(caminho), TIPOS[extname(caminho)] || 'application/octet-stream');
}

async function corpoJSON(req) {
  let txt = '';
  for await (const parte of req) {
    txt += parte;
    if (txt.length > 64 * 1024) throw new Error('corpo grande demais');
  }
  return JSON.parse(txt || '{}');
}

// Repassa a requisição para o MediaMTX. Reescreve o Location para continuar passando por /mtx.
function proxy(req, res, destino) {
  const cab = {};
  for (const h of ['content-type', 'if-match', 'accept']) if (req.headers[h]) cab[h] = req.headers[h];
  const r = http.request(destino, { method: req.method, headers: cab }, (resp) => {
    const saida = { 'cache-control': 'no-store' };
    for (const [h, v] of Object.entries(resp.headers)) {
      if (['connection', 'transfer-encoding', 'keep-alive', 'access-control-allow-origin'].includes(h)) continue;
      saida[h] = h === 'location' && v.startsWith('/') ? '/mtx' + v : v;
    }
    res.writeHead(resp.statusCode, saida);
    resp.pipe(res);
  });
  r.on('error', () => enviar(res, 502, { erro: 'MediaMTX indisponível' }));
  req.pipe(r);
}

async function estadoMediaMTX() {
  try {
    const r = await fetch(`${MTX_API}/v3/paths/list`);
    const j = await r.json();
    return Object.fromEntries(
      (j.items || []).map((p) => [p.name, { pronto: p.ready, faixas: p.tracks, bytesRecebidos: p.bytesReceived, leitores: (p.readers || []).length, origem: p.source?.type }]),
    );
  } catch {
    return null;
  }
}

// ---------- rotas ----------
async function tratar(req, res, local) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const codigoOk = url.searchParams.get('t') === CODIGO;

  try {
    // Páginas e rotas para os celulares (também respondem no local, para testes).
    if (p === '/cam' || p === '/cam.html') return arquivo(res, 'cam.html');
    if (p === '/comum.js') return arquivo(res, 'comum.js');

    if (p === '/api/entrar' && req.method === 'POST') {
      if (!codigoOk) return enviar(res, 403, { erro: 'código do evento inválido' });
      const { id } = await corpoJSON(req);
      if (!id || typeof id !== 'string') return enviar(res, 400, { erro: 'id ausente' });
      const lugar = lugarPara(id.slice(0, 64));
      if (!lugar) return enviar(res, 409, { erro: 'todos os lugares estão ocupados' });
      return enviar(res, 200, { lugar });
    }

    if (p === '/api/telemetria' && req.method === 'POST') {
      if (!codigoOk) return enviar(res, 403, { erro: 'código do evento inválido' });
      const amostra = await corpoJSON(req);
      if (!LUGARES.includes(amostra.lugar)) return enviar(res, 400, { erro: 'lugar inválido' });
      amostra.recebidoEm = new Date().toISOString();
      amostra.userAgent = req.headers['user-agent'];
      telemetria.set(amostra.lugar, amostra);
      appendFileSync(arqTelemetria, JSON.stringify(amostra) + '\n');
      return enviar(res, 204, '');
    }

    // WHIP dos celulares: só para cam1..cam6 e com o código do evento.
    const whip = p.match(/^\/mtx\/(cam[1-6])\/whip(\/[\w-]+)?$/);
    if (whip) {
      if (!local && !codigoOk) return enviar(res, 403, { erro: 'código do evento inválido' });
      return proxy(req, res, `${MTX_WEBRTC}/${whip[1]}/whip${whip[2] || ''}`);
    }

    if (!local) return enviar(res, 404, { erro: 'não encontrado' });

    // Só 127.0.0.1 daqui para baixo.
    if (p === '/' || p === '/painel') return arquivo(res, 'painel.html');
    if (p === '/viewer' || p.startsWith('/viewer/')) return arquivo(res, 'viewer.html');
    if (p === '/relogio') return arquivo(res, 'relogio.html');
    if (p === '/api/estado') {
      return enviar(res, 200, {
        urlCamera,
        aparelhos: Object.fromEntries(aparelhos),
        telemetria: Object.fromEntries(telemetria),
        mediamtx: await estadoMediaMTX(),
        agora: Date.now(),
      });
    }
    if (p === '/api/qr.svg') return enviar(res, 200, await QRCode.toString(urlCamera, { type: 'svg', margin: 1 }), 'image/svg+xml');
    if (p === '/api/liberar' && req.method === 'POST') {
      const { lugar } = await corpoJSON(req);
      for (const [id, l] of aparelhos) if (l === lugar) aparelhos.delete(id);
      telemetria.delete(lugar);
      return enviar(res, 204, '');
    }
    const whep = p.match(/^\/mtx\/([\w-]+)\/whep(\/[\w-]+)?$/);
    if (whep) return proxy(req, res, `${MTX_WEBRTC}/${whep[1]}/whep${whep[2] || ''}`);

    return enviar(res, 404, { erro: 'não encontrado' });
  } catch (e) {
    return enviar(res, 400, { erro: e.message });
  }
}

// ---------- início ----------
if (!SEM_MEDIAMTX) iniciarMediaMTX();

http.createServer((req, res) => tratar(req, res, true)).listen(PORTA_HTTP, '127.0.0.1', () => {
  console.log(`✔ Painel local:   http://127.0.0.1:${PORTA_HTTP}/painel`);
});

if (SEM_HTTPS) {
  http
    .createServer((req, res) => tratar(req, res, false))
    .listen(PORTA_HTTPS, '0.0.0.0', () => {
      console.log(`⚠ MODO DE TESTE SEM HTTPS. Celulares: ${urlCamera}`);
      console.log(`  No Chrome do Android, abra chrome://flags/#unsafely-treat-insecure-origin-as-secure,`);
      console.log(`  ative, escreva ${origemCelulares} e reinicie o Chrome.`);
      console.log(`  IP na rede: ${IP} · código do evento: ${CODIGO}`);
    })
    .on('error', (e) => console.error(`✖ HTTP na porta ${PORTA_HTTPS}: ${e.message}`));
} else if (existsSync(CERT) && existsSync(CHAVE)) {
  https
    .createServer({ cert: readFileSync(CERT), key: readFileSync(CHAVE) }, (req, res) => tratar(req, res, false))
    .listen(PORTA_HTTPS, '0.0.0.0', () => {
      console.log(`✔ Celulares:      ${urlCamera}`);
      console.log(`  IP na rede: ${IP} · código do evento: ${CODIGO}`);
    })
    .on('error', (e) => console.error(`✖ HTTPS na porta ${PORTA_HTTPS}: ${e.message}`));
} else {
  console.error(`✖ Sem certificado em ${CERT} e ${CHAVE}: os celulares não vão conseguir entrar.`);
  console.error('  Veja docs/m0-prova-de-conceito.md, seção "Certificado". Para teste rápido no Android sem domínio: MESA_SEM_HTTPS=1.');
}
console.log(`  Telemetria gravada em ${arqTelemetria}`);
