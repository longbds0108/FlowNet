import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_BASE=/FlowNet/ for GitHub Pages project sites; unset (root) for Vercel and local dev.
const base = process.env.VITE_BASE?.trim() || '/'

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    target: 'es2022',
  },
})
