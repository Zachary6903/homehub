import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Target Safari 15+ so the app also runs on iPads stuck on older iPadOS releases (iPad 6th gen tops out at iPadOS 17).
export default defineConfig({
  plugins: [react()],
  build: {
    target: ['es2020', 'safari15', 'ios15'],
    cssTarget: ['safari15', 'ios15'],
    sourcemap: false,
    chunkSizeWarningLimit: 400,
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
});
