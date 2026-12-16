// Funções compartilhadas pelas páginas da M0: negociação WHIP/WHEP e formatação.

// Espera a coleta de candidatos ICE terminar (ou o tempo esgotar) e manda a oferta.
// Sem "trickle": mais simples e suficiente na rede local.
async function esperarICE(pc, limiteMs = 1500) {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise((ok) => {
    const t = setTimeout(ok, limiteMs);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); }
    });
  });
}

// Faz a troca de SDP com o MediaMTX. Devolve o endereço da sessão (para o DELETE ao sair).
export async function negociar(pc, url) {
  const oferta = await pc.createOffer();
  await pc.setLocalDescription(oferta);
  await esperarICE(pc);
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/sdp' }, body: pc.localDescription.sdp });
  if (r.status !== 201) throw new Error(`${url} respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const sessao = r.headers.get('location');
  await pc.setRemoteDescription({ type: 'answer', sdp: await r.text() });
  return sessao ? new URL(sessao, new URL(url, location.href)).toString() : null;
}

export function encerrarSessao(urlSessao) {
  if (urlSessao) fetch(urlSessao, { method: 'DELETE', keepalive: true }).catch(() => {});
}

export const ESPERAS_RECONEXAO = [500, 1000, 2000, 5000]; // depois disso, a cada 5 s

export const fmtMb = (bps) => (bps / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' Mb';

export function relogio(d = new Date()) {
  const p = (n, k = 2) => String(n).padStart(k, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}
