// Listens to each recent episode once and saves its "beat map": how hard the
// bass (kicks) and the highs (hats, claps, synth tops) hit, 20 times a second.
// The player reads this while the episode plays to drive the visuals, so they
// follow that mix's own beat without the browser needing to analyse the audio.
//
//   node scripts/analyze-beats.mjs
//
// Needs ffmpeg. Writes radio/data/beats/<id>.bin (1 byte per frame: bass in the
// high 4 bits, highs in the low 4 bits) and adds `beats` to radio/data/episodes.json.
//
// In the same listen it finds where each track starts (scripts/track-cues.mjs)
// for shows that don't publish track times, writes radio/data/cues/<id>.json and
// adds `cues` (start seconds) and `cueMethod` to the episode.
//
// It also saves the harmony of every 10 seconds (radio/data/chroma/<id>.bin:
// 12 bytes per 10 s, one per pitch class starting at A) so the player can work
// out each track's musical key and only blend tracks whose keys go together.

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FEATURE_HOP_SEC, createFeatureExtractor, detectCues } from './track-cues.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dataDir = path.join(root, 'radio', 'data')
const beatsDir = path.join(dataDir, 'beats')
const cuesDir = path.join(dataDir, 'cues')
const chromaDir = path.join(dataDir, 'chroma')
const CHROMA_SEC = 10

const RATE = 8000 // decode rate (Hz); plenty for kick and hat energy
const FPS = 20 // frames per second in the beat map
const PER_SHOW = Number(process.env.BEATS_PER_SHOW || 4) // newest episodes per show to keep mapped
const BUDGET_MS = Number(process.env.BEATS_BUDGET_MS || 12 * 60 * 1000) // stop starting new work after this
const EPISODE_MS = Number(process.env.BEATS_EPISODE_MS || 4 * 60 * 1000) // give up on one slow download after this

const hashOf = (id) => crypto.createHash('sha1').update(id).digest('hex').slice(0, 16)
const fileFor = (id) => `${hashOf(id)}.bin`
const cueFileFor = (id) => `${hashOf(id)}.json`

// the same tracklist rules as the player: timed lines, or a numbered list
function tracklistInfo(desc, duration) {
  const timed = [], plain = []
  for (const line of String(desc || '').split('\n')) {
    if (/^\s*(?:\d{1,3}[.)]\s*)?\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s*[-–—:|]?\s*(.{2,})$/.test(line)) { timed.push(line); continue }
    const n = line.match(/^\s*\d{1,3}[.)]\s+(.{2,})$/)
    if (n) plain.push(n[1].trim())
  }
  return { hasTimes: timed.length >= 3, numbered: plain.length }
}
const exists = (p) => fs.access(p).then(() => true, () => false)

function analyze(url, limitMs) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', '-user_agent', 'AfterglowRadio/1.0',
      '-rw_timeout', '30000000', '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
      '-i', url, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
    const hop = RATE / FPS
    // One-pole filters: low-pass ~150 Hz for the kick, high-pass ~3 kHz for hats.
    const aLow = 1 - Math.exp((-2 * Math.PI * 150) / RATE)
    const aHigh = Math.exp((-2 * Math.PI * 3000) / RATE)
    let low = 0, hpPrevIn = 0, hpPrevOut = 0, n = 0, sumL = 0, sumH = 0
    const bass = [], high = []
    const fx = createFeatureExtractor(RATE)
    let carry = null
    let err = ''
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; ff.kill('SIGKILL') }, limitMs)
    ff.stderr.on('data', (d) => { err += d })
    ff.stdout.on('data', (chunk) => {
      if (carry) { chunk = Buffer.concat([carry, chunk]); carry = null }
      const usable = chunk.length - (chunk.length % 2)
      if (usable < chunk.length) carry = chunk.subarray(usable)
      for (let i = 0; i < usable; i += 2) {
        const x = chunk.readInt16LE(i) / 32768
        fx.push(x)
        low += aLow * (x - low)
        const hp = aHigh * (hpPrevOut + x - hpPrevIn)
        hpPrevIn = x; hpPrevOut = hp
        sumL += low * low; sumH += hp * hp
        if (++n >= hop) {
          bass.push(Math.sqrt(sumL / n)); high.push(Math.sqrt(sumH / n))
          n = 0; sumL = 0; sumH = 0
        }
      }
    })
    ff.on('error', (e) => { clearTimeout(timer); reject(e) })
    ff.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) return reject(new Error(`download too slow, skipped after ${Math.round(limitMs / 1000)} s (will retry next run)`))
      if (code !== 0 && bass.length < FPS * 30) return reject(new Error(err.trim().split('\n').pop() || `ffmpeg exited ${code}`))
      resolve({ bass, high, frames: fx.frames })
    })
  })
}

// Turn raw energy into 0..15 levels. Subtracting a slow-moving average keeps the
// beat hits ("onsets") rather than the overall loudness of the track.
function quantize(values) {
  const out = new Uint8Array(values.length)
  const win = FPS * 2
  let avg = values[0] || 0
  const flux = values.map((v) => { avg += (v - avg) / win; return Math.max(0, v - avg * 0.9) })
  const sorted = [...flux].filter((v) => v > 0).sort((a, b) => a - b)
  const top = sorted[Math.floor(sorted.length * 0.97)] || 1
  for (let i = 0; i < flux.length; i++) out[i] = Math.min(15, Math.round((flux[i] / top) * 15))
  return out
}

