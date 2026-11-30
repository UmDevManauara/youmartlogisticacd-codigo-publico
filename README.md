# Youmart Logistica

Youmart Logistica

This project was built with [Lovable](https://lovable.dev).

## Documentação da integração VMstock

O [levantamento técnico do APK e da API VMstock](docs/vmstock-api/README.md) registra ativação, identificação do aparelho, separação, modelos, sincronização e módulo de Visitas. Distingue contratos testados de evidências estáticas e não contém credenciais.

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/7b3d1a9f-76b4-4747-9dbd-52c93b2b2f1d).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

O PWA da operação do CD está em `pwa-repositor/` e é integrado a `/separacao/` por `npm run build:pwa`. Fluxo, testes e limites da integração: [PWA e operação do CD](docs/pwa-operacao-cd.md).

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
