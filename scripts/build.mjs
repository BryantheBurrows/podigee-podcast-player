// Builds the player into ./build — the same files and folder layout the old
// Gulp build produced, so existing embed codes keep working.
//
//   node scripts/build.mjs            production build (minified, CSS/JS inlined into the iframe page)
//   node scripts/build.mjs --dev      development build (readable, files linked instead of inlined)
//
// scripts/dev.mjs calls buildAll() with { dev: true } and re-runs it on every change.

import { build as viteBuild } from 'vite'
import * as sass from 'sass'
import { execSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'src')
const out = path.join(root, 'build')

// Script bundles. Each becomes one self-contained file that runs as a classic <script>.
const bundles = [
  // Loader that site owners embed: finds the <script> tag and swaps in the player iframe.
  { entry: 'javascripts/embed.js', file: 'podigee-podcast-player.js', name: 'PodigeePodcastPlayerEmbed' },
  // The player itself, loaded inside the iframe.
  { entry: 'javascripts/app.js', file: 'podigee-podcast-player-embed.js', name: 'PodigeePodcastPlayer' },
  // "Direct" mode: renders the player straight into the page, without an iframe.
  { entry: 'javascripts/direct.js', file: 'podigee-podcast-player-direct.js', name: 'PodigeePodcastPlayerDirect' },
]

const stylesheets = ['app', 'app-direct']

function version() {
  try {
    return execSync('git rev-parse HEAD', { cwd: root }).toString().trim().substring(0, 5)
  } catch {
    return String(Math.round(Date.now() / 1000))
  }
}

async function buildScripts(dev) {
  for (const b of bundles) {
    await viteBuild({
      configFile: false,
      logLevel: 'warn',
      root,
      build: {
        outDir: path.join(out, 'javascripts'),
        emptyOutDir: false,
        minify: !dev,
        sourcemap: dev,
        target: 'es2020',
        copyPublicDir: false,
        lib: {
          entry: path.join(src, b.entry),
          formats: ['iife'],
          name: b.name,
          fileName: () => b.file,
        },
      },
    })
  }
}

async function compileScss(input, output, dev) {
  const result = await sass.compileAsync(input, {
    style: dev ? 'expanded' : 'compressed',
    sourceMap: false,
  })
  await fs.mkdir(path.dirname(output), { recursive: true })
  await fs.writeFile(output, result.css)
  return result.css
}

async function buildStyles(dev) {
  for (const name of stylesheets) {
    await compileScss(path.join(src, 'stylesheets', `${name}.scss`), path.join(out, 'stylesheets', `${name}.css`), dev)
  }
}

async function buildThemes(dev) {
  const themes = await fs.readdir(path.join(src, 'themes'), { withFileTypes: true })
  for (const t of themes.filter((d) => d.isDirectory())) {
    const from = path.join(src, 'themes', t.name)
    const to = path.join(out, 'themes', t.name)
    await fs.mkdir(to, { recursive: true })
    for (const file of await fs.readdir(from)) {
      if (file === 'index.scss') {
        await compileScss(path.join(from, file), path.join(to, 'index.css'), dev)
      } else if (/\.(html|png|jpe?g|svg|gif|webp)$/.test(file)) {
        await fs.copyFile(path.join(from, file), path.join(to, file))
      }
    }
  }
}

async function copyAssets() {
  for (const dir of ['fonts', 'images']) {
    await fs.cp(path.join(src, dir), path.join(out, dir), { recursive: true })
  }
}

// The iframe page. In production the CSS and the player script are inlined so the
// iframe needs one request instead of three — the same thing the Gulp "inject" step did.
async function buildHtml(dev) {
  for (const name of ['podigee-podcast-player.html', 'podigee-podcast-player-direct.html']) {
    let html = await fs.readFile(path.join(src, 'html', name), 'utf8')
    if (!dev && name === 'podigee-podcast-player.html') {
      const css = (await fs.readFile(path.join(out, 'stylesheets', 'app.css'), 'utf8')).replace('url("../', 'url("')
      const js = await fs.readFile(path.join(out, 'javascripts', 'podigee-podcast-player-embed.js'), 'utf8')
      html = replaceBlock(html, 'inject:head:css', `<style>${css}</style>`)
      html = replaceBlock(html, 'inject:head:js', `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`)
      html = replaceBlock(html, 'inject:head:version', `<script>window.VERSION = "${version()}"</script>`)
    }
    await fs.writeFile(path.join(out, name), html)
  }
}

function replaceBlock(html, tag, replacement) {
  const start = `<!-- ${tag} -->`
  const end = '<!-- endinject -->'
  const i = html.indexOf(start)
  const j = html.indexOf(end, i)
  if (i === -1 || j === -1) throw new Error(`Marker ${start} not found in iframe HTML`)
  return html.slice(0, i) + replacement + html.slice(j + end.length)
}

export async function buildAll({ dev = false } = {}) {
  const started = Date.now()
  await fs.mkdir(out, { recursive: true })
  await Promise.all([buildStyles(dev), buildThemes(dev), copyAssets()])
  await buildScripts(dev)
  await buildHtml(dev)
  return Date.now() - started
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dev = process.argv.includes('--dev')
  await fs.rm(out, { recursive: true, force: true })
  const ms = await buildAll({ dev })
  console.log(`Built ${dev ? 'development' : 'production'} player into build/ in ${ms} ms`)
}
