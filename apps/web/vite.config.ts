import path from 'node:path'
import { defineConfig, loadEnv, type Connect, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

const REPO = path.resolve(import.meta.dirname, '../..')

/**
 * Local /api/* for `npm run dev` and `vite preview`: the same handlers the Vercel
 * functions run (packages/server). Keys are read from the shell or a git-ignored
 * .env.local at the repository root; nothing is sent to the browser bundle.
 */
function flownetApi(): Plugin {
  const mount = (attach: (fn: Connect.NextHandleFunction) => void, load: () => Promise<Record<string, unknown>>, mode: string) => {
    Object.assign(process.env, { ...loadEnv(mode, REPO, ''), ...process.env })
    attach((req, res, next) => {
      const m = /^\/api\/([a-z-]+)\/?(?:\?.*)?$/.exec(req.url ?? '')
      if (!m) return next()
      load()
        .then((mod) => {
          const { ROUTES, route, toNode } = mod as typeof import('../../packages/server/src/routes.ts')
          if (!ROUTES.includes(m[1] as never)) {
            res.statusCode = 404
            res.end()
            return
          }
          return toNode(route(m[1] as never, process.env))(req, res)
        })
        .catch(next)
    })
  }
  const file = path.join(REPO, 'packages/server/src/routes.ts')
  return {
    name: 'flownet-api',
    configureServer(server: ViteDevServer) {
      mount(
        (fn) => server.middlewares.use(fn),
        () => server.ssrLoadModule(file),
        server.config.mode,
      )
    },
    configurePreviewServer(server) {
      mount(
        (fn) => server.middlewares.use(fn),
        () => import(/* @vite-ignore */ file),
        'production',
      )
    },
  }
}

// VITE_BASE=/FlowNet/ for GitHub Pages project sites; unset (root) for Vercel and local dev.
const base = process.env.VITE_BASE?.trim() || '/'

export default defineConfig({
  base,
  plugins: [react(), flownetApi()],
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
