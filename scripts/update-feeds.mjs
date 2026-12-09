// Checks every show's podcast feed, writes the latest episodes for the player
// and sends a phone notification (via ntfy) for each new episode.
//
//   node scripts/update-feeds.mjs
//
// Environment (all optional):
//   NTFY_TOPIC    ntfy topic to notify. Without it, no notifications are sent.
//   NTFY_SERVER   ntfy server (default https://ntfy.sh)
//   NTFY_TOKEN    access token, if your topic is protected
//   SITE_URL      address of the player, used as the notification's tap target
//   ITUNES_API    Apple directory API (default https://itunes.apple.com); for tests
//
// Files:
//   radio/shows.json         the list of shows (edit this to add or remove shows)
//   radio/data/episodes.json what the player reads
//   radio/data/state.json    episodes already seen, so each one is announced once

import { XMLParser } from 'fast-xml-parser'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const radio = path.join(root, 'radio')
const dataDir = path.join(radio, 'data')

const ITUNES_API = (process.env.ITUNES_API || 'https://itunes.apple.com').replace(/\/$/, '')
const NTFY_SERVER = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '')
const NTFY_TOPIC = process.env.NTFY_TOPIC || ''
const NTFY_TOKEN = process.env.NTFY_TOKEN || ''
const SITE_URL = process.env.SITE_URL || ''

const EPISODES_PER_SHOW = 25
// Only announce episodes published in the last few days, so a show that
// re-publishes its back catalogue doesn't flood your phone.
const ANNOUNCE_WITHIN_DAYS = 5
const USER_AGENT = 'TranceRadio/1.0 (+https://github.com/BryantheBurrows/podigee-podcast-player)'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
  cdataPropName: false,
  trimValues: true,
  isArray: (name) => name === 'item',
})

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

async function get(url, as = 'text') {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: as === 'json' ? 'application/json' : '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  return as === 'json' ? res.json() : res.text()
}

// Find a show's feed address in Apple's podcast directory.
async function lookupFeed(show) {
  if (show.appleId) {
    const r = await get(`${ITUNES_API}/lookup?id=${show.appleId}&entity=podcast`, 'json')
    const hit = (r.results || []).find((x) => x.feedUrl)
    if (hit) return hit.feedUrl
  }
  if (show.search) {
    const r = await get(`${ITUNES_API}/search?media=podcast&limit=10&term=${encodeURIComponent(show.search)}`, 'json')
    const want = show.search.toLowerCase()
    const hits = (r.results || []).filter((x) => x.feedUrl)
    const hit = hits.find((x) => (x.collectionName || '').toLowerCase() === want) || hits[0]
    if (hit) return hit.feedUrl
  }
  return null
}

const text = (v) => {
  if (v == null) return ''
  if (typeof v === 'object') return text(v['#text'] ?? '')
  return String(v)
}

const stripHtml = (html) =>
  text(html)
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()

