import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/Name/',
  plugins: [react()],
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
