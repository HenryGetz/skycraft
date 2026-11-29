import { defineConfig } from 'vite'

// GitHub Pages serves project sites from /<repo>/, so the deploy build needs a
// base path. Local dev and preview stay at the root.
const base = process.env.GITHUB_ACTIONS === 'true' ? '/cloudstudies/' : '/'

export default defineConfig({
  base,
  // ref/ is a read-only upstream clone, not part of the app.
  optimizeDeps: { entries: ['index.html'] },
  server: {
    host: '0.0.0.0',
    port: 5199,
    allowedHosts: true,
    watch: { ignored: ['**/ref/**'] }
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true
  }
})
