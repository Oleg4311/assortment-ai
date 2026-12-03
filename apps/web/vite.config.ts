import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const apiTarget = process.env.VITE_API_PROXY ?? 'http://127.0.0.1:3000';

export default defineConfig(({ mode }) => ({
  // статическая демонстрация публикуется в подкаталоге GitHub Pages
  base: mode === 'static-demo' ? '/assortment-ai/' : '/',
  define: mode === 'static-demo' ? { 'import.meta.env.VITE_STATIC_DEMO': JSON.stringify('1') } : {},
  build: { chunkSizeWarningLimit: 900, outDir: mode === 'static-demo' ? 'dist-static' : 'dist' },
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': { target: apiTarget, changeOrigin: true } } },
  preview: { host: '127.0.0.1', port: 4173, proxy: { '/api': { target: apiTarget, changeOrigin: true } } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}));