// Sum the half-second pitch-class profiles into 10 s windows, scaled 0..255.
function chromaWindows(frames) {
  const per = Math.round(CHROMA_SEC / FEATURE_HOP_SEC), n = Math.floor(frames.length / per)
  const out = new Uint8Array(n * 12)
  for (let w = 0; w < n; w++) {
    const acc = new Float64Array(12)
    for (let f = w * per; f < (w + 1) * per; f++) for (let c = 0; c < 12; c++) acc[c] += frames[f].chroma[c]
    const max = Math.max(...acc) || 1
    for (let c = 0; c < 12; c++) out[w * 12 + c] = Math.round((acc[c] / max) * 255)
  }
  return out
}

async function main() {
  const file = path.join(dataDir, 'episodes.json')
  const data = JSON.parse(await fs.readFile(file, 'utf8'))
  await fs.mkdir(beatsDir, { recursive: true })
  await fs.mkdir(cuesDir, { recursive: true })
  await fs.mkdir(chromaDir, { recursive: true })
  const started = Date.now()
  const keep = new Set(), keepCues = new Set(), keepChroma = new Set()
  const todo = []
  for (const show of data.shows) {
    for (const [i, ep] of (show.episodes || []).entries()) {
      const name = fileFor(ep.id), cueName = cueFileFor(ep.id)
      const info = tracklistInfo(ep.description, ep.duration)
      const needsCues = !info.hasTimes
      const hasBeats = await exists(path.join(beatsDir, name))
      if (hasBeats) { ep.beats = `beats/${name}`; keep.add(name) } else delete ep.beats
      let hasCues = false
      if (needsCues && await exists(path.join(cuesDir, cueName))) {
        try { const c = JSON.parse(await fs.readFile(path.join(cuesDir, cueName), 'utf8')); ep.cues = c.cues; ep.cueMethod = c.method; keepCues.add(cueName); hasCues = true } catch { /* redo it */ }
      }
      if (!hasCues) { delete ep.cues; delete ep.cueMethod }
      const hasChroma = await exists(path.join(chromaDir, name))
      if (hasChroma) { ep.chroma = `chroma/${name}`; keepChroma.add(name) } else delete ep.chroma
      if ((!hasBeats || !hasChroma || (needsCues && !hasCues)) && i < PER_SHOW) todo.push({ ep, name, cueName, show, info, needsCues })
    }
  }
  // Newest first, so a new episode is mapped before older back catalogue.
  todo.sort((a, b) => (b.ep.date || '').localeCompare(a.ep.date || ''))
  let done = 0
  for (const { ep, name, cueName, show, info, needsCues } of todo) {
    if (Date.now() - started > BUDGET_MS) { console.log(`Time budget used; ${todo.length - done} episode(s) left for the next run.`); break }
    const t0 = Date.now()
    try {
      const left = BUDGET_MS - (Date.now() - started)
      const { bass, high, frames } = await analyze(ep.audio, Math.max(30000, Math.min(EPISODE_MS, left)))
      const b = quantize(bass), h = quantize(high)
      let cueNote = ''
      if (needsCues) {
        const found = detectCues(frames, { expectedTracks: info.numbered >= 3 ? info.numbered : undefined })
        if (found) {
          await fs.writeFile(path.join(cuesDir, cueName), JSON.stringify(found) + '\n')
          ep.cues = found.cues; ep.cueMethod = found.method; keepCues.add(cueName)
          cueNote = `, ${found.cues.length} tracks ${found.method === 'list' ? 'placed from the tracklist' : 'estimated'}`
        }
      }
      const out = new Uint8Array(b.length)
      for (let i = 0; i < b.length; i++) out[i] = (b[i] << 4) | h[i]
      await fs.writeFile(path.join(beatsDir, name), out)
      ep.beats = `beats/${name}`
      keep.add(name)
      await fs.writeFile(path.join(chromaDir, name), chromaWindows(frames))
      ep.chroma = `chroma/${name}`
      keepChroma.add(name)
      await fs.writeFile(file, JSON.stringify(data, null, 1) + '\n') // save as we go
      console.log(`♪ ${show.name}: ${ep.title} — ${Math.round(b.length / FPS / 60)} min mapped${cueNote} in ${Math.round((Date.now() - t0) / 1000)} s`)
    } catch (error) {
      console.error(`✗ ${show.name}: ${ep.title} — ${error.message}`)
    }
    done++
  }
  // Forget maps of episodes that have left the feeds.
  for (const f of await fs.readdir(beatsDir)) if (f.endsWith('.bin') && !keep.has(f)) await fs.rm(path.join(beatsDir, f))
  for (const f of await fs.readdir(cuesDir)) if (f.endsWith('.json') && !keepCues.has(f)) await fs.rm(path.join(cuesDir, f))
  for (const f of await fs.readdir(chromaDir)) if (f.endsWith('.bin') && !keepChroma.has(f)) await fs.rm(path.join(chromaDir, f))
  await fs.writeFile(file, JSON.stringify(data, null, 1) + '\n')
  console.log(`${keep.size} episode(s) have beat maps; ${keepCues.size} have detected track starts.`)
}

await main()
