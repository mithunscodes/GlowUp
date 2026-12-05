import { defineConfig } from 'vite';

// In development, /api goes to the Glow-Up server (or the mock in web/mock).
export default defineConfig({
  root: 'web',
  server: { proxy: { '/api': process.env.GLOWUP_API ?? 'http://localhost:8787' } },
  build: { outDir: 'dist', emptyOutDir: true },
});
