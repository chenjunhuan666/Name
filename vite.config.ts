import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const runtimeCharacters = new URL('./public/runtime/recommended-characters.json', import.meta.url);
const characterVersion = createHash('sha256').update(readFileSync(runtimeCharacters)).digest('hex').slice(0, 16);

export default defineConfig({
  base: '/Name/',
  define: {
    'import.meta.env.RUNTIME_CHARACTER_VERSION': JSON.stringify(characterVersion),
  },
  plugins: [react()],
  server: {
    port: 5155,
  },
  preview: {
    port: 5155,
  },
  worker: {
    format: 'es',
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'recommendation.worker-data',
              test: /[\\/]src[\\/]core[\\/]recommendation[\\/].+\.json$/,
            },
          ],
        },
      },
    },
  },
});
