import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => ({
  // Tesseract constructs the model filename from the language code.
  build: { rollupOptions: { output: {
    assetFileNames: asset => asset.names.includes('ind.traineddata.gz')
      ? 'assets/ind.traineddata.gz' : 'assets/[name]-[hash][extname]',
  } } },
  optimizeDeps: { include: ['@zxing/library'] },
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: mode === 'practice' ? 5122 : 5173,
    strictPort: true,
    proxy: { '/api': {
      target: mode === 'practice' ? 'http://127.0.0.1:8022' : 'http://127.0.0.1:8000',
      headers: { 'X-Store-Mode': mode === 'practice' ? 'practice' : 'main' },
    } },
  },
}))
