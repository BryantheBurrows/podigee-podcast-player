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
  const pos = positions[ep.id]
  els.nowResume.hidden = !(pos && pos.t > 30 && (!pos.d || pos.t / pos.d < 0.97))
  if (!els.nowResume.hidden) els.nowResume.textContent = `Picks up where you left off · ${fmtTime(pos.t)}`
  mountPlayer(ep, s, autoplay)
  setDeckEpisode(ep)
  loadBeats(ep).then(vizKick)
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
      attachDeck(audio)
      if (seekTo) { try { app.player.setCurrentTime(seekTo) } catch { /* not ready for seeking */ } }
      audio.addEventListener('play', () => {
        els.nowLabel.textContent = 'Now playing'
        if (current && !heard.has(current.id)) { heard.add(current.id); saveHeard(); render() }
      })
      audio.addEventListener('pause', () => { if (!audio.ended) els.nowLabel.textContent = 'Paused' })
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


// ---------- Player deck: big controls, track-by-track timeline ----------
const D = {
  deck: $('deck'), timeline: $('timeline'), rail: $('rail'), fill: $('fill'), marks: $('marks'), knob: $('knob'), bubble: $('bubble'),
  el: $('t-el'), rem: $('t-rem'), segLabel: $('seg-label'), nowTrack: $('now-track'),
  prev: $('prev'), back: $('back'), toggle: $('toggle'), fwd: $('fwd'), next: $('next'), prevLabel: $('prev-label'), nextLabel: $('next-label'),
  speed: $('speed'), tlToggle: $('tl-toggle'), epLink: $('ep-link'), tracklist: $('tracklist'),
}
const SECTION = 600 // seconds per section when a show publishes no track times
const SPEEDS = [1, 1.25, 1.5, 2, 0.75]
let segs = { kind: 'none', items: [] } // items: [{ start, title }]
let untimed = []
let dragT = null

const toSec = (str) => str.split(':').map(Number).reduce((a, n) => a * 60 + n, 0)

// Read a tracklist out of the show notes. Timed lines ("00:05:00 Artist - Title")
// become track markers; numbered lines without times are listed only.
function parseTracklist(desc, duration) {
  const timed = []
  const plain = []
  for (const line of String(desc || '').split('\n')) {
    const m = line.match(/^\s*(?:\d{1,3}[.)]\s*)?\[?((?:\d{1,2}:)?\d{1,2}:\d{2})\]?\s*[-–—:|]?\s*(.{2,})$/)
    if (m) { timed.push({ start: toSec(m[1]), title: m[2].trim() }); continue }
    const n = line.match(/^\s*\d{1,3}[.)]\s+(.{2,})$/)
    if (n) plain.push(n[1].trim())
  }
  const ordered = timed.every((t, i) => i === 0 || t.start > timed[i - 1].start)
  const fits = !duration || timed.every((t) => t.start < duration + 60)
  return { timed: timed.length >= 3 && ordered && fits ? timed : [], plain }
}

function duration() {
  const app = podigeeApp()
  const d = app && Number.isFinite(app.player.media.duration) ? app.player.media.duration : 0
  return d || current?.duration || 0
}
function position() {
  if (dragT != null) return dragT
  const app = podigeeApp()
  if (!app) return resumeAt(current?.id) || 0
  const p = app.player
  return p.media.src ? p.media.currentTime : p.currentTimeInSeconds || resumeAt(current?.id) || 0
}

