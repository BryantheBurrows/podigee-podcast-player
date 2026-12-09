// npm run dev — builds the player, starts a local server and opens the demo page.
// Any change in src/ rebuilds the player and reloads the browser.

import { createServer } from 'vite'
import { watch } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildAll } from './build.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

console.log('Building player…')
await buildAll({ dev: true })

const server = await createServer({
  configFile: false,
  root,
  appType: 'mpa',
  // The player files in build/ are plain scripts; let Vite serve them as-is.
  optimizeDeps: { noDiscovery: true, include: [] },
  server: {
    port: 8081,
    host: true,
    open: '/demo/',
    cors: true,
    watch: { ignored: ['**/build/**', '**/node_modules/**'] },
  },
})
await server.listen()
server.printUrls()

let timer = null
let running = false
let again = false
async function rebuild() {
  if (running) return (again = true)
  running = true
  try {
    const ms = await buildAll({ dev: true })
    console.log(`Rebuilt in ${ms} ms`)
    server.ws.send({ type: 'full-reload' })
  } catch (error) {
    console.error(error.message)
  }
  running = false
  if (again) {
    again = false
    rebuild()
  }
}

watch(path.join(root, 'src'), { recursive: true }, () => {
  clearTimeout(timer)
  timer = setTimeout(rebuild, 150)
})
