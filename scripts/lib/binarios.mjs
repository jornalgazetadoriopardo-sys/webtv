// Onde ficam os binários baixados por `npm run setup`.
// Se não estiverem em bin/, usa o que houver no PATH (útil em desenvolvimento).
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PLATAFORMA = `${process.platform}-${process.arch}`;
export const PASTA_BIN = join(RAIZ, 'bin', PLATAFORMA);
const EXT = process.platform === 'win32' ? '.exe' : '';

export function binario(nome) {
  const local = join(PASTA_BIN, nome + EXT);
  return existsSync(local) ? local : nome + EXT;
}
