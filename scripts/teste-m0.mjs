// Teste de fumaça da M0, sem celular: um Chromium com câmera simulada faz o papel do celular.
// Pré-requisito: servidor da M0 rodando com certificado (pode ser autoassinado) e, de preferência,
// uma câmera falsa em cam5 (`npm run camera-falsa -- cam5 720`).
//
//   MESA_HTTPS_PORT=8443 MESA_CODIGO=teste123 npm run m0      (em um terminal)
//   MESA_HTTPS_PORT=8443 MESA_CODIGO=teste123 npm run m0:teste
//
// Confere: entrada com código, lugar estável depois de recarregar, publicação WHIP chegando ao
// MediaMTX, telemetria, viewer WHEP tocando, e as recusas (sem código, painel fora do 127.0.0.1).
import { createRequire } from 'node:module';
import os from 'node:os';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = createRequire(process.env.NODE_PATH + '/').call(null, 'playwright'); }

// Com MESA_SEM_HTTPS=1, testa o modo sem HTTPS pelo IP da rede, como um Android com a opção do Chrome ligada.
const SEM_HTTPS = process.env.MESA_SEM_HTTPS === '1';
const ipRede = process.env.MESA_IP || Object.values(os.networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address;
const HTTPS = SEM_HTTPS
  ? `http://${ipRede}:${process.env.MESA_HTTPS_PORT || 8080}`
  : `https://127.0.0.1:${process.env.MESA_HTTPS_PORT || 443}`;
const LOCAL = `http://127.0.0.1:${process.env.MESA_HTTP_PORT || 8787}`;
const CODIGO = process.env.MESA_CODIGO || 'teste123';
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

let falhas = 0;
function conferir(ok, texto, detalhe = '') {
  console.log(`${ok ? '✔' : '✖'} ${texto}${detalhe ? ' · ' + detalhe : ''}`);
  if (!ok) falhas++;
}
const estado = async () => (await fetch(`${LOCAL}/api/estado`)).json();

async function aguardar(fn, limiteMs = 15000) {
  const fim = Date.now() + limiteMs;
  while (Date.now() < fim) {
    const v = await fn();
    if (v) return v;
    await espera(500);
  }
  return null;
}

const navegador = await playwright.chromium.launch({
  // O Chromium completo respeita a opção de origem segura; o headless shell ignora.
  ...(SEM_HTTPS ? { channel: 'chromium' } : {}),
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(SEM_HTTPS ? [`--unsafely-treat-insecure-origin-as-secure=${HTTPS}`] : [])],
});
try {
  // ---------- recusas ----------
  const ctxRecusa = await navegador.newContext({ ignoreHTTPSErrors: true });
  const semCodigo = await ctxRecusa.request.post(`${HTTPS}/api/entrar`, { data: { id: 'x' } });
  conferir(semCodigo.status() === 403, 'entrada sem código é recusada', `status ${semCodigo.status()}`);
  const whipSemCodigo = await ctxRecusa.request.post(`${HTTPS}/mtx/cam1/whip`, { data: 'v=0', headers: { 'content-type': 'application/sdp' } });
  conferir(whipSemCodigo.status() === 403, 'WHIP sem código é recusado', `status ${whipSemCodigo.status()}`);
  const painelRede = await ctxRecusa.request.get(`${HTTPS}/painel`);
  conferir(painelRede.status() === 404, 'painel não responde pelo endereço da rede', `status ${painelRede.status()}`);
  const whepRede = await ctxRecusa.request.post(`${HTTPS}/mtx/cam1/whep?t=${CODIGO}`, { data: 'v=0', headers: { 'content-type': 'application/sdp' } });
  conferir(whepRede.status() === 404, 'WHEP não responde pelo endereço da rede', `status ${whepRede.status()}`);
  await ctxRecusa.close();

  // ---------- "celular" ----------
  const ctx = await navegador.newContext({ ignoreHTTPSErrors: true, viewport: { width: 844, height: 390 } });
  await ctx.grantPermissions(['camera'], { origin: HTTPS });
  const cel = await ctx.newPage();
  cel.on('console', (m) => { if (m.type() === 'error') console.log('  [celular]', m.text()); });
  const t0 = Date.now();
  await cel.goto(`${HTTPS}/cam?t=${CODIGO}`);

  // O lugar que o servidor deu aparece no topo da página ("CAM n").
  const lugarNaPagina = () => cel.evaluate(() => {
    const m = document.getElementById('nome').textContent.match(/^CAM (\d)$/);
    return m ? 'cam' + m[1] : null;
  });
  const lugar = await aguardar(lugarNaPagina);
  conferir(!!lugar, 'celular recebeu um lugar', lugar || '');

  const pronto = await aguardar(async () => (await estado()).mediamtx?.[lugar]?.pronto);
  conferir(!!pronto, 'vídeo do celular chegou ao MediaMTX', `${((Date.now() - t0) / 1000).toFixed(1)} s desde abrir a página`);

  await espera(3000);
  const e1 = await estado();
  const tel = e1.telemetria[lugar];
  conferir(!!tel && tel.bps > 0, 'telemetria chegando', tel ? `${tel.codec} ${tel.largura}×${tel.altura} ${(tel.bps / 1e6).toFixed(2)} Mb/s ${tel.qps} qps, maxBitrate ${tel.maxBitrateAplicado}, codificador ${tel.codificador}` : 'nenhuma amostra');
  conferir(tel?.maxBitrateAplicado === 6_000_000, 'bitrate máximo aplicado com setParameters');

  // Recarregar a página: deve voltar ao mesmo lugar (spec 5.1, item 4).
  await cel.reload();
  const depois = await aguardar(async () => {
    const e = await estado();
    const t = e.telemetria[lugar];
    return e.mediamtx?.[lugar]?.pronto && t && e.agora - t.t < 1500 ? lugarNaPagina() : null;
  });
  conferir(!!lugar && depois === lugar, 'depois de recarregar, volta ao mesmo lugar', `${lugar} → ${depois}`);

  // ---------- viewer (o que o OBS veria) ----------
  const ctxLocal = await navegador.newContext();
  for (const caminho of [lugar, 'cam5'].filter(Boolean)) {
    if (caminho === 'cam5' && !e1.mediamtx?.cam5?.pronto) { console.log('… cam5 sem câmera falsa, pulando'); continue; }
    const v = await ctxLocal.newPage();
    await v.goto(`${LOCAL}/viewer/${caminho}?info=1`);
    const tamanho = await aguardar(() => v.evaluate(() => {
      const el = document.querySelector('video');
      return el.videoWidth > 0 && el.currentTime > 0.5 ? `${el.videoWidth}×${el.videoHeight}` : null;
    }));
    conferir(!!tamanho, `viewer toca ${caminho} por WHEP`, tamanho || '');
  }

  // Viewer de um caminho vazio: tela neutra, sem erro, e não trava.
  const vazio = await ctxLocal.newPage();
  await vazio.goto(`${LOCAL}/viewer/cam6`);
  await espera(2500);
  const neutro = await vazio.evaluate(() => document.getElementById('neutro').textContent);
  conferir(neutro === 'CAM 6', 'viewer sem sinal mostra a tela neutra com o nome', neutro);
} finally {
  await navegador.close();
}
console.log(falhas ? `\n${falhas} falha(s).` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
