// Processos filhos (MediaMTX, FFmpeg) não podem sobreviver ao processo que os criou:
// um FFmpeg órfão continua publicando e briga com o novo pelo mesmo caminho.
const filhos = new Set();
let saindo = false;

export function vigiar(processo) {
  filhos.add(processo);
  processo.on('exit', () => filhos.delete(processo));
  return processo;
}

export const encerrando = () => saindo;

function matar(sinal) {
  for (const p of filhos) {
    try { p.kill(sinal); } catch {}
  }
}

// Saída normal: só dá tempo de mandar o sinal.
process.on('exit', () => { saindo = true; matar('SIGKILL'); });

// Ctrl+C e afins: pede para encerrar, espera até 2 s e força o que sobrar.
for (const sinal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(sinal, async () => {
    if (saindo) return;
    saindo = true;
    matar('SIGTERM');
    const limite = Date.now() + 2000;
    while (filhos.size && Date.now() < limite) await new Promise((ok) => setTimeout(ok, 100));
    process.exit(0);
  });
}
