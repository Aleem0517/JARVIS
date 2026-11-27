import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// JARVIS Phone Edition — single-page app, served by server.js in production.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
