import { defineConfig } from 'vite';

// Preview serverlari sandbox hostlari orqali ochiladi: 0.0.0.0 da tinglaymiz va
// e2b.app hostlariga ruxsat beramiz.
export default defineConfig({
  base: './', // istalgan papkada yoki GitHub Pages'da ishlaydi
  build: {
    target: 'es2022', // main.ts da top-level await bor
    chunkSizeWarningLimit: 800, // three.js o'zi ~600 KB
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: ['.e2b.app'],
  },
  preview: { allowedHosts: ['.e2b.app'] },
});
