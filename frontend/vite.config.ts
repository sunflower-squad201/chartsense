import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode single` inlines everything into one HTML file for sharing the prototype.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
  server: {
    proxy: Object.fromEntries(
      ['/api/market', '/instructor'].map((path) => [path, process.env.CHARTSENSE_MARKET_PROXY_TARGET ?? 'http://127.0.0.1:8000']),
    ),
  },
}));
