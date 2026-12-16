import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_BASE=/FlowNet/ for GitHub Pages project sites; unset (root) for Vercel and local dev.
const base = process.env.VITE_BASE?.trim() || '/'

export default defineConfig({
  base,
  plugins: [react()],
  build: {
    target: 'es2022',
    // Keep the Stellar SDK, the wallet kit and React/motion in stable vendor chunks,
    // so the landing page does not download the wallet or the SDK it does not use.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-stellar-xdr', test: /stellar-sdk[\\/]lib[\\/]esm[\\/]xdr[\\/]/, priority: 40 },
            { name: 'vendor-stellar-base', test: /stellar-sdk[\\/]lib[\\/]esm[\\/]base[\\/]/, priority: 35 },
            { name: 'vendor-stellar-sdk', test: /node_modules[\\/](@stellar|@creit|@noble|buffer)[\\/]/, priority: 30 },
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler|motion|motion-dom|motion-utils|framer-motion)[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
})
