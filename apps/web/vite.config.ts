/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The Go fleet server runs on 8090. In development Vite forwards /api and /ws to it,
// so the browser talks to one origin and there's no CORS to configure.
const FLEET_SERVER = process.env.FLEET_SERVER_URL ?? 'http://127.0.0.1:8090';

// https://vite.dev/config/
export default defineConfig({
  // .env lives at the repo root (one file for the whole repo), not in apps/web.
  envDir: '../..',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5273,
    strictPort: true,
    proxy: {
      '/api': FLEET_SERVER,
      '/ws': { target: FLEET_SERVER.replace(/^http/, 'ws'), ws: true },
    },
  },
  preview: { port: 5274, strictPort: true },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
