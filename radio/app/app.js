// Afterglow Radio — the player page.
// Reads data/episodes.json (written every hour by scripts/update-feeds.mjs),
// lists the episodes and plays them in the Podigee player.

const NEW_WITHIN_DAYS = 14
const PAGE = 30
const PLAYER_THEME = 'afterglow'
const FALLBACK_COLORS = { gdjb: '#f05a28', vonyc: '#22b3b5', 'pure-trance': '#f7b733', resonation: '#b9a6f2', asot: '#22b3b5', abgt: '#f05a28', fsoe: '#f7b733' }
const colorOf = (s) => (s && /^#[0-9a-f]{3,8}$/i.test(s.color || '') ? s.color : FALLBACK_COLORS[s?.id] || '#f05a28')

const $ = (id) => document.getElementById(id)
const els = {
  title: $('title'), checked: $('checked'), markAll: $('mark-all'),
  nowLabel: $('now-label'), nowTitle: $('now-title'), nowMeta: $('now-meta'), nowResume: $('now-resume'),
  slot: $('player-slot'), chips: $('chips'), list: $('episodes'), empty: $('empty'), more: $('more'),
  links: $('links'), listHeading: $('list-heading'),
}

// ---------- Saved per-browser state (heard episodes, playback positions) ----------
const store = {
  read(key, fallback) {
    try { const v = localStorage.getItem(`trance-radio:${key}`); return v ? JSON.parse(v) : fallback } catch { return fallback }
  },
  write(key, value) {
    try { localStorage.setItem(`trance-radio:${key}`, JSON.stringify(value)) } catch { /* storage unavailable */ }
  },
}
const heard = new Set(store.read('heard', []))
const positions = store.read('positions', {}) // id -> { t: seconds, d: duration }
const saveHeard = () => store.write('heard', [...heard].slice(-2000))
const savePositions = () => store.write('positions', positions)

// ---------- Helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const safeUrl = (u) => (/^https:\/\//i.test(u || '') || /^[\w./-]+$/.test(u || '') ? u : '')
const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const days = Math.floor((Date.now() - d.getTime()) / 864e5)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}
const fmtTime = (s) => {
  if (!s && s !== 0) return ''
  s = Math.round(s)
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
const fmtDuration = (s) => {
  if (!s) return ''
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60)
  return h ? `${h} h ${m ? `${m} min` : ''}`.trim() : `${m} min`
}
const isNew = (ep) => !heard.has(ep.id) && ep.date && Date.now() - Date.parse(ep.date) < NEW_WITHIN_DAYS * 864e5
const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>'

// ---------- Data ----------
let data = { shows: [] }
let episodes = []
const showsById = new Map()
let filter = 'all'
let shown = PAGE
let current = null

