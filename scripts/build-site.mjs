// Puts the website together in ./site for GitHub Pages:
//   site/index.html, app.css, app.js   the Trance Radio player (radio/app)
//   site/data/episodes.json            latest episodes (radio/data, from update-feeds.mjs)
//   site/build/                        the Podigee player build (run `npm run build` first)
//   site/demo/                         the original demo page with sample audio
//
//   node scripts/build-site.mjs

import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const site = path.join(root, 'site')
const exists = (p) => fs.access(p).then(() => true, () => false)

if (!(await exists(path.join(root, 'build', 'javascripts', 'podigee-podcast-player.js')))) {
  console.error('No player build found. Run `npm run build` first (or `npm run site`, which does both).')
  process.exit(1)
}

await fs.rm(site, { recursive: true, force: true })
await fs.mkdir(path.join(site, 'data'), { recursive: true })
await fs.cp(path.join(root, 'radio', 'app'), site, { recursive: true })
await fs.cp(path.join(root, 'build'), path.join(site, 'build'), { recursive: true })
await fs.cp(path.join(root, 'demo'), path.join(site, 'demo'), { recursive: true })

const episodes = path.join(root, 'radio', 'data', 'episodes.json')
if (await exists(episodes)) {
  await fs.copyFile(episodes, path.join(site, 'data', 'episodes.json'))
  const beats = path.join(root, 'radio', 'data', 'beats')
  if (await exists(beats)) await fs.cp(beats, path.join(site, 'data', 'beats'), { recursive: true })
  const chroma = path.join(root, 'radio', 'data', 'chroma')
  if (await exists(chroma)) await fs.cp(chroma, path.join(site, 'data', 'chroma'), { recursive: true })
} else {
  console.warn('radio/data/episodes.json not found yet. Run `npm run feeds` to fetch episodes.')
}
// Stamp the app's CSS and JS with a content hash so phones never keep an old copy.
{
  const { createHash } = await import('node:crypto')
  const html = path.join(site, 'index.html')
  let page = await fs.readFile(html, 'utf8')
  for (const f of ['app.css', 'app.js']) {
    const v = createHash('sha1').update(await fs.readFile(path.join(site, f))).digest('hex').slice(0, 8)
    page = page.replace(`"${f}"`, `"${f}?v=${v}"`)
  }
  await fs.writeFile(html, page)
}
// Tell GitHub Pages not to run Jekyll over the files.
await fs.writeFile(path.join(site, '.nojekyll'), '')
console.log('Site ready in site/')
