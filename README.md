# Mesa de Corte (WebTV)

Celulares comuns viram câmeras sem fio, uma pessoa corta entre elas no computador e o programa sai para YouTube e Facebook ao mesmo tempo. Primeiro módulo da plataforma de WebTV.

- Especificação da versão 1: [docs/especificacao-v1.md](docs/especificacao-v1.md)
- Etapa atual, **M0 (prova de conceito)**: [docs/m0-prova-de-conceito.md](docs/m0-prova-de-conceito.md)

## Começo rápido (M0)

Windows: dois cliques em `iniciar-m0.bat`.

Em qualquer sistema:

```
npm install
npm run setup      # baixa MediaMTX e FFmpeg em versões fixas e confere o SHA-256
npm run m0         # painel em http://127.0.0.1:8787/painel
```

Os celulares precisam de HTTPS com certificado confiável: veja a seção "Certificado" do roteiro da M0.

## Pastas

| Pasta | Conteúdo |
|---|---|
| `docs/` | Especificação e roteiros |
| `poc/m0/` | Prova de conceito descartável: servidor, página do celular, viewer, scripts de OBS e repasse |
| `scripts/` | Instalação dos binários, câmera falsa, teste de fumaça |
| `bin/`, `certs/` | Binários baixados e certificados (fora do git) |
