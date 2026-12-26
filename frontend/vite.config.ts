import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode single` inlines everything into one HTML file for sharing the prototype.
export default defineConfig(({ mode }) => {
  // Do not allow a mistakenly supplied service-role/secret key to enter a browser bundle.
  const { VITE_SUPABASE_PUBLISHABLE_KEY: key } = loadEnv(mode, process.cwd(), 'VITE_');
  if (key && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key.trim())) throw new Error('Use a Supabase publishable key (sb_publishable_…), never a secret or service-role key.');
  return {
    base: './',
    plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
    build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
    server: {
      proxy: Object.fromEntries(
        ['/api', '/instructor'].map((path) => [path, process.env.CHARTSENSE_MARKET_PROXY_TARGET ?? 'http://127.0.0.1:8000']),
      ),
    },
  };
});