// Browsers block http audio on an https page, so upgrade it. Podcast hosts serve https too.
const https = (url) => (url ? String(url).trim().replace(/^http:\/\//i, 'https://') : '')

function mediaKey(type, url) {
  const t = (type || '').toLowerCase()
  if (t.includes('mpeg') || t.includes('mp3') || /\.mp3(\?|$)/i.test(url)) return 'mp3'
  if (t.includes('mp4') || t.includes('m4a') || t.includes('aac') || /\.m4a(\?|$)/i.test(url)) return 'm4a'
  if (t.includes('opus') || /\.opus(\?|$)/i.test(url)) return 'opus'
  if (t.includes('ogg') || /\.og[ga](\?|$)/i.test(url)) return 'ogg'
  return 'mp3'
}

function parseDuration(v) {
  const s = text(v).trim()
  if (!s) return null
  if (/^\d+$/.test(s)) return Number(s)
  const parts = s.split(':').map(Number)
  if (parts.some(Number.isNaN)) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

function parseFeed(xml, show) {
  const doc = parser.parse(xml)
  const channel = doc?.rss?.channel
  if (!channel) throw new Error('not an RSS feed')
  const showImage = https(channel['itunes:image']?.['@href'] || text(channel.image?.url))
  const episodes = []
  for (const item of channel.item || []) {
    const enc = Array.isArray(item.enclosure) ? item.enclosure[0] : item.enclosure
    const audio = https(enc?.['@url'])
    if (!audio) continue
    const date = new Date(text(item.pubDate))
    const guid = text(item.guid) || audio
    episodes.push({
      id: `${show.id}:${guid}`,
      show: show.id,
      title: stripHtml(item.title) || 'Untitled episode',
      date: Number.isNaN(date.getTime()) ? null : date.toISOString(),
      audio,
      type: mediaKey(enc?.['@type'], audio),
      duration: parseDuration(item['itunes:duration']),
      image: https(item['itunes:image']?.['@href']) || showImage,
      link: https(text(item.link)),
      description: stripHtml(item['content:encoded'] || item.description || item['itunes:summary']).slice(0, 4000),
    })
  }
  episodes.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  return { image: showImage, title: stripHtml(channel.title), episodes: episodes.slice(0, EPISODES_PER_SHOW) }
}

async function notify(episode, show) {
  if (!NTFY_TOPIC) return false
  const headers = {
    Title: `New: ${show.name}`,
    Tags: 'headphones',
    Priority: 'default',
  }
  if (SITE_URL) headers.Click = `${SITE_URL.replace(/\/$/, '')}/#play=${encodeURIComponent(episode.id)}`
  if (episode.image) headers.Icon = episode.image
  if (NTFY_TOKEN) headers.Authorization = `Bearer ${NTFY_TOKEN}`
  // ntfy reads header values as Latin-1; send UTF-8 titles RFC 2047-encoded.
  for (const k of ['Title']) {
    if (/[^\x20-\x7e]/.test(headers[k])) headers[k] = `=?UTF-8?B?${Buffer.from(headers[k]).toString('base64')}?=`
  }
  const res = await fetch(`${NTFY_SERVER}/${encodeURIComponent(NTFY_TOPIC)}`, {
    method: 'POST',
    headers,
    body: `${episode.title} (${show.host})`,
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`ntfy answered ${res.status}`)
  return true
}

async function main() {
  const config = await readJson(path.join(radio, 'shows.json'), null)
  if (!config) throw new Error('radio/shows.json is missing or invalid')
  await fs.mkdir(dataDir, { recursive: true })
  const previous = await readJson(path.join(dataDir, 'episodes.json'), { shows: [] })
  const state = await readJson(path.join(dataDir, 'state.json'), { seen: {} })
  const firstRun = Object.keys(state.seen).length === 0

  const out = { title: config.title, updatedAt: new Date().toISOString(), shows: [] }
  const fresh = []
  let failures = 0

  for (const show of config.shows) {
    const base = { id: show.id, name: show.name, host: show.host, blurb: show.blurb, color: show.color }
    if (show.link && !show.appleId && !show.feed && !show.search) {
      out.shows.push({ ...base, kind: 'link', link: show.link, linkLabel: show.linkLabel || 'Listen' })
      continue
    }
    const before = previous.shows.find((s) => s.id === show.id)
    try {
      // Try the configured feed and the one Apple's directory lists, and keep
      // whichever has the newest episode (a show may leave an old feed behind).
      let feedUrl = null
      let parsed = null
      const tried = []
      for (const candidate of [show.feed, '__lookup__']) {
        if (!candidate) continue
        let url = candidate
        if (candidate === '__lookup__') {
          try { url = await lookupFeed(show) } catch (error) { console.warn(`  ${show.name}: directory lookup failed (${error.message})`); continue }
        }
        if (!url || tried.includes(url)) continue
        tried.push(url)
        try {
          const result = parseFeed(await get(url), show)
          const newest = result.episodes[0]?.date || ''
          if (!parsed || newest > (parsed.episodes[0]?.date || '')) {
            parsed = result
            feedUrl = url
          }
        } catch (error) {
          console.warn(`  ${show.name}: ${url} failed (${error.message})`)
        }
      }
      if (!parsed) throw new Error('no working feed found')
      out.shows.push({ ...base, kind: 'feed', feed: feedUrl, image: parsed.image, episodes: parsed.episodes, checkedAt: out.updatedAt })
      const seen = new Set(state.seen[show.id] || [])
      const knownShow = seen.size > 0
      const cutoff = Date.now() - ANNOUNCE_WITHIN_DAYS * 864e5
      for (const ep of parsed.episodes) {
        // Also match on title, so a show moving to a new host (new ids) isn't announced again.
        const titleKey = `title:${ep.title.toLowerCase().replace(/\s+/g, ' ')}`
        if (seen.has(ep.id) || seen.has(titleKey)) {
          seen.add(ep.id)
          seen.add(titleKey)
          continue
        }
        if (!firstRun && knownShow && ep.date && Date.parse(ep.date) >= cutoff) fresh.push({ ep, show })
        seen.add(ep.id)
        seen.add(titleKey)
      }
      // Keep the list bounded but long enough to remember everything still in the feed.
      state.seen[show.id] = [...seen].slice(-400)
      console.log(`✓ ${show.name}: ${parsed.episodes.length} episodes, latest ${parsed.episodes[0]?.date?.slice(0, 10) || 'n/a'}`)
    } catch (error) {
      failures++
      console.error(`✗ ${show.name}: ${error.message}`)
      // Keep the last good data so the player still works.
      if (before) out.shows.push({ ...before, ...base, kind: before.kind, error: error.message })
      else out.shows.push({ ...base, kind: 'feed', episodes: [], error: error.message })
    }
  }

  fresh.sort((a, b) => (a.ep.date || '').localeCompare(b.ep.date || ''))
  for (const { ep, show } of fresh) {
    try {
      const sent = await notify(ep, show)
      console.log(`${sent ? '🔔 notified' : '• new (notifications off)'}: ${show.name} — ${ep.title}`)
    } catch (error) {
      console.error(`  notification failed for ${ep.title}: ${error.message}`)
    }
  }
  if (firstRun) console.log('First run: remembered the current episodes. Alerts start with the next new one.')

  await fs.writeFile(path.join(dataDir, 'episodes.json'), JSON.stringify(out, null, 1) + '\n')
  await fs.writeFile(path.join(dataDir, 'state.json'), JSON.stringify(state, null, 1) + '\n')
  console.log(`${fresh.length} new episode(s). ${failures} show(s) failed.`)
  // Fail only if every feed failed — one flaky host shouldn't block the rest.
  const feedShows = config.shows.filter((s) => s.appleId || s.feed || s.search).length
  if (failures && failures === feedShows) process.exitCode = 1
}

await main()
