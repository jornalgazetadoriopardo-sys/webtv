// Baixa MediaMTX e FFmpeg nas versões fixas de scripts/versoes.json,
// confere o SHA-256 de cada arquivo e extrai os executáveis para bin/<plataforma>/.
// Pode ser repetido: o que já estiver na versão certa não é baixado de novo.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync, statSync, copyFileSync, chmodSync } from 'node:fs';
import { join, basename } from 'node:path';
import { execFileSync } from 'node:child_process';
import { RAIZ, PLATAFORMA, PASTA_BIN } from './lib/binarios.mjs';

const versoes = JSON.parse(readFileSync(join(RAIZ, 'scripts', 'versoes.json'), 'utf8'));
const EXT = process.platform === 'win32' ? '.exe' : '';
const ALVOS = { mediamtx: ['mediamtx'], ffmpeg: ['ffmpeg', 'ffprobe'] };

mkdirSync(PASTA_BIN, { recursive: true });
const carimboArq = join(PASTA_BIN, 'versoes-instaladas.json');
const carimbo = existsSync(carimboArq) ? JSON.parse(readFileSync(carimboArq, 'utf8')) : {};

function procurar(pasta, nome) {
  for (const item of readdirSync(pasta)) {
    const p = join(pasta, item);
    if (statSync(p).isDirectory()) {
      const achado = procurar(p, nome);
      if (achado) return achado;
    } else if (item === nome) return p;
  }
  return null;
}

for (const [ferramenta, info] of Object.entries(versoes)) {
  const arq = info.arquivos[PLATAFORMA];
  if (!arq) {
    console.error(`✖ ${ferramenta}: sem download definido para ${PLATAFORMA}.`);
    process.exitCode = 1;
    continue;
  }
  const prontos = ALVOS[ferramenta].every((n) => existsSync(join(PASTA_BIN, n + EXT)));
  if (prontos && carimbo[ferramenta] === arq.sha256) {
    console.log(`✔ ${ferramenta} ${info.versao} já instalado.`);
    continue;
  }

  console.log(`… baixando ${ferramenta} ${info.versao}`);
  const resp = await fetch(arq.url);
  if (!resp.ok) throw new Error(`${ferramenta}: download falhou (${resp.status}) em ${arq.url}`);
  const dados = Buffer.from(await resp.arrayBuffer());
  const hash = createHash('sha256').update(dados).digest('hex');
  if (hash !== arq.sha256) {
    throw new Error(`${ferramenta}: SHA-256 não confere.\n  esperado ${arq.sha256}\n  recebido ${hash}`);
  }

  const temp = join(PASTA_BIN, `_tmp_${ferramenta}`);
  rmSync(temp, { recursive: true, force: true });
  mkdirSync(temp, { recursive: true });
  const pacote = join(temp, basename(new URL(arq.url).pathname));
  writeFileSync(pacote, dados);
  // O tar do Windows 10+ (bsdtar) também abre .zip.
  execFileSync('tar', ['-xf', pacote, '-C', temp], { stdio: 'inherit' });

  for (const nome of ALVOS[ferramenta]) {
    const origem = procurar(temp, nome + EXT);
    if (!origem) throw new Error(`${ferramenta}: ${nome + EXT} não encontrado no pacote.`);
    const destino = join(PASTA_BIN, nome + EXT);
    copyFileSync(origem, destino);
    if (!EXT) chmodSync(destino, 0o755);
  }
  rmSync(temp, { recursive: true, force: true });
  carimbo[ferramenta] = arq.sha256;
  writeFileSync(carimboArq, JSON.stringify(carimbo, null, 2));
  console.log(`✔ ${ferramenta} ${info.versao} instalado em ${PASTA_BIN}`);
}