function setDeckEpisode(ep) {
  const { timed, plain } = parseTracklist(ep.description, ep.duration)
  untimed = plain
  if (timed.length) segs = { kind: 'track', items: timed[0].start > 0 ? [{ start: 0, title: 'Intro' }, ...timed] : timed }
  else if ((ep.duration || 0) > SECTION * 2) segs = { kind: 'section', items: Array.from({ length: Math.ceil(ep.duration / SECTION) }, (_, i) => ({ start: i * SECTION, title: '' })) }
  else segs = { kind: 'none', items: [] }
  const word = segs.kind === 'track' ? 'track' : 'section'
  D.prev.setAttribute('aria-label', `Previous ${word}`); D.next.setAttribute('aria-label', `Next ${word}`)
  D.prevLabel.textContent = D.nextLabel.textContent = segs.kind === 'track' ? 'Track' : segs.kind === 'section' ? '10 min' : ''
  D.prev.hidden = D.next.hidden = segs.kind === 'none'
  D.epLink.hidden = !safeUrl(ep.link) || !/^https:/.test(ep.link)
  if (!D.epLink.hidden) D.epLink.href = ep.link
  // Tracklist panel
  D.tlToggle.hidden = !(segs.kind === 'track' || plain.length)
  D.tracklist.hidden = true; D.tlToggle.setAttribute('aria-expanded', 'false')
  if (segs.kind === 'track') {
    D.tracklist.innerHTML = segs.items.map((t, i) => `<li><button type="button" data-seek="${t.start}" data-i="${i}"><span class="tt">${esc(fmtTime(t.start))}</span><span>${esc(t.title)}</span></button></li>`).join('')
  } else if (plain.length) {
    D.tracklist.innerHTML = `<li class="note">This show doesn't publish track times, so these can't be jumped to.</li>` +
      plain.map((t, i) => `<li><div class="row"><span class="tt">${i + 1}</span><span>${esc(t)}</span></div></li>`).join('')
  } else D.tracklist.innerHTML = ''
  renderMarks()
  updateDeck()
}

function renderMarks() {
  const d = duration()
  if (!d || segs.items.length < 2) { D.marks.innerHTML = ''; return }
  D.marks.innerHTML = segs.items.slice(1).filter((t) => t.start < d).map((t) => `<i style="left:${(t.start / d) * 100}%"></i>`).join('') + '<b></b>'
}

function segIndex(t) {
  let i = -1
  for (let k = 0; k < segs.items.length; k++) if (segs.items[k].start <= t + 0.5) i = k
  return i
}

function updateDeck() {
  const t = position(), d = duration()
  const pct = d ? Math.min(100, (t / d) * 100) : 0
  D.fill.style.width = `${pct}%`
  D.knob.style.left = `${pct}%`
  D.el.textContent = fmtTime(t)
  D.rem.textContent = d ? `−${fmtTime(Math.max(0, d - t))}` : ''
  D.timeline.setAttribute('aria-valuemax', String(Math.round(d)))
  D.timeline.setAttribute('aria-valuenow', String(Math.round(t)))
  D.timeline.setAttribute('aria-valuetext', `${fmtTime(t)} of ${fmtTime(d)}`)
  const i = segIndex(t)
  const seg = segs.items[i]
  if (segs.kind === 'track' && seg) {
    D.segLabel.textContent = `Track ${i + 1} of ${segs.items.length}`
    D.nowTrack.hidden = false; D.nowTrack.textContent = seg.title
  } else if (segs.kind === 'section' && seg) {
    D.segLabel.textContent = `Section ${i + 1} of ${segs.items.length}`
    D.nowTrack.hidden = true
  } else { D.segLabel.textContent = ''; D.nowTrack.hidden = true }
  // highlight the current segment on the rail
  const band = D.marks.querySelector('b')
  if (band && seg && d) {
    const end = segs.items[i + 1] ? segs.items[i + 1].start : d
    band.style.left = `${(seg.start / d) * 100}%`; band.style.width = `${((end - seg.start) / d) * 100}%`
  }
  D.next.disabled = !(segs.items[i + 1] && segs.items[i + 1].start < (d || Infinity))
  D.prev.disabled = !(i > 0 || t > 3)
  D.tracklist.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i))
}

function seek(t) {
  const app = podigeeApp()
  if (!app) return
  const d = duration()
  t = Math.max(0, d ? Math.min(t, d - 1) : t)
  app.player.setCurrentTime(t || 0.001)
  updateDeck()
}

function setDeckState() {
  const app = podigeeApp()
  const a = app && app.player.media
  const playing = !!a && !a.paused
  D.deck.classList.toggle('is-playing', playing)
  D.deck.classList.toggle('is-loading', playing && a.readyState < 3)
  D.toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play')
}

