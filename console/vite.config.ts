import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { tsconfigPaths: true },
  // Which packages went into the scripts, with their licenses. ops/release makes its notices of it and takes it out.
  build: { license: { fileName: 'licenses.json' } },
})
