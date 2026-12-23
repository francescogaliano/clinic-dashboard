import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  /* la demo fa girare l'API nel browser (src/demo) */
  resolve: { alias: { 'quadro-demo-api': fileURLToPath(new URL('../api/src/demo-locale.ts', import.meta.url)) } },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    // in sviluppo locale l'API gira con `wrangler dev` sulla 8787
    proxy: { '/api': 'http://localhost:8787' },
  },
});