let deckAudio = null
function attachDeck(audio) {
  if (deckAudio === audio) return
  deckAudio = audio
  for (const ev of ['timeupdate', 'seeked']) audio.addEventListener(ev, updateDeck)
  audio.addEventListener('durationchange', () => { renderMarks(); updateDeck() })
  for (const ev of ['play', 'pause', 'waiting', 'playing', 'canplay', 'emptied', 'ended']) audio.addEventListener(ev, () => { setDeckState(); vizKick() })
  audio.playbackRate = SPEEDS[Number(D.speed.dataset.i || 0)]
  setDeckState(); renderMarks(); updateDeck()
}

D.toggle.addEventListener('click', () => {
  const app = podigeeApp()
  if (!app) return
  if (app.player.media.paused) app.player.play(); else app.player.pause()
  setDeckState()
})
D.back.addEventListener('click', () => seek(position() - 15))
D.fwd.addEventListener('click', () => seek(position() + 30))
D.prev.addEventListener('click', () => {
  const t = position(), i = segIndex(t)
  if (i < 0) return seek(0)
  seek(t - segs.items[i].start > 3 ? segs.items[i].start : segs.items[Math.max(0, i - 1)].start)
})
D.next.addEventListener('click', () => {
  const i = segIndex(position())
  if (segs.items[i + 1]) seek(segs.items[i + 1].start)
})
D.speed.addEventListener('click', () => {
  const i = (Number(D.speed.dataset.i || 0) + 1) % SPEEDS.length
  D.speed.dataset.i = String(i)
  D.speed.textContent = `${SPEEDS[i]}×`
  const app = podigeeApp()
  if (app) { app.options.currentPlaybackRate = SPEEDS[i]; app.player.media.playbackRate = SPEEDS[i] }
})
D.tlToggle.addEventListener('click', () => {
  const open = D.tracklist.hidden
  D.tracklist.hidden = !open
  D.tlToggle.setAttribute('aria-expanded', String(open))
  if (open) D.tracklist.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
})
D.tracklist.addEventListener('click', (e) => {
  const b = e.target.closest('[data-seek]')
  if (!b) return
  seek(Number(b.dataset.seek))
  const app = podigeeApp()
  if (app && app.player.media.paused) app.player.play()
})

// Drag (or tap) anywhere on the timeline to move through the episode.
function timeAt(clientX) {
  const r = D.rail.getBoundingClientRect()
  return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * duration()
}
function showBubble(t, clientX) {
  const r = D.timeline.getBoundingClientRect()
  const seg = segs.items[segIndex(t)]
  D.bubble.hidden = false
  D.bubble.textContent = segs.kind === 'track' && seg ? `${fmtTime(t)} · ${seg.title}` : fmtTime(t)
  D.bubble.style.left = `${Math.min(r.width - 60, Math.max(60, clientX - r.left))}px`
}
D.timeline.addEventListener('pointerdown', (e) => {
  if (!duration()) return
  D.timeline.setPointerCapture(e.pointerId)
  D.timeline.classList.add('dragging')
  dragT = timeAt(e.clientX); showBubble(dragT, e.clientX); updateDeck()
})
D.timeline.addEventListener('pointermove', (e) => {
  if (dragT == null) return
  dragT = timeAt(e.clientX); showBubble(dragT, e.clientX); updateDeck()
})
const endDrag = (e, commit) => {
  if (dragT == null) return
  const t = dragT
  dragT = null
  D.timeline.classList.remove('dragging'); D.bubble.hidden = true
  if (commit) seek(t); else updateDeck()
}
D.timeline.addEventListener('pointerup', (e) => endDrag(e, true))
D.timeline.addEventListener('pointercancel', (e) => endDrag(e, false))
D.timeline.addEventListener('keydown', (e) => {
  const t = position()
  const step = { ArrowLeft: -15, ArrowRight: 30, PageDown: -300, PageUp: 300 }[e.key]
  if (step) { e.preventDefault(); seek(t + step) }
  else if (e.key === 'Home') { e.preventDefault(); seek(0) }
  else if (e.key === 'End') { e.preventDefault(); seek(duration() - 5) }
})