async function load() {
  try {
    const res = await fetch(`data/episodes.json?${Math.floor(Date.now() / 60000)}`)
    if (!res.ok) throw new Error(res.status)
    data = await res.json()
  } catch {
    els.nowLabel.textContent = 'The episode list could not be loaded.'
    els.empty.hidden = false
    els.empty.textContent = 'Episodes appear here after the first hourly feed check has run.'
    return
  }
  if (data.title) { els.title.textContent = data.title; document.title = data.title }
  for (const s of data.shows) showsById.set(s.id, s)
  episodes = data.shows.flatMap((s) => (s.episodes || []).map((e) => ({ ...e, show: s.id })))
  episodes.sort((a, b) => (b.date || '').localeCompare(a.date || ''))
  if (data.updatedAt) els.checked.textContent = `Checked ${fmtDate(data.updatedAt).toLowerCase() === 'today' ? `at ${new Date(data.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : fmtDate(data.updatedAt)}`
  renderLinks()
  render()

  const fromHash = decodeURIComponent((location.hash.match(/play=([^&]+)/) || [])[1] || '')
  const target = episodes.find((e) => e.id === fromHash)
  const resumeId = store.read('current', null)
  select(target || episodes.find((e) => e.id === resumeId) || episodes[0], { fromAlert: !!target })
}

// ---------- Rendering ----------
function render() {
  // Chips
  const feedShows = data.shows.filter((s) => s.kind === 'feed')
  const totalNew = episodes.filter(isNew).length
  const chip = (id, label, count, color) =>
    `<button class="chip" type="button" data-filter="${esc(id)}" aria-pressed="${filter === id}">${color ? `<span class="tick" style="background:${esc(color)}"></span>` : ''}${esc(label)}${count ? ` <span class="count">· ${count} new</span>` : ''}</button>`
  els.chips.innerHTML = chip('all', 'All shows', totalNew) +
    feedShows.map((s) => chip(s.id, s.name, episodes.filter((e) => e.show === s.id && isNew(e)).length, colorOf(s))).join('')
  els.markAll.hidden = totalNew === 0
  document.title = `${totalNew ? `(${totalNew}) ` : ''}${data.title || 'Afterglow Radio'}`

  // Episodes
  const list = episodes.filter((e) => filter === 'all' || e.show === filter)
  const show = filter === 'all' ? null : showsById.get(filter)
  els.listHeading.textContent = show ? `${show.name} · ${show.host}` : 'Latest episodes'
  els.empty.hidden = list.length > 0
  if (!list.length) els.empty.textContent = show?.error ? `This show's feed couldn't be read on the last check (${show.error}). It will be tried again within the hour.` : 'No episodes yet.'
  els.list.innerHTML = list.slice(0, shown).map((e) => {
    const s = showsById.get(e.show)
    const pos = positions[e.id]
    const pct = pos && pos.d ? Math.min(100, Math.round((pos.t / pos.d) * 100)) : 0
    const badge = isNew(e) ? '<span class="badge">New</span>' : heard.has(e.id) && pct >= 90 ? '<span class="badge heard">Heard</span>' : ''
    return `<li class="ep${current && current.id === e.id ? ' current' : ''}" data-id="${esc(e.id)}">
      <span class="strip" style="background:${esc(colorOf(s))}"></span>
      <img src="${esc(safeUrl(e.image) || safeUrl(s?.image))}" alt="" loading="lazy" width="64" height="64">
      <div>
        <div class="show">${esc(s?.name)}<span class="host"> · ${esc(s?.host)}</span> ${badge}</div>
        <h3>${esc(e.title)}</h3>
        ${pct ? `<div class="progress" aria-hidden="true"><i style="width:${pct}%"></i></div>` : ''}
      </div>
      <div class="meta">${esc(fmtDate(e.date))}${e.duration ? ` · ${esc(fmtDuration(e.duration))}` : ''}${pct && pct < 90 ? `<br><span> · </span>${esc(fmtTime(pos.t))} in` : ''}</div>
      <button class="play" type="button" data-play="${esc(e.id)}" aria-label="Play ${esc(e.title)}">${playIcon}</button>
      ${e.description ? `<details><summary>Show notes</summary><p class="notes">${esc(e.description)}</p></details>` : ''}
    </li>`
  }).join('')
  els.more.hidden = list.length <= shown
}

function renderLinks() {
  const linkShows = data.shows.filter((s) => s.kind === 'link')
  els.links.innerHTML = linkShows.map((s) => `<article class="link-card" style="--c:${esc(colorOf(s))}">
      <h3>${esc(s.name)}</h3>
      <p>${esc(s.host)}</p>
      <p>${esc(s.blurb)}</p>
      <a href="${esc(safeUrl(s.link))}" target="_blank" rel="noopener">${esc(s.linkLabel || 'Listen')} ↗</a>
    </article>`).join('')
  els.links.closest('section').hidden = linkShows.length === 0
}

// ---------- Player ----------
let positionTimer = null

function select(ep, { autoplay = false, fromAlert = false } = {}) {
  if (!ep) {
    els.nowLabel.textContent = 'No episodes yet'
    return
  }
  current = ep
  store.write('current', ep.id)
  const s = showsById.get(ep.show)
  els.nowLabel.textContent = fromAlert ? 'New episode — press play' : autoplay ? 'Now playing' : 'Ready to play'
  els.nowTitle.textContent = ep.title
  els.nowMeta.textContent = [s?.name, s?.host, fmtDate(ep.date), fmtDuration(ep.duration)].filter(Boolean).join(' · ')
  document.documentElement.style.setProperty('--show', colorOf(s))
  document.body.classList.remove('playing')
  const pos = positions[ep.id]
  els.nowResume.hidden = !(pos && pos.t > 30 && (!pos.d || pos.t / pos.d < 0.97))
  if (!els.nowResume.hidden) els.nowResume.textContent = `Picks up where you left off · ${fmtTime(pos.t)}`
  mountPlayer(ep, s, autoplay)
  render()
}

function podigeeEpisode(ep, s) {
  const notes = (ep.description || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
  return {
    media: { [ep.type || 'mp3']: ep.audio },
    title: esc(ep.title),
    subtitle: esc([s?.name, s?.host].filter(Boolean).join(' · ')),
    coverUrl: safeUrl(ep.image) || safeUrl(s?.image) || undefined,
    url: safeUrl(ep.link) || undefined,
    description: notes,
  }
}

// The Podigee player inside the iframe (same site, so we can reach it), once it's ready.
function podigeeApp() {
  try {
    const app = els.slot.querySelector('iframe')?.contentWindow?.player
    return app && app.player && app.player.media && app.theme ? app : null
  } catch { return null }
}

const resumeAt = (id) => {
  const saved = positions[id]
  return saved && saved.t > 30 && (!saved.d || saved.t / saved.d < 0.97) ? saved.t : 0
}

function mountPlayer(ep, s, autoplay) {
  const app = podigeeApp()
  if (app) {
    // Switch inside the existing player. This runs straight from your tap, so
    // browsers let the audio start (a freshly created player would be blocked).
    try {
      const p = app.player
      p.pause()
      app.episode = podigeeEpisode(ep, s)
      app.theme.updateView()
      p.loadFile()
      p.setCurrentTime(resumeAt(ep.id) || 0.001)
      if (autoplay) p.play()
      app.initializeExtensions()
      if (app.extensions.ProgressBar) app.extensions.ProgressBar.updateView()
      watchPlayer()
      return
    } catch (error) {
      console.warn('Switching episodes in place failed, reloading the player', error)
    }
  }
  window.trancePlayerConfig = {
    options: { theme: PLAYER_THEME },
    extensions: { Playlist: { disabled: true }, SubscribeBar: { disabled: true } },
    podcast: { title: s?.name || '' },
    episode: podigeeEpisode(ep, s),
  }
  hookedAudio = null
  els.slot.textContent = ''
  const script = document.createElement('script')
  script.className = 'podigee-podcast-player'
  script.src = 'build/javascripts/podigee-podcast-player.js'
  script.setAttribute('data-configuration', 'trancePlayerConfig')
  els.slot.appendChild(script)
  watchPlayer({ seekTo: resumeAt(ep.id), autoplay })
}

// Follow the player: show playing/paused, mark episodes heard, remember positions.
let hookedAudio = null
function watchPlayer({ seekTo = 0, autoplay = false } = {}) {
  clearInterval(positionTimer)
  const started = Date.now()
  positionTimer = setInterval(() => {
    const app = podigeeApp()
    const audio = app && app.player.media
    if (!audio) { if (Date.now() - started > 20000) clearInterval(positionTimer); return }
    if (hookedAudio !== audio) {
      hookedAudio = audio
      if (seekTo) { try { app.player.setCurrentTime(seekTo) } catch { /* not ready for seeking */ } }
      audio.addEventListener('play', () => {
        els.nowLabel.textContent = 'Now playing'
        document.body.classList.add('playing')
        if (current && !heard.has(current.id)) { heard.add(current.id); saveHeard(); render() }
      })
      audio.addEventListener('pause', () => { document.body.classList.remove('playing'); if (!audio.ended) els.nowLabel.textContent = 'Paused' })
      if (autoplay) {
        try { app.player.play() } catch { /* blocked */ }
        setTimeout(() => { if (audio.paused) els.nowLabel.textContent = 'Press play to start' }, 2500)
      }
    }
    if (current && audio.currentTime > 1) {
      const d = Number.isFinite(audio.duration) ? audio.duration : current.duration || 0
      const prev = positions[current.id]
      if (!prev || Math.abs(prev.t - audio.currentTime) >= 5) {
        positions[current.id] = { t: Math.round(audio.currentTime), d: Math.round(d) }
        savePositions()
        if (!audio.paused) els.nowResume.hidden = true
      }
    }
  }, 1000)
}

// ---------- Events ----------
els.chips.addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter]')
  if (!b) return
  filter = b.dataset.filter
  shown = PAGE
  render()
})
els.list.addEventListener('click', (e) => {
  const b = e.target.closest('[data-play]')
  if (!b) return
  const ep = episodes.find((x) => x.id === b.dataset.play)
  select(ep, { autoplay: true })
  document.querySelector('.stage').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
})
els.more.addEventListener('click', () => { shown += PAGE; render() })
els.markAll.addEventListener('click', () => { episodes.forEach((e) => heard.add(e.id)); saveHeard(); render() })
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent((location.hash.match(/play=([^&]+)/) || [])[1] || '')
  const ep = episodes.find((e) => e.id === id)
  if (ep) select(ep, { fromAlert: true })
})

load()
