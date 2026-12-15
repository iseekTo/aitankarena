import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'aitankarena',
    compatibilityDate: '2026-11-29',
    entrypoint: './worker.js',
    assets: { runWorkerFirst: true },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: '26df6c61-62d6-424b-821f-3c6956448d48' }),
    },
  },
});
