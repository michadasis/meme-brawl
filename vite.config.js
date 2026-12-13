import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// same as the rewrite in vercel.json, GIF downloads need imgflip's videos on our own domain
const media = { '/media': { target: 'https://i.imgflip.com', changeOrigin: true, rewrite: (p) => p.replace(/^\/media/, '') } };

export default defineConfig({
  server: { proxy: media },
  preview: { proxy: media },
  plugins: [react()],
  // templates.json is big, shipping it as a JSON.parse string loads a lot faster than a giant object literal
  json: { stringify: true },
  build: { chunkSizeWarningLimit: 4000 },
});
