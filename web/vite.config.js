import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// L'interface compilée est déposée dans server/web, puis embarquée dans l'exécutable Go.
export default defineConfig({
  plugins: [vue()],
  base: '/',
  build: { outDir: '../server/web', emptyOutDir: true, assetsDir: 'assets', chunkSizeWarningLimit: 1500 },
  server: { proxy: { '/api': 'http://127.0.0.1:8765' } },
})
