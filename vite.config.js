import { defineConfig } from 'vite';

export default defineConfig({
  // templates.json is big, shipping it as a JSON.parse string loads a lot faster than a giant object literal
  json: { stringify: true },
  build: { chunkSizeWarningLimit: 4000 },
});