// ---------- Beat visuals ----------
// Each episode has a beat map made on GitHub (scripts/analyze-beats.mjs): bass and
// highs, 20 frames a second. While it plays, the light bars, the dot field and a
// soft flash follow that mix's own kicks and hats. The look is reshuffled per
// episode and per track (which bar leads, how it leans), so no two feel the same.
const VIZ_FPS = 20
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
let vizOn = store.read('visuals', !reduceMotion)
const beatCache = new Map()
let beatMap = null, beatFor = null, vizRaf = 0
let env = { k: 0, h: 0, f: 0 }
const sky = document.querySelector('.sky')
const D_viz = $('viz')

function hashNum(str) { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }

async function loadBeats(ep) {
  beatMap = null; beatFor = ep?.id || null
  if (!ep?.beats) return
  if (beatCache.has(ep.id)) { beatMap = beatCache.get(ep.id); return }
  try {
    const res = await fetch(`data/${ep.beats}`)
    if (!res.ok) return
    const buf = new Uint8Array(await res.arrayBuffer())
    beatCache.set(ep.id, buf)
    if (beatFor === ep.id) beatMap = buf
  } catch { /* no beat map: keep the gentle default motion */ }
}

function styleFor(ep, trackIndex) {
  const h = hashNum(`${ep?.id}|${trackIndex}`)
  const lead = h % 3 // which bar takes the kick
  const tiltDir = (h >> 3) % 2 ? 1 : -1
  const swing = 2 + ((h >> 5) % 5) // degrees of lean on the highs
  const split = 0.35 + ((h >> 9) % 40) / 100 // how much the other bars follow the kick vs the highs
  return { lead, tiltDir, swing, split }
}

function vizFrame() {
  vizRaf = 0
  const app = podigeeApp()
  const a = app && app.player.media
  if (!vizOn || !a || a.paused || !beatMap) { setVizIdle(); return }
  const i = Math.floor(a.currentTime * VIZ_FPS)
  const v = beatMap[i] || 0
  const kick = (v >> 4) / 15, hi = (v & 15) / 15
  // fast attack, smooth release
  env.k = kick > env.k ? kick : env.k * 0.86
  env.h = hi > env.h ? hi : env.h * 0.8
  env.f = kick > 0.66 ? 1 : env.f * 0.82
  const st = styleFor(current, segs.kind === 'track' ? segIndex(a.currentTime) : Math.floor(a.currentTime / 120))
  const others = (x) => x * st.split + env.h * (1 - st.split)
  const k = [others(env.k), others(env.k), others(env.k)]
  k[st.lead] = env.k
  sky.style.setProperty('--k1', k[0].toFixed(3)); sky.style.setProperty('--k2', k[1].toFixed(3)); sky.style.setProperty('--k3', k[2].toFixed(3))
  sky.style.setProperty('--hi', env.h.toFixed(3)); sky.style.setProperty('--flash', env.f.toFixed(3))
  sky.style.setProperty('--tilt', (st.tiltDir * st.swing * env.h).toFixed(2))
  D.deck.style.setProperty('--k2', env.k.toFixed(3))
  vizRaf = requestAnimationFrame(vizFrame)
}
function setVizIdle() {
  document.body.classList.toggle('beat', false)
  for (const n of ['--k1', '--k2', '--k3', '--hi', '--flash', '--tilt']) sky.style.removeProperty(n)
  D.deck.style.removeProperty('--k2')
}
function vizKick() {
  const app = podigeeApp()
  const playing = app && !app.player.media.paused
  const active = vizOn && playing && !!beatMap && !document.hidden
  document.body.classList.toggle('beat', active)
  if (active && !vizRaf) vizRaf = requestAnimationFrame(vizFrame)
  if (!active) { if (vizRaf) cancelAnimationFrame(vizRaf); vizRaf = 0; setVizIdle() }
  // without a beat map (or with visuals off) fall back to the gentle breathing / stillness
  document.body.classList.toggle('playing', !!playing && vizOn)
}
function setViz(on) {
  vizOn = on
  store.write('visuals', on)
  D_viz.setAttribute('aria-checked', String(on))
  D_viz.title = on ? 'Beat visuals on' : 'Beat visuals off'
  vizKick()
}
D_viz.addEventListener('click', () => setViz(!vizOn))
document.addEventListener('visibilitychange', vizKick)
D_viz.setAttribute('aria-checked', String(vizOn))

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
