// Afterglowing — the player page.
// Reads data/episodes.json (written every hour by scripts/update-feeds.mjs),
// lists the episodes and plays them in the Podigee player.

const NEW_WITHIN_DAYS = 14
const PAGE = 10
const PLAYER_THEME = 'afterglow'
const FALLBACK_COLORS = { gdjb: '#f05a28', vonyc: '#22b3b5', 'pure-trance': '#f7b733', resonation: '#b9a6f2', asot: '#22b3b5', abgt: '#f05a28', fsoe: '#f7b733' }
const colorOf = (s) => (s && /^#[0-9a-f]{3,8}$/i.test(s.color || '') ? s.color : FALLBACK_COLORS[s?.id] || '#f05a28')

const $ = (id) => document.getElementById(id)
const els = {
  title: $('title'), checked: $('checked'),
  nowLabel: $('now-label'), nowTitle: $('now-title'), nowMeta: $('now-meta'), nowResume: $('now-resume'),
  slot: $('player-slot'), chips: $('chips'), list: $('episodes'), empty: $('empty'), more: $('more'),
  links: $('links'), listHeading: $('list-heading'),
}

// ---------- Saved per-browser state (heard episodes, playback positions) ----------
// Running on a TV's own browser (LG webOS, or opened with ?tv=1 / the /tv link)
const IS_TV = /Web0S|webOS|NetCast|SmartTV|SMART-TV|Tizen/i.test(navigator.userAgent) || new URLSearchParams(location.search).has('tv')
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
  renderCrate()
  MIX.pool = null
  renderMix()
  openSharedMix()
  likeFromUrl()
  buildLibrary()
  spotifyReturn()

  const fromHash = decodeURIComponent((location.hash.match(/play=([^&]+)/) || [])[1] || '')
  const target = episodes.find((e) => e.id === fromHash)
  const resumeId = store.read('current', null)
  select(target || episodes.find((e) => e.id === resumeId) || episodes[0], { fromAlert: !!target })
  if (isReceiver) openStage()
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
  document.title = `${totalNew ? `(${totalNew}) ` : ''}${data.title || 'Afterglowing'}`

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
  document.getElementById('vibe-btn').hidden = false
  if (typeof mxRender === 'function') setTimeout(mxRender, 0)
  const s = showsById.get(ep.show)
  els.nowLabel.textContent = fromAlert ? 'New episode — press play' : autoplay ? 'Now playing' : 'Ready to play'
  els.nowTitle.textContent = ep.title
  els.nowMeta.textContent = [s?.name, s?.host, fmtDate(ep.date), fmtDuration(ep.duration)].filter(Boolean).join(' · ')
  document.documentElement.style.setProperty('--show', colorOf(s))
  const pos = positions[ep.id]
  els.nowResume.hidden = !(pos && pos.t > 30 && (!pos.d || pos.t / pos.d < 0.97))
  if (!els.nowResume.hidden) els.nowResume.textContent = `Picks up where you left off · ${fmtTime(pos.t)}`
  const remote = cast.active && !isReceiver
  mountPlayer(ep, s, autoplay && !remote)
  setDeckEpisode(ep)
  loadBeats(ep).then(vizKick)
  if (remote) castSend({ type: 'load', id: ep.id, t: resumeAt(ep.id), play: true })
  if (autoplay && !isReceiver) startCountdown()
  if (SV.stage && !SV.stage.hidden) updateStageEpisode()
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
      setTimeout(() => { try { airplayTarget() } catch { /* not ready */ } }, 0)
      attachDeck(audio)
      applyOutput(audio)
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
let trackSource = 'none'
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

function isPlaying() {
  if (cast.active) return cast.playing
  const app = podigeeApp()
  return !!app && !app.player.media.paused
}
function duration() {
  const app = podigeeApp()
  const d = app && Number.isFinite(app.player.media.duration) ? app.player.media.duration : 0
  return d || current?.duration || 0
}
function position() {
  if (dragT != null) return dragT
  if (cast.active) return cast.t + (cast.playing ? (performance.now() - cast.at) / 1000 : 0)
  const app = podigeeApp()
  if (!app) return resumeAt(current?.id) || 0
  const p = app.player
  return p.media.src ? p.media.currentTime : p.currentTimeInSeconds || resumeAt(current?.id) || 0
}

// Track starts for an episode: the show's own times, or the starts the hourly
// run found by listening to the mix (named from the show's numbered tracklist).
function trackPlan(ep) {
  const { timed, plain } = parseTracklist(ep.description, ep.duration)
  if (timed.length) return { timed, plain, source: 'times' }
  const cues = Array.isArray(ep.cues) ? ep.cues.filter((x) => Number.isFinite(x)) : []
  if (cues.length >= 3) {
    const named = ep.cueMethod === 'list' && plain.length
    return { timed: cues.map((start, i) => ({ start, title: named && plain[i] ? plain[i] : plain[i] || `Track ${i + 1}` })), plain, source: ep.cueMethod === 'list' ? 'detected' : 'estimated' }
  }
  return { timed: [], plain, source: 'none' }
}
function setDeckEpisode(ep) {
  const { timed, plain, source } = trackPlan(ep)
  trackSource = source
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
    const note = trackSource === 'detected' ? '<li class="note">Track starts found by listening to the mix — they can be a few seconds out.</li>'
      : trackSource === 'estimated' ? '<li class="note">This show doesn’t publish a tracklist, so tracks were found by listening to the mix and numbered.</li>' : ''
    D.tracklist.innerHTML = note + segs.items.map((t, i) => `<li><button type="button" data-seek="${t.start}" data-i="${i}"><span class="tt">${esc(fmtTime(t.start))}</span><span>${esc(t.title)}</span></button></li>`).join('')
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
  if (current) setSavedUi($('save-id'), isSaved(current, t))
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
  updateStage(t, d, i, seg)
}

function seek(t) {
  const d = duration()
  t = Math.max(0, d ? Math.min(t, d - 1) : t)
  if (cast.active) { castSend({ type: 'seek', t }); cast.t = t; cast.at = performance.now(); updateDeck(); return }
  const app = podigeeApp()
  if (!app) return
  app.player.setCurrentTime(t || 0.001)
  updateDeck()
}

function setDeckState() {
  const app = podigeeApp()
  const a = app && app.player.media
  const playing = cast.active ? cast.playing : !!a && !a.paused
  D.deck.classList.toggle('is-playing', playing)
  D.deck.classList.toggle('is-loading', !cast.active && playing && a.readyState < 3)
  D.toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play')
  SV.stage.classList.toggle('is-playing', playing)
  SV.toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play')
}

let deckAudio = null
function attachDeck(audio) {
  if (deckAudio === audio) return
  deckAudio = audio
  for (const ev of ['timeupdate', 'seeked']) audio.addEventListener(ev, updateDeck)
  audio.addEventListener('durationchange', () => { renderMarks(); updateDeck() })
  for (const ev of ['play', 'pause', 'waiting', 'playing', 'canplay', 'emptied', 'ended']) audio.addEventListener(ev, () => { setDeckState(); vizKick() })
  audio.addEventListener('play', () => { if (MP.playing) mixStop() })
  audio.addEventListener('play', () => { applyPlayerGain(); mxKick() })
  audio.playbackRate = SPEEDS[Number(D.speed.dataset.i || 0)]
  setDeckState(); renderMarks(); updateDeck()
}

D.toggle.addEventListener('click', () => togglePlay())
function togglePlay() {
  if (cast.active) { castSend({ type: 'toggle' }); return }
  const app = podigeeApp()
  if (!app) return
  const starting = app.player.media.paused
  if (starting) app.player.play(); else app.player.pause()
  setDeckState()
  if (starting && SV.stage.hidden && !isReceiver) startCountdown()
}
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
  startCountdown()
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
const sky = document.documentElement // beat variables live on the root so the sky and the stage view share them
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
  if (!vizOn || !isPlaying() || !beatMap) { setVizIdle(); return }
  const now = position()
  const i = Math.floor(now * VIZ_FPS)
  const v = beatMap[i] || 0
  const kick = (v >> 4) / 15, hi = (v & 15) / 15
  // fast attack, smooth release
  env.k = kick > env.k ? kick : env.k * 0.86
  env.h = hi > env.h ? hi : env.h * 0.8
  env.f = kick > 0.66 ? 1 : env.f * 0.82
  const st = styleFor(current, segs.kind === 'track' ? segIndex(now) : Math.floor(now / 120))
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
  const playing = isPlaying()
  const active = vizOn && playing && !!beatMap && !document.hidden
  document.body.classList.toggle('beat', active)
  SV.stage.classList.toggle('live', active)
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


// ---------- Stage view (full screen, made for TVs) ----------
const SV = {
  stage: $('stage'), exit: $('sv-exit'), show: $('sv-show'), title: $('sv-title'), ep: $('sv-ep'), fill: $('sv-fill'),
  el: $('sv-el'), rem: $('sv-rem'), seg: $('sv-seg'), prev: $('sv-prev'), toggle: $('sv-toggle'), next: $('sv-next'), save: $('sv-save'), onair: $('sv-onair'),
}
const isReceiver = !!(navigator.presentation && navigator.presentation.receiver) || new URLSearchParams(location.search).has('cast')
let countdownTimer = 0, idleTimer = 0, lastFocus = null

function startCountdown() {
  stopCountdown()
  if (isReceiver || !SV.stage.hidden) return
  let n = 2
  $('count-n').textContent = String(n)
  $('countdown').hidden = false
  countdownTimer = setInterval(() => {
    n -= 1
    if (n <= 0) { stopCountdown(); openStage() } else $('count-n').textContent = String(n)
  }, 1000)
}
function stopCountdown() { clearInterval(countdownTimer); countdownTimer = 0; $('countdown').hidden = true }
$('count-go').addEventListener('click', () => { stopCountdown(); openStage() })
$('count-cancel').addEventListener('click', stopCountdown)
$('open-stage').addEventListener('click', () => { stopCountdown(); openStage() })

function openStage() {
  if (!current) return
  lastFocus = document.activeElement
  SV.stage.hidden = false
  document.documentElement.style.overflow = 'hidden'
  SV.exit.hidden = isReceiver
  updateStageEpisode()
  updateDeck(); setDeckState(); vizKick()
  tripStart()
  wakeStage()
  ;(isReceiver ? SV.toggle : SV.exit).focus({ preventScroll: true })
}
function closeStage() {
  SV.stage.hidden = true
  tripStop()
  document.documentElement.style.overflow = ''
  $('list-heading').scrollIntoView({ block: 'start' })
  ;(lastFocus && document.contains(lastFocus) ? lastFocus : $('open-stage')).focus({ preventScroll: true })
}
function updateStageEpisode() {
  const s = showsById.get(current?.show)
  SV.show.textContent = [s?.name, s?.host].filter(Boolean).join(' · ')
  SV.ep.textContent = current?.title || ''
}
function updateStage(t, d, i, seg) {
  if (SV.stage.hidden) return
  SV.fill.style.width = `${d ? Math.min(100, (t / d) * 100) : 0}%`
  SV.el.textContent = fmtTime(t)
  SV.rem.textContent = d ? `−${fmtTime(Math.max(0, d - t))}` : ''
  SV.seg.textContent = D.segLabel.textContent
  const title = segs.kind === 'track' && seg ? seg.title : current?.title || ''
  if (SV.title.textContent !== title) SV.title.textContent = title
  SV.ep.hidden = !(segs.kind === 'track' && seg)
  SV.prev.disabled = D.prev.disabled || segs.kind === 'none'
  SV.next.disabled = D.next.disabled || segs.kind === 'none'
  setSavedUi(SV.save, isSaved(current, t))
}
function setSavedUi(btn, saved) {
  btn.classList.toggle('saved', saved)
  btn.setAttribute('aria-pressed', String(saved))
  const label = btn.querySelector('span')
  if (label) label.textContent = saved ? 'ID saved' : 'Save the ID'
}
// After 3 s still: hide the cursor. After 10 s: immersive, the visuals take the
// whole screen while the title and controls shrink to a small, still-working bar.
let immersiveTimer = 0
function wakeStage() {
  SV.stage.classList.remove('idle', 'immersive')
  clearTimeout(idleTimer); clearTimeout(immersiveTimer)
  idleTimer = setTimeout(() => SV.stage.classList.add('idle'), 3000)
  immersiveTimer = setTimeout(() => { if (!SV.stage.hidden && !document.querySelector('dialog[open]')) SV.stage.classList.add('immersive') }, 10000)
}
SV.exit.addEventListener('click', closeStage)
SV.toggle.addEventListener('click', () => togglePlay())
SV.prev.addEventListener('click', () => D.prev.click())
SV.next.addEventListener('click', () => D.next.click())
SV.save.addEventListener('click', saveId)
SV.stage.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || !SV.stage.classList.contains('immersive')) wakeStage() })
// a tap on a minimized button works first, then the UI grows back (so it doesn't move under the finger)
SV.stage.addEventListener('pointerdown', (e) => {
  if (SV.stage.classList.contains('immersive') && e.target.closest('button, a, input')) {
    clearTimeout(immersiveTimer)
    const wake = () => { clearTimeout(t); setTimeout(wakeStage, 0) }
    const t = setTimeout(() => { SV.stage.removeEventListener('click', wake, true); wakeStage() }, 700)
    SV.stage.addEventListener('click', wake, { capture: true, once: true })
  } else wakeStage()
})
SV.stage.addEventListener('wheel', wakeStage, { passive: true })
document.addEventListener('keydown', () => { if (!SV.stage.hidden) wakeStage() })
SV.stage.addEventListener('keydown', (e) => {
  wakeStage()
  if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') { if (!isReceiver) { e.preventDefault(); closeStage() } return }
  if (e.target.closest('button')) { if (e.key === 'MediaPlayPause') { e.preventDefault(); togglePlay() } return }
  if (e.key === ' ' || e.key === 'Enter' || e.key === 'MediaPlayPause') { e.preventDefault(); togglePlay() }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(position() - 15) }
  else if (e.key === 'ArrowRight') { e.preventDefault(); seek(position() + 30) }
  else if (e.key === 'MediaTrackNext') D.next.click()
  else if (e.key === 'MediaTrackPrevious') D.prev.click()
})

// ---------- Your Crate: IDs saved for later ----------
let crate = store.read('crate', [])
const saveCrate = () => store.write('crate', crate.slice(0, 300))
function idAt(ep, t) {
  const i = segIndex(t)
  const seg = segs.kind === 'track' ? segs.items[i] : null
  return seg ? { key: `${ep.id}@${seg.start}`, track: seg.title, t: seg.start, known: true } : { key: `${ep.id}@${Math.round(t / 30) * 30}`, track: `ID at ${fmtTime(t)}`, t: Math.round(t), known: false }
}
function isSaved(ep, t) { return !!ep && crate.some((c) => c.key === idAt(ep, t).key) }
function saveId() {
  if (!current) return
  const t = position()
  const id = idAt(current, t)
  if (crate.some((c) => c.key === id.key)) { toast('Already in your Crate'); return }
  const s = showsById.get(current.show)
  crate.unshift({ ...id, ep: current.id, epTitle: current.title, show: s?.name || '', savedAt: Date.now() })
  saveCrate(); renderCrate(); updateDeck()
  toast(id.known ? `Saved the ID: ${id.track}` : `Saved the ID at ${fmtTime(t)}. This show doesn't list track times, so it's saved by time.`)
}
$('save-id').addEventListener('click', saveId)
function renderCrate() {
  $('crate-section').hidden = crate.length === 0
  $('crate').innerHTML = crate.map((c, n) => {
    const there = episodes.some((e) => e.id === c.ep)
    const search = c.known ? `<a href="https://open.spotify.com/search/${encodeURIComponent(c.track.replace(/\[[^\]]*\]/g, '').trim())}" target="_blank" rel="noopener">Find it ↗</a>` : '<span></span>'
    return `<li class="crate-item">
      <button class="go" type="button" data-crate="${n}" ${there ? '' : 'disabled'}><span class="ct">${esc(c.track)}</span><span class="cm">${esc(c.show)} · ${esc(c.epTitle)} · ${esc(fmtTime(c.t))}${there ? '' : ' · no longer in the feed'}</span></button>
      ${search}
      <button class="del" type="button" data-del="${n}" aria-label="Remove ${esc(c.track)} from your Crate">Remove</button>
    </li>`
  }).join('')
}
$('crate').addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]')
  if (del) { crate.splice(Number(del.dataset.del), 1); saveCrate(); renderCrate(); updateDeck(); return }
  const go = e.target.closest('[data-crate]')
  if (!go) return
  const c = crate[Number(go.dataset.crate)]
  const ep = episodes.find((x) => x.id === c.ep)
  if (!ep) return
  positions[ep.id] = { t: Math.max(31, c.t), d: ep.duration || 0 }
  if (c.t <= 31) positions[ep.id].t = 0
  savePositions()
  select(ep, { autoplay: true })
})

let toastTimer = 0
function toast(msg, action) {
  const el = $('toast')
  el.textContent = msg; el.hidden = false
  el.onclick = action || null
  el.classList.toggle('has-action', !!action)
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true }, action ? 7000 : 3200)
}

// ---------- Cast to a device ----------
// Chrome (desktop and Android): the official Google Cast SDK sends the episode
// stream to a Chromecast, Google TV, Nest speaker or Cast-enabled TV, with the
// show's artwork on screen; this device stays the remote and keeps the visuals.
// Safari (iPhone, iPad, Mac): AirPlay picker for the audio.
const cast = { active: false, t: 0, at: 0, playing: false, device: '' }
const castButtons = [...document.querySelectorAll('.cast-btn')]
const GC = { ready: false, loading: false, ctx: null, player: null, ctrl: null }

function setCastUi() {
  for (const b of castButtons) {
    b.hidden = isReceiver || IS_TV
    const label = cast.active ? 'Stop casting' : 'Cast to device'
    const span = b.querySelector('.cast-label')
    if (span) span.textContent = label; else b.textContent = label
    b.setAttribute('aria-pressed', String(cast.active))
  }
  SV.onair.hidden = !cast.active
  SV.onair.textContent = cast.device ? `Casting to ${cast.device}` : 'Casting'
}

function castMime(ep) {
  const t = String(ep.type || (ep.audio || '').split('?')[0].split('.').pop() || 'mp3').toLowerCase()
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg' }[t] || 'audio/mpeg'
}
function castLoad(ep, t) {
  const session = GC.ctx && GC.ctx.getCurrentSession()
  if (!session || !ep) return
  const m = window.chrome.cast.media
  const s = showsById.get(ep.show)
  const info = new m.MediaInfo(ep.audio, castMime(ep))
  info.streamType = m.StreamType.BUFFERED
  const md = new m.MusicTrackMediaMetadata()
  md.title = ep.title
  md.artist = [s?.host, s?.name].filter(Boolean).join(' · ')
  md.albumName = s?.name || ''
  const img = safeUrl(ep.image) || safeUrl(s?.image)
  if (img) md.images = [new window.chrome.cast.Image(img)]
  info.metadata = md
  const req = new m.LoadRequest(info)
  req.currentTime = Math.max(0, t || 0)
  req.autoplay = true
  cast.t = req.currentTime; cast.at = performance.now(); cast.playing = true
  setDeckState(); vizKick(); updateDeck()
  session.loadMedia(req).catch(() => toast(`${cast.device || 'The device'} couldn't play this episode.`))
}
function castSend(msg) {
  if (!cast.active || !GC.player) return
  if (msg.type === 'load') castLoad(episodes.find((x) => x.id === msg.id), msg.t)
  else if (msg.type === 'toggle') GC.ctrl.playOrPause()
  else if (msg.type === 'seek') { GC.player.currentTime = Math.max(0, msg.t); GC.ctrl.seek() }
}
function castStarted() {
  if (cast.active) return
  const session = GC.ctx.getCurrentSession()
  cast.device = (session && session.getCastDevice().friendlyName) || 'your device'
  const resumeT = position()
  const app = podigeeApp()
  if (app) app.player.pause()
  cast.active = true
  setCastUi()
  // joining a session that is already playing something: just follow it
  if (GC.player.isMediaLoaded && GC.player.mediaInfo && GC.player.mediaInfo.contentId === current?.audio) {
    cast.t = GC.player.currentTime; cast.at = performance.now(); cast.playing = !GC.player.isPaused
    setDeckState(); vizKick()
  } else if (current) castLoad(current, resumeT)
  toast(`Playing on ${cast.device}. This screen is now the remote.`)
}
function castEnded() {
  if (!cast.active) return
  const t = position()
  cast.active = false; cast.playing = false; cast.device = ''
  setCastUi()
  // carry on from the same spot here (paused, so nothing blasts out of the phone)
  const app = podigeeApp()
  if (app && current && t > 1) { positions[current.id] = { t, d: duration() }; try { app.player.setCurrentTime(t) } catch { /* not loaded yet */ } }
  setDeckState(); vizKick(); updateDeck()
}
function initGoogleCast() {
  const f = window.cast && window.cast.framework
  if (!f || !window.chrome || !window.chrome.cast) return
  GC.ctx = f.CastContext.getInstance()
  GC.ctx.setOptions({
    receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
    autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
  })
  GC.player = new f.RemotePlayer()
  GC.ctrl = new f.RemotePlayerController(GC.player)
  const E = f.RemotePlayerEventType
  GC.ctrl.addEventListener(E.IS_CONNECTED_CHANGED, () => { if (GC.player.isConnected) castStarted(); else castEnded() })
  GC.ctrl.addEventListener(E.CURRENT_TIME_CHANGED, () => {
    if (!cast.active) return
    cast.t = GC.player.currentTime; cast.at = performance.now(); updateDeck()
  })
  GC.ctrl.addEventListener(E.IS_PAUSED_CHANGED, () => {
    if (!cast.active) return
    cast.playing = !GC.player.isPaused; cast.t = GC.player.currentTime; cast.at = performance.now()
    setDeckState(); vizKick()
  })
  GC.ready = true
  if (GC.player.isConnected) castStarted()
}
function loadGoogleCast() {
  // The Cast SDK only works in Chrome-based browsers and says so itself (iPhone browsers are all Safari inside)
  if (isReceiver || /iPhone|iPad|iPod/.test(navigator.userAgent)) return
  GC.loading = true
  window.__onGCastApiAvailable = (ok) => { GC.loading = false; if (ok) initGoogleCast() }
  const s = document.createElement('script')
  s.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'
  s.async = true
  s.onerror = () => { GC.loading = false }
  document.head.appendChild(s)
}
// Safari tells each audio element whether any AirPlay device is reachable.
const airplay = { el: null, available: null }
function airplayTarget() {
  const app = podigeeApp()
  const a = app && app.player.media
  if (!a) return null
  a.setAttribute('x-webkit-airplay', 'allow')
  if (airplay.el !== a) {
    airplay.el = a; airplay.available = null
    a.addEventListener('webkitplaybacktargetavailabilitychanged', (e) => { airplay.available = e.availability === 'available' })
  }
  return typeof a.webkitShowPlaybackTargetPicker === 'function' ? a : null
}
async function castClick() {
  if (cast.active) { GC.ctx.endCurrentSession(true); return }
  if (GC.ready) {
    const noneFound = () => GC.ctx.getCastState() === window.cast.framework.CastState.NO_DEVICES_AVAILABLE
    try { await GC.ctx.requestSession() } catch (error) {
      const cancelled = error === 'cancel' || error?.code === 'cancel'
      if (!cancelled || noneFound()) openCastHelp()
    }
    return
  }
  if (GC.loading) { toast('Casting is still getting ready — try again in a moment.'); return }
  if ('WebKitPlaybackTargetAvailabilityEvent' in window || /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && !window.chrome) {
    if (!current) { toast('Pick an episode first, then cast it.'); return }
    const a = airplayTarget()
    if (a) {
      a.webkitShowPlaybackTargetPicker()
      setTimeout(() => toast("Don't see your TV? Tap here for help", () => openCastHelp()), 600)
      return
    }
    toast('Start the episode, then tap Cast again — or use AirPlay in Control Center.')
    return
  }
  openCastHelp()
}
castButtons.forEach((b) => b.addEventListener('click', castClick))
setCastUi()
loadGoogleCast()

// Running on the TV: wait for the remote, play what it says, report back.
if (isReceiver) {
  document.body.classList.add('receiver')
  const handle = (conn) => {
    conn.addEventListener('message', (e) => {
      let m; try { m = JSON.parse(e.data) } catch { return }
      const app = podigeeApp()
      if (m.type === 'load') {
        const ep = episodes.find((x) => x.id === m.id)
        if (!ep) return
        positions[ep.id] = { t: m.t || 0, d: ep.duration || 0 }
        select(ep, { autoplay: !!m.play })
        openStage()
      } else if (m.type === 'toggle' && app) { if (app.player.media.paused) app.player.play(); else app.player.pause() }
      else if (m.type === 'seek' && app) app.player.setCurrentTime(m.t || 0.001)
    })
    setInterval(() => {
      const app = podigeeApp()
      if (app && conn.state === 'connected') conn.send(JSON.stringify({ type: 'status', t: app.player.media.currentTime, playing: !app.player.media.paused, id: current?.id }))
    }, 1000)
  }
  if (navigator.presentation && navigator.presentation.receiver) {
    navigator.presentation.receiver.connectionList.then((list) => {
      list.connections.forEach(handle)
      list.addEventListener('connectionavailable', (e) => handle(e.connection))
    })
  }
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
window.addEventListener('hashchange', () => {
  const id = decodeURIComponent((location.hash.match(/play=([^&]+)/) || [])[1] || '')
  const ep = episodes.find((e) => e.id === id)
  if (ep) select(ep, { fromAlert: true })
})

load()

// ---------- Type preview: ?type=lineup | cdj, to compare against the house style ----------
const TYPE_FONTS = {
  lineup: 'family=Big+Shoulders+Display:wght@700;800&family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@500;600;700',
  cdj: 'family=Space+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700',
}
const TYPE_NAMES = { '': 'Wide', lineup: 'Lineup', cdj: 'CDJ' }
function setType(t) {
  if (!(t in TYPE_NAMES)) t = ''
  if (t && TYPE_FONTS[t] && !document.getElementById(`font-${t}`)) {
    const l = document.createElement('link')
    l.id = `font-${t}`; l.rel = 'stylesheet'
    l.href = `https://fonts.googleapis.com/css2?${TYPE_FONTS[t]}&display=swap`
    document.head.appendChild(l)
  }
  if (t) document.documentElement.dataset.type = t; else delete document.documentElement.dataset.type
  document.querySelectorAll('.type-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t)))
}
{
  const q = new URLSearchParams(location.search).get('type')
  // Wide is the house style now; other presets only show while previewing with ?type=
  const t = q != null && q !== 'wide' ? q : ''
  setType(t)
  if (q != null) {
    const bar = document.createElement('div')
    bar.className = 'type-switch'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Try a typeface')
    bar.innerHTML = Object.entries(TYPE_NAMES).map(([k, v]) => `<button type="button" data-t="${k}" aria-pressed="${k === document.documentElement.dataset.type || (!k && !document.documentElement.dataset.type)}">${v}</button>`).join('')
    bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setType(b.dataset.t) })
    document.body.appendChild(bar)
  }
}

// ---------- Bluetooth / speaker output ----------
// Pairing happens in the phone or computer's own settings; a web page can only
// choose which connected output plays the music, so each browser gets its best route.
const outMenu = document.getElementById('out-menu')
function engineAudio() { const app = podigeeApp(); return app && app.player.media }
function applyOutput(a) {
  const id = store.read('output', '')
  if (id && a && typeof a.setSinkId === 'function') a.setSinkId(id).catch(() => store.write('output', ''))
}
function closeOutMenu() { outMenu.hidden = true; document.removeEventListener('pointerdown', outsideOutMenu, true) }
function outsideOutMenu(e) { if (!outMenu.contains(e.target) && !e.target.closest('.bt-btn')) closeOutMenu() }
function showOutMenu(btn, devices, a) {
  const chosen = a.sinkId || ''
  outMenu.innerHTML = `<p class="om-title">Play through</p>` + devices.map((d) =>
    `<button type="button" role="menuitemradio" aria-checked="${d.deviceId === chosen || (!chosen && d.deviceId === 'default')}" data-id="${esc(d.deviceId)}">${esc(d.label || 'Speaker')}</button>`).join('') +
    `<p class="om-note">Don't see your speaker? Pair it in Bluetooth settings first.</p>`
  const r = btn.getBoundingClientRect()
  outMenu.hidden = false
  const w = outMenu.offsetWidth, h = outMenu.offsetHeight
  outMenu.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`
  outMenu.style.top = `${r.top - h - 10 > 12 ? r.top - h - 10 : r.bottom + 10}px`
  document.addEventListener('pointerdown', outsideOutMenu, true)
  outMenu.querySelector('[aria-checked="true"], button')?.focus()
}
outMenu.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-id]'); if (!b) return
  const a = engineAudio()
  try { await a.setSinkId(b.dataset.id === 'default' ? '' : b.dataset.id); store.write('output', b.dataset.id === 'default' ? '' : b.dataset.id); toast(`Playing through ${b.textContent}`) }
  catch { toast("Couldn't switch to that speaker. Check it's still connected.") }
  closeOutMenu()
})
outMenu.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOutMenu() })
async function outputClick(e) {
  const btn = e.currentTarget
  if (!outMenu.hidden) { closeOutMenu(); return }
  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || ('WebKitPlaybackTargetAvailabilityEvent' in window && !window.chrome)
  if (!current) { toast('Pick an episode first, then choose where it plays.'); return }
  const a = engineAudio()
  if (!a) { toast('Give the episode a second to load, then try again.'); return }
  // Safari: Apple's picker lists AirPods, Bluetooth speakers and AirPlay together
  if (isApple && typeof a.webkitShowPlaybackTargetPicker === 'function') { a.webkitShowPlaybackTargetPicker(); return }
  if (isApple) { toast('Open Control Center, long-press the music controls and tap the AirPlay icon to pick your Bluetooth speaker or AirPods.'); return }
  // Firefox: the browser's own speaker chooser
  if (navigator.mediaDevices && typeof navigator.mediaDevices.selectAudioOutput === 'function' && typeof a.setSinkId === 'function') {
    try { const d = await navigator.mediaDevices.selectAudioOutput(); await a.setSinkId(d.deviceId); store.write('output', d.deviceId); toast(`Playing through ${d.label || 'your speaker'}`) }
    catch (err) { if (err && err.name !== 'NotAllowedError' && err.name !== 'AbortError') toast("Couldn't open the speaker list.") }
    return
  }
  if (/Android/.test(navigator.userAgent)) { toast('Turn on Bluetooth and connect your speaker or headphones in Android settings — Afterglow plays through it automatically. You can switch outputs from the media controls too.'); return }
  // Chrome on a computer: list connected outputs when Chrome shares their names
  if (typeof a.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
    const outs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.label)
    if (outs.length > 1) { showOutMenu(btn, outs, a); return }
  }
  toast("Connect your Bluetooth speaker or headphones in your computer's Bluetooth settings and Afterglow plays through it. To switch, use the sound output menu in your system settings.")
}
document.querySelectorAll('.bt-btn').forEach((b) => { b.hidden = isReceiver || IS_TV; b.addEventListener('click', outputClick) })

// ---------- Casting help: the usual reasons a TV on the same Wi-Fi doesn't show up ----------
function castHelpFor() {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const chrome = !!window.chrome && !ios
  const mac = /Macintosh/.test(ua) && !ios
  const NOT_CAST = 'Samsung, Roku, Fire TV, Apple TV and LG TVs from before 2024 don’t use Google Cast: they use AirPlay (LG from 2018 on, newer Samsung, every Apple TV). LG TVs from 2024, and 2022–23 LG OLEDs updated to webOS 24, have Google Cast too, once the TV’s software is up to date.'
  const SAME_NET = 'Use the same Wi-Fi as the TV, not a guest network or a separate 5 GHz/2.4 GHz “-5G” network, and switch off any VPN while casting.'
  if (ios) return {
    lead: 'On iPhone and iPad, websites can only play to AirPlay devices: Apple TV, HomePod, AirPlay speakers and AirPlay TVs (most newer Samsung, LG, Sony and Vizio). Chromecast and Google TV can’t be reached from a website on iPhone.',
    steps: [
      'Turn AirPlay on in the TV: on LG press Home and open the AirPlay card (or Settings › General › Devices › TV Management / AirPlay); on Samsung, Settings › General › Apple AirPlay Settings. Set “Require code” to First time only. A soundbar on the TV’s HDMI ARC plays whatever the TV plays.',
      SAME_NET,
      'Still nothing? Start the episode, open Control Center, press and hold the music controls and tap the AirPlay icon.',
      'Have a Chromecast or Google TV? Open Afterglowing in Chrome on an Android phone or a computer instead.',
    ] }
  if (chrome && mac) return {
    lead: 'Chrome on a Mac finds Chromecasts, Google TVs and TVs with Chromecast built in (Sony, Philips, TCL, Hisense and more).',
    steps: [
      'Let Chrome see your network: on the Mac open System Settings › Privacy & Security › Local Network, switch on Google Chrome, then quit and reopen Chrome. This is the most common reason nothing shows up.',
      NOT_CAST + ' For those, open Afterglowing in Safari on this Mac and tap Cast to device.',
      SAME_NET,
      'Check the TV shows up in Chrome’s own menu (⋮ › Cast…). If it doesn’t there either, restart the TV or Chromecast and your router.',
    ] }
  if (chrome && /Android/.test(ua)) return {
    lead: 'Chrome on Android finds Chromecasts, Google TVs and TVs with Chromecast built in.',
    steps: [
      'Give Chrome permission to find devices: Settings › Apps › Chrome › Permissions › Nearby devices › Allow.',
      'Check the TV appears in the Google Home app. If it doesn’t, restart it and your router.',
      NOT_CAST,
      SAME_NET,
    ] }
  if (chrome) return {
    lead: 'Chrome finds Chromecasts, Google TVs and TVs with Chromecast built in.',
    steps: [
      'On Windows, set your Wi-Fi to a Private network (Settings › Network & internet › Wi-Fi › your network) and allow Chrome through the firewall on private networks.',
      NOT_CAST,
      SAME_NET,
      'Check the TV shows up in Chrome’s own menu (⋮ › Cast…). If not, restart the TV or Chromecast and your router.',
    ] }
  if (mac) return {
    lead: 'Safari on a Mac plays to AirPlay devices: Apple TV, HomePod, AirPlay speakers and AirPlay TVs.',
    steps: [
      'Turn AirPlay on in the TV (Samsung and LG: Settings › General › Apple AirPlay Settings).',
      SAME_NET,
      'Have a Chromecast or Google TV? Open Afterglowing in Chrome instead.',
    ] }
  return {
    lead: 'This browser can’t cast. Open Afterglowing in Chrome (Android, Windows, Mac) for Chromecast and Google TV, or in Safari (iPhone, iPad, Mac) for AirPlay.',
    steps: [SAME_NET] }
}
function openCastHelp() {
  const h = castHelpFor()
  $('ch-title').textContent = 'Can’t see your TV or speaker?'
  $('ch-lead').textContent = h.lead
  $('ch-steps').innerHTML = h.steps.map((t) => `<li>${esc(t)}</li>`).join('')
  const d = $('cast-help')
  if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '')
}
$('cast-help').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close() })

// ---------- Trip mode: beat-driven shader visuals for the stage view ----------
// A kaleidoscope tunnel that punches in on every kick, splits its colours and
// glitches on the highs. Each track gets its own folds, spin and palette.
// Strobes are capped low, and it stays off for people who prefer reduced motion.
const TRIP_FRAG = `precision mediump float;
uniform vec2 uRes; uniform float uT, uK, uH, uF, uSeed; uniform vec3 uShow;
#define PI 3.14159265
vec3 pal(float t, vec3 d) { return 0.5 + 0.5 * cos(6.28318 * (t + d)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 scene(vec2 uv) {
  float segs = floor(5.0 + mod(uSeed * 37.0, 5.0));
  float dir = fract(uSeed * 7.0) < 0.5 ? 1.0 : -1.0;
  uv *= 1.0 - uK * 0.18;
  uv = rot(uT * 0.08 * dir + uH * 0.3) * uv;
  float r = length(uv);
  float a = atan(uv.y, uv.x);
  float seg = PI * 2.0 / segs;
  a = abs(mod(a, seg) - seg * 0.5);
  vec2 k = vec2(cos(a), sin(a)) * r;
  float z = 0.35 / (r + 0.02) + uT * (0.55 + uK * 1.6);
  float rings = sin(z * 6.0 - uK * 3.0);
  float spokes = sin(a * segs * 2.0 + z * 1.5 + uT * 0.8 * dir);
  float grid = sin(k.x * 18.0 + uT) * sin(k.y * 18.0 - uT * 1.3);
  float m1 = fract(uSeed * 13.0), m2 = fract(uSeed * 29.0);
  float v = mix(rings, spokes, m1) + grid * (0.25 + m2 * 0.5) * (0.5 + uH);
  float glow = smoothstep(0.3, 0.8, v * 0.5 + 0.5);
  vec3 col = pal(z * 0.07 + uT * 0.03 + uSeed, vec3(0.0, 0.33, 0.67) + uSeed);
  col = mix(col, uShow, 0.4) * glow;
  float line = 1.0 - smoothstep(0.0, 0.07 + uH * 0.05, abs(v));
  col += mix(vec3(1.0), uShow, 0.5) * line * (0.35 + uK * 0.9);
  col += uShow * smoothstep(0.08, 0.0, abs(fract(z * 0.5) - 0.5) - 0.02) * uK * 1.3;
  col *= smoothstep(0.0, 0.28, r);
  col += uShow * 0.3 * exp(-r * 6.0) * (0.4 + uK);
  return col;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float band = floor(gl_FragCoord.y / uRes.y * 24.0);
  float g = step(0.8, hash(vec2(band, floor(uT * 12.0)))) * smoothstep(0.35, 0.9, uH);
  uv.x += (hash(vec2(band, floor(uT * 20.0))) - 0.5) * 0.22 * g;
  float ca = 0.004 + uK * 0.022;
  vec3 col = vec3(scene(uv * (1.0 + ca)).r, scene(uv).g, scene(uv * (1.0 - ca)).b);
  col += vec3(1.0, 0.95, 0.9) * uF * 0.16;
  col *= 0.93 + 0.07 * sin(gl_FragCoord.y * 1.6);
  vec2 q = gl_FragCoord.xy / uRes;
  col *= 0.3 + 0.7 * pow(16.0 * q.x * q.y * (1.0 - q.x) * (1.0 - q.y), 0.25);
  gl_FragColor = vec4(col, 1.0);
}`
const TRIP = { canvas: $('sv-trip'), gl: null, u: null, raf: 0, t: 0, last: 0, k: 0, h: 0, f: 0, show: '', rgb: [0.7, 0.6, 0.95],
  on: store.read('trip', true), ok: null }
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
function tripInit() {
  if (TRIP.ok !== null) return TRIP.ok
  try {
    const gl = TRIP.canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('no webgl')
    const sh = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x }
    const prog = gl.createProgram()
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, TRIP_FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    TRIP.u = Object.fromEntries(['uRes', 'uT', 'uK', 'uH', 'uF', 'uSeed', 'uShow'].map((n) => [n, gl.getUniformLocation(prog, n)]))
    TRIP.gl = gl; TRIP.ok = true
    TRIP.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); TRIP.ok = false; tripApplyMode() })
  } catch (error) { console.warn('Trip visuals unavailable', error); TRIP.ok = false }
  return TRIP.ok
}
function tripActive() { return TRIP.on && !reducedMotion.matches && !SV.stage.hidden }
// Stage look: MilkDrop (projectM-style presets via Butterchurn) by default, or the
// calmer Vanta scenes ("Artistic"). Either one stands in if the other can't load.
const LOOK = { v: store.read('stage-look', 'milk') }
const wantMilk = () => (LOOK.v === 'milk' && MILK.state !== 'failed') || VANTA.state === 'failed'
function tripApplyMode() {
  const milkMode = wantMilk()
  const vanta = TRIP.on && !milkMode && VANTA.state === 'ready'
  const on = TRIP.on && !reducedMotion.matches && !vanta && (milkMode ? (milkReady() || TRIP.ok !== false) : VANTA.state === 'failed' && (TRIP.ok !== false || milkReady()))
  const sb = $('sv-style'); if (sb) { sb.querySelector('span').textContent = LOOK.v === 'milk' ? 'MilkDrop' : 'Artistic'; sb.setAttribute('aria-label', `Visual style: ${LOOK.v === 'milk' ? 'MilkDrop' : 'Artistic'}`) }
  SV.stage.classList.toggle('vanta', vanta)
  SV.stage.classList.toggle('trip', on)
  SV.stage.classList.toggle('milk', on && milkReady())
  $('sv-next-look').hidden = !(vanta || (on && milkReady()))
  const b = $('sv-trip-btn'); b.setAttribute('aria-checked', String(on)); b.hidden = false
}
function tripStart() {
  tripApplyMode()
  if (!tripActive()) return
  if (wantMilk()) {
    vantaStop(); milkLoad(); tripInit()
    if (!TRIP.raf) { TRIP.last = performance.now(); TRIP.raf = requestAnimationFrame(tripFrame) }
    return
  }
  vantaLoad()
  if (VANTA.state === 'failed') milkLoad()
  if (VANTA.state !== 'failed') { if (!TRIP.raf) { TRIP.last = performance.now(); TRIP.raf = requestAnimationFrame(tripFrame) } return }
  if (!tripInit() && !milkReady()) { tripApplyMode(); return }
  if (!TRIP.raf) { TRIP.last = performance.now(); TRIP.raf = requestAnimationFrame(tripFrame) }
}
function tripStop() { if (TRIP.raf) cancelAnimationFrame(TRIP.raf); TRIP.raf = 0; vantaStop() }
function tripFrame(ts) {
  TRIP.raf = 0
  if (!tripActive() || document.hidden) return
  const dt = Math.min(0.1, (ts - TRIP.last) / 1000); TRIP.last = ts
  const playing = isPlaying()
  const now = position()
  // beat: from the episode's beat map, or a gentle 128 BPM pulse when there's none yet
  let kick = 0, hi = 0
  if (playing && vizOn) {
    if (beatMap) { const v = beatMap[Math.floor(now * VIZ_FPS)] || 0; kick = (v >> 4) / 15; hi = (v & 15) / 15 }
    else { const ph = (now * 128 / 60) % 1; kick = Math.pow(1 - ph, 6) * 0.7; hi = 0.25 + 0.2 * Math.sin(now * 3) }
  }
  TRIP.k = kick > TRIP.k ? kick : TRIP.k * 0.86
  TRIP.h = hi > TRIP.h ? hi : TRIP.h * 0.8
  TRIP.f = kick > 0.66 ? 1 : TRIP.f * 0.8
  TRIP.t += dt * (playing ? 1 + TRIP.h * 0.6 : 0.2)
  if (wantMilk() && milkReady()) { milkDraw(now, kick, hi, playing); TRIP.raf = requestAnimationFrame(tripFrame); return }
  if (!wantMilk() && VANTA.state !== 'failed') { vantaBeat(now, TRIP.k, TRIP.h, playing); TRIP.raf = requestAnimationFrame(tripFrame); return }
  if (milkReady()) { milkDraw(now, kick, hi, playing); TRIP.raf = requestAnimationFrame(tripFrame); return }
  if (!TRIP.gl) { TRIP.raf = requestAnimationFrame(tripFrame); return }
  const gl = TRIP.gl, c = TRIP.canvas
  const w = c.clientWidth, h = c.clientHeight
  const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt((IS_TV ? 420000 : 700000) / Math.max(1, w * h)))
  const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale))
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; gl.viewport(0, 0, W, H) }
  const show = getComputedStyle(document.documentElement).getPropertyValue('--show').trim()
  if (show !== TRIP.show) {
    TRIP.show = show
    const m = show.match(/^#([0-9a-f]{6})$/i)
    if (m) TRIP.rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
  }
  const seg = segs.kind === 'track' ? segIndex(now) : Math.floor(now / 120)
  gl.uniform2f(TRIP.u.uRes, W, H)
  gl.uniform1f(TRIP.u.uT, TRIP.t)
  gl.uniform1f(TRIP.u.uK, TRIP.k); gl.uniform1f(TRIP.u.uH, TRIP.h); gl.uniform1f(TRIP.u.uF, TRIP.f)
  gl.uniform1f(TRIP.u.uSeed, (hashNum(`${current?.id}|${seg}`) % 10007) / 10007)
  gl.uniform3f(TRIP.u.uShow, ...TRIP.rgb)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  TRIP.raf = requestAnimationFrame(tripFrame)
}
$('sv-trip-btn').addEventListener('click', () => { TRIP.on = !TRIP.on; store.write('trip', TRIP.on); if (TRIP.on) tripStart(); else { tripStop(); tripApplyMode() } })
document.addEventListener('visibilitychange', () => { if (!document.hidden && tripActive()) tripStart() })
reducedMotion.addEventListener?.('change', () => { if (SV.stage.hidden) return; tripStop(); tripStart() })

// ---------- Show the visuals on a TV ----------
// Cast and AirPlay buttons send the audio only; to put the stage view itself on
// the TV (picture and sound together) the device mirrors its screen.
function tvHelpFor() {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  const mac = /Macintosh/.test(ua) && !ios
  const android = /Android/.test(ua)
  const chrome = !!window.chrome && !ios
  if (ios) return { lead: 'Mirror your screen to the TV: the visuals and the music go together, in sync.', steps: [
    'Open Control Center (swipe down from the top-right corner) and tap Screen Mirroring (the two overlapping rectangles).',
    'Pick your TV (an LG with AirPlay shows up by name). Type the code the TV shows the first time.',
    'Come back here and turn your phone sideways: the stage view fills the TV.',
    'If you already sent the audio with Cast to device, that’s fine — mirroring takes over the sound too.',
  ] }
  if (mac) return { lead: 'Mirror this Mac to the TV: the visuals and the music go together.', steps: [
    'Click Control Center in the menu bar (the two switches icon) › Screen Mirroring, and pick your TV.',
    'In the same menu pick the mirror option (Mirror Built-in Display), not Use As Separate Display, so the TV shows this window.',
    'Press F or double-click the stage view to fill the screen.',
    chrome ? 'In Chrome you can also use ⋮ › Cast… › Cast tab, if your TV has Google Cast.' : 'For a Google Cast TV, open the site in Chrome and use ⋮ › Cast… › Cast tab.',
  ] }
  if (android) return { lead: 'Cast your screen to the TV: the visuals and the music go together.', steps: [
    'Swipe down twice from the top and tap Screen Cast / Smart View / Cast (the name depends on your phone).',
    'Pick your TV. LG TVs from 2024 (or updated to webOS 24) appear under Google Cast; older LGs use Screen Share (Miracast).',
    'Come back here and turn your phone sideways.',
  ] }
  return { lead: 'Put this window on the TV: the visuals and the music go together.', steps: [
    chrome ? 'In Chrome open ⋮ › Cast… › Sources › Cast tab, then pick your TV.' : 'Open the site in Chrome, then ⋮ › Cast… › Sources › Cast tab.',
    'On Windows you can also press Windows key + K to mirror to a Miracast TV such as an LG.',
    'Press F or double-click the stage view to fill the screen.',
  ] }
}
$('sv-tv').addEventListener('click', () => {
  const h = tvHelpFor()
  $('ch-title').textContent = 'Show the visuals on your TV'
  $('ch-lead').textContent = h.lead
  $('ch-steps').innerHTML = h.steps.map((t) => `<li>${esc(t)}</li>`).join('')
  const d = $('cast-help'); if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '')
})

// ---------- MilkDrop visuals (Butterchurn, open source, MIT) ----------
// Butterchurn is the WebGL port of Winamp's MilkDrop. The podcast audio comes
// from other sites, so the page can't analyse it live; instead each frame we
// rebuild a waveform from the episode's beat map (kick → bass, highs → treble)
// and hand it to Butterchurn, so the presets move with this exact track.
// Every track gets its own preset; a drop after a breakdown jumps to a new one.
const MILK_JS = 'https://cdn.jsdelivr.net/npm/butterchurn@2.6.7/lib/butterchurn.min.js'
const MILK_PRESETS_JS = 'https://cdn.jsdelivr.net/npm/butterchurn-presets@2.4.7/lib/butterchurnPresets.min.js'
const MILK_EXTRA_JS = ['https://cdn.jsdelivr.net/npm/butterchurn-presets@2.4.7/lib/butterchurnPresetsExtra.min.js', 'https://cdn.jsdelivr.net/npm/butterchurn-presets@2.4.7/lib/butterchurnPresetsExtra2.min.js', 'https://cdn.jsdelivr.net/npm/butterchurn-presets@2.4.7/lib/butterchurnPresetsMD1.min.js']
const MILK = { state: 'idle', viz: null, presets: null, names: [], canvas: $('sv-milk'), key: '', idx: 0, offset: 0,
  fast: 0, slow: 0, lastSwitch: 0, w: 0, h: 0, n: 1024, bytes: null, L: null, R: null, phase: 0 }
function milkReady() { return MILK.state === 'ready' }
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script')
    el.src = src; el.async = true; el.crossOrigin = 'anonymous'
    const timer = setTimeout(() => reject(new Error('timeout')), 15000)
    el.onload = () => { clearTimeout(timer); resolve() }
    el.onerror = () => { clearTimeout(timer); reject(new Error('failed')) }
    document.head.appendChild(el)
  })
}
async function milkLoad() {
  if (MILK.state !== 'idle') return
  if (typeof WebGL2RenderingContext === 'undefined') { MILK.state = 'failed'; return }
  MILK.state = 'loading'
  try {
    await loadScript(MILK_JS)
    await loadScript(MILK_PRESETS_JS)
    const bc = window.butterchurn && (window.butterchurn.default || window.butterchurn)
    const pack = (g) => { const x = window[g]; const o = x && (x.default || x); try { return o?.getPresets?.() || {} } catch { return {} } }
    MILK.presets = pack('butterchurnPresets')
    MILK.pack = pack
    MILK.names = Object.keys(MILK.presets).sort()
    if (!MILK.names.length) throw new Error('no presets')
    const AC = window.AudioContext || window.webkitAudioContext
    const ac = new AC()
    const w = MILK.canvas.clientWidth || innerWidth, h = MILK.canvas.clientHeight || innerHeight
    MILK.viz = bc.createVisualizer(ac, MILK.canvas, { width: w, height: h, pixelRatio: 1, textureRatio: 1 })
    MILK.bytes = new Uint8Array(MILK.n); MILK.L = new Uint8Array(MILK.n); MILK.R = new Uint8Array(MILK.n)
    MILK.state = 'ready'
    tripApplyMode()
    // then the bigger packs in the background: hundreds more presets
    Promise.all(MILK_EXTRA_JS.map((u) => loadScript(u).catch(() => null))).then(() => {
      Object.assign(MILK.presets, MILK.pack('butterchurnPresetsExtra'), MILK.pack('butterchurnPresetsExtra2'), MILK.pack('butterchurnPresetsMD1'))
      MILK.names = Object.keys(MILK.presets).sort()
    })
  } catch (error) {
    console.warn('MilkDrop visuals unavailable', error)
    MILK.state = 'failed'
    tripApplyMode()
    if (tripActive()) tripStart()
  }
}
function milkPick(blend) {
  const i = (MILK.idx + MILK.offset) % MILK.names.length
  try { MILK.viz.loadPreset(MILK.presets[MILK.names[i]], blend) } catch (error) { console.warn('Preset failed', error) }
  MILK.lastSwitch = performance.now()
}
// a waveform whose bass, mids and treble follow the beat map
function milkWave(kick, hi, playing) {
  const n = MILK.n, b = MILK.bytes, L = MILK.L, R = MILK.R
  const lvl = playing ? 1 : 0.15
  const bass = (0.15 + kick * 0.85) * 92 * lvl
  const mid = (0.1 + kick * 0.35 + hi * 0.45) * 34 * lvl
  const treb = (0.05 + hi * 0.95) * 30 * lvl
  MILK.phase += 0.37 + kick * 0.5
  for (let j = 0; j < n; j++) {
    const x = j / n
    const lo = Math.sin(2 * Math.PI * (3 * x) + MILK.phase) * bass
    const md = Math.sin(2 * Math.PI * (29 * x) + MILK.phase * 3.1) * mid
    const nz = (Math.random() * 2 - 1) * treb
    const nz2 = (Math.random() * 2 - 1) * treb
    b[j] = Math.max(0, Math.min(255, 128 + lo + md + nz))
    L[j] = Math.max(0, Math.min(255, 128 + lo + md * 0.9 + nz))
    R[j] = Math.max(0, Math.min(255, 128 + lo * 0.96 + md + nz2))
  }
}
function milkDraw(now, kick, hi, playing) {
  const c = MILK.canvas
  const w = c.clientWidth, h = c.clientHeight
  const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt((IS_TV ? 380000 : 650000) / Math.max(1, w * h)))
  const W = Math.max(2, Math.round(w * scale)), H = Math.max(2, Math.round(h * scale))
  if (W !== MILK.w || H !== MILK.h) { MILK.w = W; MILK.h = H; c.width = W; c.height = H; MILK.viz.setRendererSize(W, H) }
  // one preset per track (or per 10-minute section), always the same for that track
  const seg = segs.kind === 'track' ? segIndex(now) : Math.floor(now / 600)
  const key = `${current?.id}|${seg}`
  if (key !== MILK.key) {
    const first = !MILK.key
    MILK.key = key; MILK.idx = hashNum(key) % MILK.names.length; MILK.offset = 0
    milkPick(first ? 0 : 2.7)
  }
  // drop detection: a surge of kicks after a quieter stretch
  MILK.fast = MILK.fast * 0.9 + kick * 0.1
  MILK.slow = MILK.slow * 0.995 + kick * 0.005
  if (playing && MILK.fast > 0.55 && MILK.slow < 0.3 && performance.now() - MILK.lastSwitch > 20000) { MILK.offset++; milkPick(0.6) }
  milkWave(kick, hi, playing)
  try { MILK.viz.render({ audioLevels: { timeByteArray: MILK.bytes, timeByteArrayL: MILK.L, timeByteArrayR: MILK.R } }) }
  catch (error) { console.warn('MilkDrop render failed', error); MILK.state = 'failed'; tripApplyMode() }
}
$('sv-next-look').addEventListener('click', () => { if (VANTA.state === 'ready') { VANTA.offset++; vantaScene(true); return } if (!milkReady()) return; MILK.offset++; milkPick(1.2) })

// ---------- Mix Me Up: build a set from tracks across episodes ----------
// A mix track is a slice of an episode: a timed track, an estimated slot from a
// numbered tracklist (≈), or a 5-minute moment for shows with no tracklist.
const MIX = { tracks: store.read('mix', []), saved: store.read('mixes', []), pref: store.read('mix-pref', []),
  prompted: store.read('mix-prompted', false), manual: store.read('mix-manual', false), genres: store.read('mix-genres', []), feats: new Map(), pool: null, picks: new Set() }
const XF = 6 // crossfade seconds
function saveMix() { store.write('mix', MIX.tracks); store.write('mixes', MIX.saved); store.write('mix-pref', MIX.pref); store.write('mix-prompted', MIX.prompted); store.write('mix-genres', MIX.genres); store.write('mix-manual', MIX.manual) }
function splitArtists(str) {
  return String(str || '').split(/\s+(?:x|&|and|vs\.?|feat\.?|ft\.?|pres\.?|with)\s+|,\s*/i).map((a) => a.trim()).filter((a) => a.length > 1 && a.length < 40)
}
function describeTrack(title) {
  const label = (title.match(/\[([^\]]+)\]\s*$/) || [])[1] || ''
  const clean = title.replace(/\[[^\]]*\]\s*$/, '').trim()
  const dash = clean.split(/\s+[-–—]\s+/)
  const artists = dash.length > 1 ? splitArtists(dash[0]) : []
  const remix = (clean.match(/\(([^()]+?)\s+(?:Remix|Mix|Edit|Rework|Dub)\)/i) || [])[1]
  if (remix && !/^(?:extended|original|radio|intro|club|progressive|vocal|instrumental|dub|piano|acoustic|uplifting|tech|deep|main|festival|vip|short|long)(?:\s+(?:extended|edit|version|club))?$/i.test(remix.trim())) artists.push(...splitArtists(remix))
  return { artists: [...new Set(artists)], label }
}
function episodeTracks(ep) {
  const { timed, plain, source } = trackPlan(ep)
  const out = []
  if (timed.length) {
    timed.forEach((t, i) => out.push({ start: t.start, end: timed[i + 1]?.start || ep.duration || t.start + 300, title: t.title, approx: source === 'estimated' }))
  } else if (plain.length >= 3 && ep.duration) {
    const n = plain.length, slot = ep.duration / n
    plain.forEach((t, i) => out.push({ start: Math.round(i * slot), end: Math.round((i + 1) * slot), title: t, approx: true }))
  }
  return out.map((t) => ({ id: `${ep.id}@${Math.round(t.start)}`, ep: ep.id, show: ep.show, epTitle: ep.title, ...t, ...describeTrack(t.title) }))
}
function mixTrackNow() {
  if (!current) return null
  const now = position()
  const list = episodeTracks(current)
  const hit = list.filter((t) => t.start <= now + 1).pop()
  if (hit) return hit
  const s = showsById.get(current.show)
  const start = Math.max(0, Math.round(now - 20))
  return { id: `${current.id}@${start}`, ep: current.id, show: current.show, epTitle: current.title, start, end: start + 300,
    title: `${s?.name || 'Moment'} @ ${fmtTime(start)}`, approx: false, moment: true, artists: s?.host ? [s.host] : [], label: '' }
}
// Tempo and energy from the episode's beat map (20 frames a second: kick in the high nibble, highs in the low)
async function beatBytes(ep) {
  if (!ep?.beats) return null
  if (beatCache.has(ep.id)) return beatCache.get(ep.id)
  try { const r = await fetch(`data/${ep.beats}`); if (!r.ok) return null; const b = new Uint8Array(await r.arrayBuffer()); beatCache.set(ep.id, b); return b } catch { return null }
}
async function features(t) {
  if (MIX.feats.has(t.id)) return MIX.feats.get(t.id)
  const ep = episodes.find((e) => e.id === t.ep)
  const b = await beatBytes(ep)
  let f = null
  if (b) {
    const a = Math.floor(t.start * VIZ_FPS), z = Math.min(b.length, Math.floor(t.end * VIZ_FPS), a + 240 * VIZ_FPS)
    if (z - a > 200) {
      const k = []; let e = 0
      for (let i = a; i < z; i++) { const v = b[i]; k.push(v >> 4); e += (v >> 4) + (v & 15) * 0.6 }
      const at = (x) => { const i = Math.floor(x), fr = x - i; return (k[i] || 0) * (1 - fr) + (k[i + 1] || 0) * fr }
      let best = 0, bestL = 0
      for (let L = 8.0; L <= 10.5; L += 0.05) { let r = 0; for (let i = 0; i + L + 1 < k.length; i++) r += k[i] * at(i + L); if (r > best) { best = r; bestL = L } }
      f = { energy: e / (z - a) / 24, bpm: bestL ? Math.round(60 * VIZ_FPS / bestL) : null }
    }
  }
  MIX.feats.set(t.id, f)
  return f
}
// Warm-up → peak (about two thirds in) → cool-down, never the same artist twice in a row
async function autoOrder(force) {
  if (MIX.manual && !force) return
  const list = MIX.tracks
  const fs = await Promise.all(list.map(features))
  const scored = list.map((t, i) => ({ t, e: fs[i]?.energy ?? 0.45, bpm: fs[i]?.bpm || 0 }))
  scored.sort((x, y) => x.e - y.e || x.bpm - y.bpm)
  const rise = scored.filter((_, i) => i % 3 !== 2)
  const fall = scored.filter((_, i) => i % 3 === 2).reverse()
  const seq = rise.concat(fall).map((x) => x.t)
  for (let i = 1; i < seq.length; i++) {
    const clash = (a, b) => a && b && a.artists.some((x) => b.artists.includes(x))
    if (clash(seq[i - 1], seq[i])) { const j = seq.findIndex((c, n) => n > i && !clash(seq[i - 1], c)); if (j > 0) [seq[i], seq[j]] = [seq[j], seq[i]] }
  }
  MIX.tracks = seq
  saveMix()
}
const songKey = (t) => t.title.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
function mixAdd(t) {
  if (!t) { toast('Start an episode first, then add what’s playing.'); return }
  if (MIX.tracks.some((x) => x.id === t.id || (!t.moment && songKey(x) === songKey(t)))) { toast('That one’s already in your mix.'); return }
  { const r = isBlocked(t); if (r) { toast(`You said never: ${r.v}. Unblock it under Mix Me Up.`); return } }
  MIX.tracks.push(t)
  saveMix(); renderMix()
  toast(`Added to Mix Me Up: ${t.title}`)
  autoOrder().then(renderMix)
  if (MIX.tracks.length === 5 && !MIX.prompted) { MIX.prompted = true; saveMix(); setTimeout(openMixReady, 900) }
}
function bpmTag(f) { return f ? `${f.bpm ? `~${f.bpm} BPM · ` : ''}<span class="nrg" style="--e:${Math.min(1, 0.15 + f.energy * 3).toFixed(2)}" aria-label="energy ${Math.round(f.energy * 100)}%"></span>` : '' }
function renderMix() {
  const has = MIX.tracks.length > 0
  $('mix-section').hidden = !current && !has && !MIX.saved.length && !MP.playing
  $('mix-list').innerHTML = MIX.tracks.map((t, n) => {
    const s = showsById.get(t.show)
    const f = MIX.feats.get(t.id)
    return `<li class="mix-item${MP.playing && MP.list === MIX.tracks && MP.i === n ? ' on' : ''}">
      <span class="mi-n">${n + 1}</span>
      <span class="mi-main"><span class="ct">${t.approx ? '≈ ' : ''}${esc(t.title)}</span><span class="cm">${t.ext ? `Your track · ${esc(t.ext.genre || 'preview')} · beat ${esc(t.bed?.mode || 'subtle')}` : `${esc(s?.name || '')} · ${esc(fmtTime(t.start))}`}${t.ext ? ' · 0:30 preview' : `–${esc(fmtTime(t.end))}`} ${bpmTag(f)}</span>${tagChips(t)}</span>
      <button class="mi-more" type="button" data-trk="${n}" aria-haspopup="true" aria-label="Options for ${esc(t.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg></button>
    </li>`
  }).join('') || '<li class="mix-empty">Add tracks with the Mix me up button while you listen.</li>'
  const n = MIX.tracks.length
  const mins = Math.round(MIX.tracks.reduce((a, t) => a + Math.max(0, t.end - t.start - XF), 0) / 60)
  const top = mixTopTags(MIX.tracks)
  renderNever()
  $('mix-arc').textContent = n ? `${n} track${n === 1 ? '' : 's'} · about ${mins} min · ${MIX.manual ? 'your order' : 'warm-up → peak → cool-down'}${top.length ? ` · ${top.join(', ')}` : ''}` : ''
  for (const id of ['mix-play', 'mix-save', 'mix-share', 'mix-clear', 'mix-more', 'mix-create']) if ($(id)) $(id).disabled = !n
  if ($('dj-open')) $('dj-open').disabled = n < 2
  if ($('dj-dlg')?.open) renderDJ()
  $('mixes-wrap').hidden = !MIX.saved.length
  $('aha-btn').hidden = !MIX.saved.length
  renderFab()
  $('mixes').innerHTML = MIX.saved.map((m, i) => `<li class="crate-item mix-saved">
      <button class="go" type="button" data-mixload="${i}"><span class="ct">${esc(m.name)}</span><span class="cm">${m.tracks.length} tracks${m.genres?.length ? ` · ${esc(genreNames(m.genres).join(', '))}` : ''}${m.artists.length ? ` · ${esc(m.artists.slice(0, 4).join(', '))}` : ''}${m.shared ? ' · shared with you' : ''}</span></button>
      <button class="del" type="button" data-mixshare="${i}">Share</button>
      <button class="del" type="button" data-mixrm="${i}" aria-label="Delete ${esc(m.name)}">Delete</button>
    </li>`).join('')
}
$('mix-add').addEventListener('click', () => mixAdd(mixTrackNow()))
$('sv-mix').addEventListener('click', () => mixAdd(mixTrackNow()))
$('mix-list').addEventListener('click', (e) => {
  const d = e.target.closest('[data-mixdel]'); if (!d) return
  MIX.tracks.splice(Number(d.dataset.mixdel), 1); saveMix(); renderMix()
})
$('mix-clear').addEventListener('click', () => { if (MP.playing && MP.list === MIX.tracks) mixStop(); MIX.tracks = []; MIX.prompted = false; MIX.manual = false; saveMix(); renderMix() })
$('mixes').addEventListener('click', (e) => {
  const l = e.target.closest('[data-mixload]'), sh = e.target.closest('[data-mixshare]'), rm = e.target.closest('[data-mixrm]')
  if (l) { const m = MIX.saved[Number(l.dataset.mixload)]; MIX.tracks = m.tracks.slice(); MIX.pref = m.artists.slice(); MIX.manual = true; saveMix(); renderMix(); mixPlay(0); openMixWindow(m) }
  if (sh) { const m = MIX.saved[Number(sh.dataset.mixshare)]; shareMix(m.name, m.artists, m.tracks) }
  if (rm) { MIX.saved.splice(Number(rm.dataset.mixrm), 1); saveMix(); renderMix() }
})

// ---------- The mix player: two decks, crossfading between slices ----------
const EQ = { ac: null, low: null, mid: null, high: null, on: false, routed: new Map(), hosts: new Map(), g: store.read('eq', { b: 0, m: 0, t: 0 }), warned: new Set() }
const MP = { decks: [new Audio(), new Audio()], d: 0, i: 0, list: [], playing: false, paused: false, fading: false, canFade: false }
{ const probe = new Audio(); probe.volume = 0.5; MP.canFade = Math.abs(probe.volume - 0.5) < 0.01 } // iPhone keeps volume at 1
MP.base = [1, 1]
const MX = { master: store.read('mx-master', 1), player: store.read('mx-player', 1), a: 1, b: 1, open: false, manual: false }
function deckGain(d) { return (d === 0 ? MX.a : MX.b) * MX.master }
function setBase(el, v) { const d = MP.decks.indexOf(el); if (d < 0) return; MP.base[d] = v; deckOut(d) }
function deckOut(d) {
  const el = MP.decks[d], g = Math.max(0, Math.min(1, MP.base[d] * deckGain(d))), r = EQ.routed.get(el)
  if (r) { try { el.volume = 1 } catch { /* fixed */ } r.gain.gain.value = g } else { try { el.volume = g } catch { /* fixed volume */ } }
}
MP.decks.forEach((a) => { a.preload = 'auto'; a.setAttribute('x-webkit-airplay', 'allow'); a.addEventListener('timeupdate', mixTick) })
function epOf(t) { return t.ext ? { id: t.id, audio: t.ext.src, title: t.epTitle } : episodes.find((e) => e.id === t.ep) }
function loadDeck(a, t) {
  const ep = epOf(t); if (!ep) return false
  if (!eqAllows(a, ep.audio)) return false
  a.dataset.track = t.id
  if (a.dataset.src !== ep.audio) { a.src = ep.audio; a.dataset.src = ep.audio }
  const seek = () => { try { a.currentTime = t.start } catch { /* not seekable yet */ } }
  if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true })
  return true
}
const xfOf = (t) => (t && typeof t.xf === 'number' ? t.xf : XF)
function mixPlay(i, list = MIX.tracks, fadeSecs = 3) {
  if (!list.length) return
  const app = podigeeApp(); if (app && !app.player.media.paused) app.player.pause()
  if (cast.active) toast('The mix plays on this device. Stop casting to hear it here, or mirror your screen.')
  MP.list = list; MP.playing = true; MP.paused = false
  const prev = MP.decks[MP.d]
  MP.d = 1 - MP.d
  const a = MP.decks[MP.d]
  MP.i = Math.max(0, Math.min(i, list.length - 1))
  if (!loadDeck(a, list[MP.i])) { mixNext(); return }
  MP.curId = list[MP.i].id
  clearInterval(PRO.sync); clearInterval(PRO.glide); PRO.planFor = ''; PRO.plan = null; setStretch(a, 1); a.muted = false
  const blend = MP.canFade && !prev.paused && fadeSecs > 0
  MP.lastFade = blend ? fadeSecs : (prev.paused ? 0 : 1.6)
  setBase(a, blend ? 0 : 1)
  MX.manual = false
  a.play().catch(() => toast('Tap Play the mix again to start.'))
  if (!prev.paused) {
    if (blend) fade(prev, a, fadeSecs); else prev.pause()
  }
  // unlock the other deck inside this tap, so later transitions may start it (iPhone)
  const other = MP.decks[1 - MP.d]
  if (!other.dataset.unlocked && list[MP.i + 1]) { loadDeck(other, list[MP.i + 1]); other.muted = true; other.play().then(() => { other.pause(); other.muted = false; other.dataset.unlocked = '1' }).catch(() => { other.muted = false }) }
  mediaSessionFor(list[MP.i])
  renderMixBar(); renderMix()
}
function fade(out, inn, secs = XF) {
  MP.fading = true
  const t0 = performance.now()
  // a timer, not animation frames, so blends still finish with the screen locked
  const iv = setInterval(() => {
    const x = Math.min(1, (performance.now() - t0) / (secs * 1000))
    // equal-power curve so the blend doesn't dip
    setBase(inn, Math.sin(x * Math.PI / 2)); setBase(out, Math.cos(x * Math.PI / 2))
    if (x >= 1) { clearInterval(iv); out.pause(); setBase(out, 1); MP.fading = false }
  }, 40)
}
function mixTick(e) {
  const a = MP.decks[MP.d]
  if (e.target !== a || !MP.playing) return
  const t = MP.list[MP.i]; if (!t) return
  if (MX.manual) { if (a.currentTime >= t.end - 0.3) mxCommit(); mixProgress(a.currentTime - t.start); return }
  const lead = MP.canFade && xfOf(t) > 0 ? xfOf(t) : 0.3
  const nx = MP.list[MP.i + 1]
  if (nx && !MP.fading) {
    proPrepare(t, nx)
    const pl = PRO.plan
    if (pl && !pl.failed && pl.key === `${t.id}>${MP.list[MP.i + 1]?.id}` && a.currentTime >= pl.outStart - PREROLL && a.currentTime < pl.outStart + 1) { proTransition(pl); mixProgress(a.currentTime - t.start); return }
  }
  // no clean blend for this pair: don't mix — let this one fade out alone, then start the next
  const strict = nx && !t.ext && !nx.ext && PRO.plan?.failed && PRO.plan.key === `${t.id}>${nx.id}`
  if (strict && !MP.fading && a.currentTime >= t.end - 2.5) { endThenNext(a, MP.i, MP.list); mixProgress(a.currentTime - t.start); return }
  if (a.currentTime >= t.end - lead && !MP.fading) { if (MP.i + 1 < MP.list.length) mixPlay(MP.i + 1, MP.list, xfOf(t)); else mixStop() }
  mixProgress(a.currentTime - t.start)
}
function mixNext() { if (MP.i + 1 < MP.list.length) mixPlay(MP.i + 1, MP.list); else mixStop() }
function mixStop() { MP.decks.forEach((a) => { a.pause(); setBase(a, 1) }); MX.manual = false; MP.playing = false; MP.paused = false; MP.fading = false; renderMixBar(); renderMix() }
function renderMixBar() {
  renderFab()
  if (MW.open) renderMW()
  mxRender()
  $('mix-bar').hidden = !MP.playing
  if (!MP.playing) return
  buildMixSegments()
  const t = MP.list[MP.i]
  $('mb-label').textContent = `Now mixing · ${MP.i + 1} of ${MP.list.length}`
  $('mb-title').textContent = `${t.approx ? '≈ ' : ''}${t.title}`
  $('mix-bar').classList.toggle('is-paused', MP.paused)
  $('mb-toggle').setAttribute('aria-label', MP.paused ? 'Play the mix' : 'Pause the mix')
}
function mediaSessionFor(t) {
  if (!('mediaSession' in navigator)) return
  const s = showsById.get(t.show)
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artists.join(', ') || s?.host || '', album: 'Mix Me Up · Afterglowing', artwork: s?.image ? [{ src: s.image }] : [] })
    navigator.mediaSession.setActionHandler('nexttrack', () => mixNext())
    navigator.mediaSession.setActionHandler('previoustrack', () => mixPlay(MP.i - 1, MP.list))
    navigator.mediaSession.setActionHandler('seekto', (d) => seekInTrack(d.seekTime))
    navigator.mediaSession.setActionHandler('seekforward', (d) => seekBy(d.seekOffset || 15))
    navigator.mediaSession.setActionHandler('seekbackward', (d) => seekBy(-(d.seekOffset || 15)))
    LOCK.at = -99
  } catch { /* not supported */ }
}
$('mix-play').addEventListener('click', async () => { await autoOrder(); renderMix(); mixPlay(0); openMixWindow() })
$('mb-next').addEventListener('click', () => mixNext())
$('mb-prev').addEventListener('click', () => mixPlay(MP.i - 1, MP.list))
$('mb-stop').addEventListener('click', () => mixStop())
$('mb-toggle').addEventListener('click', () => {
  const a = MP.decks[MP.d]
  if (MP.paused) { a.play(); MP.paused = false } else { MP.decks.forEach((d) => d.pause()); MP.paused = true }
  renderMixBar()
})

// ---------- More like these ----------
function allTracks() { if (!MIX.pool) MIX.pool = episodes.flatMap(episodeTracks); return MIX.pool }
async function suggestions(limit = 8, perEp = 2) {
  const inMix = new Set(MIX.tracks.map((t) => t.id))
  const seen = new Set(MIX.tracks.map(songKey))
  const counts = new Map(); const labels = new Set(); const shows = new Set()
  for (const t of MIX.tracks) { t.artists.forEach((a) => counts.set(a.toLowerCase(), (counts.get(a.toLowerCase()) || 0) + 1)); if (t.label) labels.add(t.label.toLowerCase()); shows.add(t.show) }
  const pref = new Set(MIX.pref.map((a) => a.toLowerCase()))
  const fs = (await Promise.all(MIX.tracks.map(features))).filter(Boolean)
  const avgE = fs.length ? fs.reduce((a, f) => a + f.energy, 0) / fs.length : null
  const bpms = fs.map((f) => f.bpm).filter(Boolean); const avgB = bpms.length ? bpms.reduce((a, b) => a + b, 0) / bpms.length : null
  const pool = allTracks().filter((t) => !inMix.has(t.id) && !isBlocked(t))
  // energy only for tracks of episodes with beat maps (loads a few small files)
  await Promise.all(pool.filter((t) => epOf(t)?.beats).slice(0, 400).map(features))
  const score = (t) => {
    let s = 0
    for (const a of t.artists) { const k = a.toLowerCase(); if (pref.has(k)) s += 4; s += 2 * Math.min(2, counts.get(k) || 0) }
    if (t.label && labels.has(t.label.toLowerCase())) s += 1.2
    if (shows.has(t.show)) s += 0.4
    const f = MIX.feats.get(t.id)
    if (f && avgE != null) s += 1.5 * Math.max(0, 1 - Math.abs(f.energy - avgE) * 3)
    if (f?.bpm && avgB) s += Math.max(0, 1 - Math.abs(f.bpm - avgB) / 6)
    s += genreScore(t)
    if (t.approx) s -= 0.3
    return s + (hashNum(t.id) % 100) / 1000
  }
  const ranked = pool.map((t) => [score(t), t]).sort((a, b) => b[0] - a[0])
  const per = new Map(); const out = []
  for (const [, t] of ranked) { const c = per.get(t.ep) || 0; const k = songKey(t); if (c >= perEp || seen.has(k)) continue; seen.add(k); per.set(t.ep, c + 1); out.push(t); if (out.length >= limit) break }
  return out
}
function artistChips(el, selected, extra = []) {
  const counts = new Map()
  for (const t of MIX.tracks) for (const a of t.artists) counts.set(a, (counts.get(a) || 0) + 1)
  const names = [...new Set([...selected, ...extra, ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a)])].slice(0, 14)
  el.innerHTML = names.map((a) => `<button type="button" class="achip" aria-pressed="${selected.includes(a)}" data-artist="${esc(a)}">${esc(a)}</button>`).join('') || '<span class="cm">Artists appear here once your tracks list them.</span>'
}
async function openMixMore() {
  const dlg = $('mix-more-dlg')
  artistChips($('mm-artists'), MIX.pref)
  $('mm-list').innerHTML = '<li class="cm">Finding tracks that match your mix’s energy and tempo…</li>'
  if (!dlg.open) dlg.showModal()
  MIX.picks = new Set()
  const list = await suggestions()
  MIX.suggested = list
  $('mm-list').innerHTML = list.map((t, n) => `<li><label class="mm-row"><input type="checkbox" data-pick="${n}" checked><span><span class="ct">${t.approx ? '≈ ' : ''}${esc(t.title)}</span><span class="cm">${esc(showsById.get(t.show)?.name || '')} · ${esc(t.epTitle)} ${bpmTag(MIX.feats.get(t.id))}</span></span></label></li>`).join('') || '<li class="cm">No close matches yet — add a couple more tracks first.</li>'
  list.forEach((_, n) => MIX.picks.add(n))
}
$('mix-more').addEventListener('click', openMixMore)
$('mm-artists').addEventListener('click', (e) => {
  const b = e.target.closest('[data-artist]'); if (!b) return
  const a = b.dataset.artist; const on = b.getAttribute('aria-pressed') !== 'true'
  b.setAttribute('aria-pressed', String(on))
  MIX.pref = on ? [...new Set([...MIX.pref, a])] : MIX.pref.filter((x) => x !== a)
  saveMix(); openMixMore()
})
$('mm-list').addEventListener('change', (e) => { const c = e.target.closest('[data-pick]'); if (!c) return; const n = Number(c.dataset.pick); if (c.checked) MIX.picks.add(n); else MIX.picks.delete(n) })
$('mm-add').addEventListener('click', async () => {
  const add = [...MIX.picks].map((n) => MIX.suggested[n]).filter(Boolean)
  MIX.tracks.push(...add.filter((t) => !MIX.tracks.some((x) => x.id === t.id || songKey(x) === songKey(t))))
  $('mix-more-dlg').close(); saveMix(); await autoOrder(); renderMix()
  toast(`Added ${add.length} track${add.length === 1 ? '' : 's'} — re-ordered for a smooth build`)
})
$('mm-close').addEventListener('click', () => $('mix-more-dlg').close())
$('mm-save').addEventListener('click', () => { $('mix-more-dlg').close(); openMixSave() })

// ---------- Save with a name and preferred artists ----------
function openMixSave() {
  const d = new Date()
  $('ms-name').value = `Afterglow mix · ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
  $('ms-more').value = ''
  artistChips($('ms-artists'), MIX.pref)
  $('mix-save-dlg').showModal(); $('ms-name').select()
}
$('mix-save').addEventListener('click', openMixSave)
$('ms-artists').addEventListener('click', (e) => { const b = e.target.closest('[data-artist]'); if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')) })
$('mix-save-dlg').addEventListener('close', () => {
  if ($('mix-save-dlg').returnValue !== 'save') return
  const name = $('ms-name').value.trim() || 'My mix'
  const artists = [...$('ms-artists').querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.artist)
    .concat(splitArtists($('ms-more').value))
  MIX.pref = [...new Set(artists)]
  MIX.saved.unshift({ id: Date.now(), name, artists: MIX.pref, tracks: MIX.tracks.slice() })
  saveMix(); renderMix()
  toast(`Saved “${name}” — find it under Your mixes`, () => shareMix(name, MIX.pref, MIX.tracks))
})

// ---------- Share: the whole mix travels in the link ----------
function b64u(str) { return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
function unb64u(str) { return decodeURIComponent(escape(atob(str.replace(/-/g, '+').replace(/_/g, '/')))) }
function mixUrl(name, artists, tracks, genres = []) {
  const data = { n: name, a: artists.slice(0, 10), g: genres.slice(0, 5), t: tracks.slice(0, 40).map((t) => (t.ext ? [`@${t.ext.tid}`, 0, Math.round(t.end), t.title.slice(0, 90), 0, t.bed?.mode || 'subtle', t.bed?.bpm || 0] : [hashNum(t.ep).toString(36), Math.round(t.start), Math.round(t.end), t.title.slice(0, 90), t.approx ? 1 : 0])) }
  return `${location.origin}${location.pathname}?mix=${b64u(JSON.stringify(data))}`
}
async function shareMix(name, artists, tracks) {
  if (!tracks.length) return
  const url = mixUrl(name || 'My mix', artists || [], tracks)
  const text = `${name} — ${tracks.length} tracks mixed on Afterglowing${artists?.length ? `, with ${artists.slice(0, 3).join(', ')}` : ''}`
  if (navigator.share) { try { await navigator.share({ title: name, text, url }); return } catch (e) { if (e?.name === 'AbortError') return } }
  try { await navigator.clipboard.writeText(url); toast('Mix link copied — paste it anywhere to share') }
  catch { prompt('Copy this link to share your mix:', url) }
}
$('mix-share').addEventListener('click', () => shareMix(MIX.saved[0] && MIX.saved[0].tracks.length === MIX.tracks.length ? MIX.saved[0].name : 'My Afterglowing mix', MIX.pref, MIX.tracks))
async function openSharedMix() {
  const q = new URLSearchParams(location.search).get('mix')
  if (!q || !episodes.length) return
  try {
    const d = JSON.parse(unb64u(q))
    const byHash = new Map(episodes.map((e) => [hashNum(e.id).toString(36), e]))
    const extIds = (d.t || []).filter((x) => String(x[0]).startsWith('@')).map((x) => String(x[0]).slice(1))
    const found = extIds.length ? await itunes('lookup', { id: extIds.join(',') }).catch(() => []) : []
    const byTid = new Map(found.map((r) => [String(r.trackId), r]))
    const tracks = (d.t || []).map(([h, start, end, title, approx, bedMode, bedBpm]) => {
      if (String(h).startsWith('@')) { const r = byTid.get(String(h).slice(1)); if (!r) return null; const t = extTrack(r); t.bed = { mode: bedMode || 'subtle', bpm: bedBpm || 0 }; return t }
      const ep = byHash.get(h); if (!ep) return null
      return { id: `${ep.id}@${start}`, ep: ep.id, show: ep.show, epTitle: ep.title, start, end, title: String(title || ''), approx: !!approx, ...describeTrack(String(title || '')) }
    }).filter(Boolean)
    history.replaceState(null, '', location.pathname + location.hash)
    if (!tracks.length) { toast('That mix uses episodes that have left the feed.'); return }
    const name = String(d.n || 'Shared mix').slice(0, 60)
    if (!MIX.saved.some((m) => m.name === name && m.tracks.length === tracks.length)) MIX.saved.unshift({ id: Date.now(), name, artists: (d.a || []).map(String), genres: (d.g || []).map(String), tracks, shared: true })
    saveMix(); renderMix()
    $('mix-section').scrollIntoView({ behavior: 'smooth', block: 'start' })
    toast(`“${name}” was shared with you — tap it to play`)
  } catch { toast('That mix link looks broken.') }
}

// ---------- TV mode: the LG (webOS) browser plays music and visuals itself ----------
if (IS_TV) {
  document.documentElement.classList.add('tv')
  TRIP.on = true
  // Cast, Bluetooth and the mirroring guide only make sense on a phone or computer
  for (const el of document.querySelectorAll('.cast-btn, .bt-btn, #sv-tv')) el.hidden = true
  // LG Magic Remote keys (webOS key codes), wherever focus is
  document.addEventListener('keydown', (e) => {
    const k = e.keyCode
    const stageOpen = !SV.stage.hidden
    if (k === 461) { // Back
      if (stageOpen) { e.preventDefault(); closeStage() }
      return
    }
    if (k === 415) { e.preventDefault(); if (!isPlaying()) togglePlay() } // Play
    else if (k === 19) { e.preventDefault(); if (isPlaying()) togglePlay() } // Pause
    else if (k === 413) { e.preventDefault(); if (isPlaying()) togglePlay(); if (stageOpen) closeStage() } // Stop
    else if (k === 417) { e.preventDefault(); if (segs.kind === 'track') D.next.click(); else seek(position() + 30) } // Fast-forward: next track
    else if (k === 412) { e.preventDefault(); if (segs.kind === 'track') D.prev.click(); else seek(position() - 15) } // Rewind: previous track
  })
}

// ---------- Segmented mix progress: one segment per track ----------
const segLen = (t) => Math.max(1, t.end - t.start - (MP.canFade ? xfOf(t) : 0))
function buildMixSegments() {
  const total = MP.list.reduce((a, t) => a + segLen(t), 0)
  $('mb-progress').innerHTML = MP.list.map((t, n) => `<span class="mbs${n < MP.i ? ' done' : n === MP.i ? ' now' : ''}" style="flex-grow:${segLen(t).toFixed(1)}"><i></i></span>`).join('')
  $('mb-total').textContent = fmtTime(total)
  mixProgress(0)
}
function mixProgress(inTrack) {
  lockScreenPos(inTrack)
  if (MW.open) mwProgress(inTrack)
  const t = MP.list[MP.i]; if (!t) return
  const cur = $('mb-progress').children[MP.i]
  if (cur) cur.firstElementChild.style.width = `${Math.max(0, Math.min(100, (inTrack / segLen(t)) * 100))}%`
  const before = MP.list.slice(0, MP.i).reduce((a, x) => a + segLen(x), 0)
  $('mb-el').textContent = fmtTime(before + Math.max(0, Math.min(segLen(t), inTrack)))
}

// ---------- At five tracks: mix now, or go for more ----------
// EDM genres to steer the mix: words and labels that point to each, and a tempo range
const GENRES = [
  { id: 'progressive', name: 'Progressive House', bpm: [120, 128], kw: /progressive|anjunadeep|armada captivating|bedrock|sudbeat|colorize|enhanced progressive|outertone/i },
  { id: 'trance', name: 'Trance', bpm: [130, 140], kw: /trance|armada|black hole|fsoe|future sound of egypt|vandit|statement|in trance we trust|coldharbour|flashover|blackhole/i },
  { id: 'uplifting', name: 'Uplifting Trance', bpm: [136, 140], kw: /uplifting|statement!?|vii|subculture|amsterdam trance|fsoe uv|outburst|euphoric/i },
  { id: 'melodic-techno', name: 'Melodic Techno', bpm: [120, 128], kw: /melodic|afterlife|innervisions|anjunadeep|siamese|crosstown|massano|anyma|argy|tale of us|colyn/i },
  { id: 'techno', name: 'Techno', bpm: [128, 140], kw: /techno|drumcode|rabbit hole|terminal m|filth on acid|kne'deep|hypnotic|warehouse/i },
  { id: 'deep-house', name: 'Deep House', bpm: [118, 124], kw: /deep|lane 8|this never happened|anjunadeep|dub mix|organic/i },
  { id: 'tech-house', name: 'Tech House', bpm: [124, 128], kw: /tech house|toolroom|hot creations|catch & release|solid grooves/i },
  { id: 'psytrance', name: 'Psytrance', bpm: [138, 148], kw: /psy|psytrance|iboga|tip records|nano records|goa/i },
  { id: 'breaks', name: 'Breaks', bpm: [126, 136], kw: /breaks|breakbeat|nu skool|bass/i },
  { id: 'chill', name: 'Chill / Ambient', bpm: [90, 118], kw: /chill|ambient|downtempo|balearic|intro edit|piano/i },
]
const genreScore = (t) => {
  if (!MIX.genres?.length) return 0
  const text = `${t.title} ${t.label} ${t.epTitle || ''}`
  const f = MIX.feats.get(t.id)
  let s = 0
  for (const id of MIX.genres) {
    const g = GENRES.find((x) => x.id === id); if (!g) continue
    if (g.kw.test(text)) s += 2.5
    if (f?.bpm && f.bpm >= g.bpm[0] && f.bpm <= g.bpm[1]) s += 0.6
  }
  return s
}
function renderGenreChips() {
  $('mr-genres').innerHTML = GENRES.map((g) => `<button type="button" class="achip" aria-pressed="${MIX.genres.includes(g.id)}" data-genre="${g.id}">${esc(g.name)}</button>`).join('')
}
$('mr-genres').addEventListener('click', (e) => {
  const b = e.target.closest('[data-genre]'); if (!b) return
  const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on))
  MIX.genres = on ? [...new Set([...MIX.genres, b.dataset.genre])] : MIX.genres.filter((x) => x !== b.dataset.genre)
  saveMix()
})
const genreNames = (ids) => (ids || []).map((id) => GENRES.find((g) => g.id === id)?.name).filter(Boolean)
const MR = { by: 'time' }
function openMixReady() {
  MR.name = ''
  $('mr-title').textContent = 'Name your new mix'
  $('mr-lead').textContent = `${MIX.tracks.length} tracks in — give your set a name.`
  $('mr-name').value = defaultMixName()
  renderGenreChips()
  $('mr-name-step').hidden = false; $('mr-first').hidden = true; $('mr-more').hidden = true
  $('mix-ready-dlg').showModal()
  $('mr-name').select()
}
$('mr-name-step').addEventListener('submit', (e) => {
  e.preventDefault()
  MR.name = $('mr-name').value.trim() || defaultMixName()
  $('mr-title').textContent = `“${MR.name}” — mix it now?`
  const gn = genreNames(MIX.genres)
  $('mr-lead').textContent = `${gn.length ? `Vibe: ${gn.join(', ')}. ` : ''}We’ll order the tracks into a smooth set and blend each one into the next — or keep building with more ${gn.length ? 'tracks in that vibe' : 'tracks like yours'}.`
  $('mr-name-step').hidden = true; $('mr-first').hidden = false
  $('mr-mix-now').focus()
})
function setMrBy(by) {
  MR.by = by
  $('mix-ready-dlg').querySelectorAll('[data-by]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.by === by)))
  const r = $('mr-range')
  if (by === 'time') { r.min = 30; r.max = 180; r.step = 5; r.value = 60; $('mr-range-label').textContent = 'Length of the mix' }
  else { r.min = Math.max(6, MIX.tracks.length + 1); r.max = 30; r.step = 1; r.value = Math.max(Number(r.min), 10); $('mr-range-label').textContent = 'Number of tracks' }
  mrOut()
}
function mrOut() { const v = Number($('mr-range').value); $('mr-out').textContent = MR.by === 'time' ? `${v} min` : `${v} tracks` }
$('mr-go-more').addEventListener('click', () => {
  $('mr-first').hidden = true; $('mr-more').hidden = false
  $('mr-title').textContent = `Grow “${MR.name}”`
  artistChips($('mr-artists'), MIX.pref); setMrBy(MR.by)
})
$('mix-ready-dlg').querySelector('.seg-toggle').addEventListener('click', (e) => { const b = e.target.closest('[data-by]'); if (b) setMrBy(b.dataset.by) })
$('mr-range').addEventListener('input', mrOut)
$('mr-artists').addEventListener('click', (e) => {
  const b = e.target.closest('[data-artist]'); if (!b) return
  const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on))
  MIX.pref = on ? [...new Set([...MIX.pref, b.dataset.artist])] : MIX.pref.filter((x) => x !== b.dataset.artist); saveMix()
})
$('mr-close').addEventListener('click', () => $('mix-ready-dlg').close())
$('mr-mix-now').addEventListener('click', () => { $('mix-ready-dlg').close(); createMix(null, MR.name) })
$('mr-build').addEventListener('click', () => {
  const target = Number($('mr-range').value)
  $('mix-ready-dlg').close()
  createMix({ by: MR.by, target }, MR.name)
})
$('mix-more').insertAdjacentHTML('beforebegin', '<button class="setting" id="mix-create" type="button">Create the mix</button>')
$('mix-create').addEventListener('click', () => (MIX.tracks.length >= 5 ? openMixReady() : createMix()))

// ---------- Creating the mix, with a progress bar that follows the real work ----------
function mkSet(pct, step) {
  pct = Math.max(0, Math.min(100, pct))
  $('mk-fill').style.width = `${pct}%`; $('mk-pct').textContent = `${Math.round(pct)}%`
  $('mk-progress').setAttribute('aria-valuenow', String(Math.round(pct)))
  if (step) {
    let past = true
    for (const li of $('mk-steps').children) {
      if (li.dataset.step === step) { li.className = 'now'; past = false } else li.className = past ? 'done' : ''
    }
  }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
let mkCurrent = null
async function createMix(grow, chosenName) {
  const dlg = $('mix-make-dlg')
  $('mk-done').hidden = true; $('mk-steps').hidden = false; $('mk-progress').hidden = false
  $('mk-title').textContent = grow ? 'Building your mix…' : 'Mixing your set…'
  mkSet(0, 'tempo')
  if (!dlg.open) dlg.showModal()
  // grow the mix to the chosen length or track count with tracks like yours
  if (grow) {
    const minutes = () => MIX.tracks.reduce((a, t) => a + Math.max(0, t.end - t.start - XF), 0) / 60
    const enough = () => (grow.by === 'time' ? minutes() >= grow.target : MIX.tracks.length >= grow.target)
    let tries = 0
    while (!enough() && tries < 4) {
      const more = await suggestions(40, 2 + tries)
      for (const t of more) { if (enough()) break; if (!MIX.tracks.some((x) => x.id === t.id || songKey(x) === songKey(t))) MIX.tracks.push(t) }
      tries++
      mkSet(4 + tries * 2)
    }
    saveMix(); renderMix()
  }
  const list = MIX.tracks
  for (let i = 0; i < list.length; i++) { await features(list[i]); mkSet(10 + (i + 1) / list.length * 40, i < list.length / 2 ? 'tempo' : 'energy') }
  mkSet(55, 'energy'); await pause(350)
  mkSet(62, 'order'); await autoOrder(); renderMix(); await pause(450)
  mkSet(78, 'fades'); await pause(450)
  mkSet(86, 'cover')
  const name = chosenName || (MIX.saved[0] && MIX.saved[0].fromCreate && MIX.saved[0].tracks.length === MIX.tracks.length ? MIX.saved[0].name : '') || defaultMixName()
  mkCurrent = { id: Date.now(), name, artists: MIX.pref.slice(), genres: MIX.genres.slice(), tracks: MIX.tracks.slice(), fromCreate: true }
  MIX.saved.unshift(mkCurrent); saveMix(); renderMix()
  await drawCover()
  mkSet(100); for (const li of $('mk-steps').children) li.className = 'done'
  await pause(350)
  $('mk-title').textContent = 'Your mix is ready'
  $('aha-btn').classList.add('fresh'); setTimeout(() => $('aha-btn').classList.remove('fresh'), 6000)
  $('mk-steps').hidden = true; $('mk-progress').hidden = true; $('mk-done').hidden = false
  $('mk-name').value = mkCurrent.name
  mkMeta(); mkLinks()
}
function defaultMixName() { return `Afterglow mix · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` }
function mkMeta() {
  const mins = Math.round(mkCurrent.tracks.reduce((a, t) => a + Math.max(0, t.end - t.start - XF), 0) / 60)
  const bpms = mkCurrent.tracks.map((t) => MIX.feats.get(t.id)?.bpm).filter(Boolean)
  $('mk-meta').textContent = `${mkCurrent.tracks.length} tracks · ${mins} min${bpms.length ? ` · ${Math.min(...bpms) === Math.max(...bpms) ? `~${bpms[0]}` : `${Math.min(...bpms)}–${Math.max(...bpms)}`} BPM` : ''} · saved under Your mixes`
}

// Cover art for sharing: 1080×1350, the Afterglowing look
let coverBlob = null
async function drawCover() {
  const W = 1080, H = 1350
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  try { await Promise.all([document.fonts.load('600 80px Unbounded'), document.fonts.load('400 30px Sora'), document.fonts.load('600 30px Sora')]) } catch { /* system fonts */ }
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#59626a'); bg.addColorStop(0.45, '#2e3439'); bg.addColorStop(1, '#16191c')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  // the light bars, in the colours of the shows in this mix
  const cols = [...new Set(mkCurrent.tracks.map((t) => showsById.get(t.show)?.color).filter(Boolean))]
  while (cols.length < 4) cols.push(['#22b3b5', '#f7b733', '#b9a6f2', '#f05a28'][cols.length])
  cols.slice(0, 5).forEach((col, i, arr) => {
    const x = 520 + i * 104, h = 420 + ((hashNum(mkCurrent.name + i) % 5) * 70)
    const lg = g.createLinearGradient(0, 0, 0, h); lg.addColorStop(0, col); lg.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalAlpha = 0.85; g.fillStyle = lg; g.fillRect(x, 0, 84, h); g.globalAlpha = 1
  })
  const glow = g.createRadialGradient(W / 2, H * 0.95, 10, W / 2, H * 0.95, 700); glow.addColorStop(0, 'rgba(247,183,51,.35)'); glow.addColorStop(1, 'rgba(247,183,51,0)')
  g.fillStyle = glow; g.fillRect(0, 0, W, H)
  g.fillStyle = '#f7b733'; g.font = '600 26px Sora, sans-serif'; g.fillText('AFTERGLOWING · MIX ME UP', 80, 120)
  const gn = genreNames(mkCurrent.genres); if (gn.length) { g.fillStyle = '#f7f3ea'; g.font = '600 24px Sora, sans-serif'; g.fillText(gn.slice(0, 3).join('  ·  ').toUpperCase(), 80, 162) }
  // title, wrapped
  g.fillStyle = '#f7f3ea'; g.font = '600 82px Unbounded, sans-serif'
  const words = mkCurrent.name.split(/\s+/); const lines = []; let line = ''
  for (const w of words) { const test = line ? `${line} ${w}` : w; if (g.measureText(test).width > 900 && line) { lines.push(line); line = w } else line = test }
  if (line) lines.push(line)
  let y = 560 - (lines.length - 1) * 48
  for (const l of lines.slice(0, 3)) { g.fillText(l, 80, y); y += 96 }
  g.fillStyle = '#d9d4ca'; g.font = '400 30px Sora, sans-serif'
  const mins = Math.round(mkCurrent.tracks.reduce((a, t) => a + Math.max(0, t.end - t.start - XF), 0) / 60)
  g.fillText(`${mkCurrent.tracks.length} tracks · ${mins} min${mkCurrent.artists.length ? ` · ${mkCurrent.artists.slice(0, 2).join(', ')}` : ''}`, 80, y + 6)
  // tracklist
  y += 80
  g.font = '600 28px Sora, sans-serif'
  const fit = (txt, max) => { let t = txt; while (g.measureText(t).width > max && t.length > 4) t = t.slice(0, -2); return t === txt ? t : `${t.trim()}…` }
  mkCurrent.tracks.slice(0, 9).forEach((t, i) => {
    g.fillStyle = '#f7b733'; g.fillText(String(i + 1).padStart(2, '0'), 80, y)
    g.fillStyle = '#f7f3ea'; g.fillText(fit(t.title.replace(/\s*\[[^\]]*\]\s*$/, ''), 860), 140, y)
    y += 48
  })
  if (mkCurrent.tracks.length > 9) { g.fillStyle = '#d9d4ca'; g.fillText(`+ ${mkCurrent.tracks.length - 9} more`, 140, y) }
  g.fillStyle = 'rgba(247,243,234,.7)'; g.font = '400 24px Sora, sans-serif'; g.fillText('bryantheburrows.github.io/podigee-podcast-player', 80, H - 70)
  coverBlob = await new Promise((r) => c.toBlob(r, 'image/png'))
  const img = $('mk-cover'); if (img.dataset.url) URL.revokeObjectURL(img.dataset.url)
  img.dataset.url = URL.createObjectURL(coverBlob); img.src = img.dataset.url
}
function fileName(ext) { return `${(mkCurrent.name || 'mix').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().replace(/\s+/g, ' ') || 'Afterglowing mix'}.${ext}` }
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000) }
$('mk-save-cover').addEventListener('click', () => { if (coverBlob) { download(coverBlob, fileName('png')); toast('Cover saved to your device') } })
$('mk-save-list').addEventListener('click', () => {
  const lines = ['#EXTM3U', `#PLAYLIST:${mkCurrent.name}`]
  for (const t of mkCurrent.tracks) {
    const ep = epOf(t); if (!ep) continue
    lines.push(`#EXTINF:${Math.round(t.end - t.start)},${t.title}`, `#EXTVLCOPT:start-time=${Math.round(t.start)}`, `#EXTVLCOPT:stop-time=${Math.round(t.end)}`, ep.audio)
  }
  download(new Blob([lines.join('\n') + '\n'], { type: 'audio/x-mpegurl' }), fileName('m3u'))
  toast('Playlist saved — open it in VLC to play the mix')
})
function mkShareText() { const g = genreNames(mkCurrent.genres); return `${mkCurrent.name} — ${mkCurrent.tracks.length} tracks of ${g.length ? g.join(' / ').toLowerCase() : 'progressive house & trance'}, mixed on Afterglowing 🎧` }
function mkLinks() {
  const url = mixUrl(mkCurrent.name, mkCurrent.artists, mkCurrent.tracks, mkCurrent.genres), text = mkShareText()
  const e = encodeURIComponent
  $('sh-wa').href = `https://wa.me/?text=${e(`${text} ${url}`)}`
  $('sh-x').href = `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}`
  $('sh-fb').href = `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`
  $('sh-tg').href = `https://t.me/share/url?url=${e(url)}&text=${e(text)}`
  $('sh-rd').href = `https://www.reddit.com/submit?url=${e(url)}&title=${e(mkCurrent.name)}`
}
$('mk-share').addEventListener('click', async () => {
  const url = mixUrl(mkCurrent.name, mkCurrent.artists, mkCurrent.tracks, mkCurrent.genres)
  const file = coverBlob ? new File([coverBlob], fileName('png'), { type: 'image/png' }) : null
  const data = { title: mkCurrent.name, text: `${mkShareText()} ${url}`, url }
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ ...data, files: [file] })
    else if (navigator.share) await navigator.share(data)
    else { await navigator.clipboard.writeText(url); toast('Mix link copied') }
  } catch (err) { if (err?.name !== 'AbortError') toast('Couldn’t open sharing — try Copy link') }
})
$('mk-copy').addEventListener('click', async () => {
  const url = mixUrl(mkCurrent.name, mkCurrent.artists, mkCurrent.tracks, mkCurrent.genres)
  try { await navigator.clipboard.writeText(url); toast('Mix link copied') } catch { prompt('Copy this link:', url) }
})
let renameTimer = 0
$('mk-name').addEventListener('input', () => {
  mkCurrent.name = $('mk-name').value.trim() || defaultMixName()
  saveMix(); renderMix(); mkLinks()
  clearTimeout(renameTimer); renameTimer = setTimeout(drawCover, 300)
})
$('mk-play').addEventListener('click', () => { $('mix-make-dlg').close(); mixPlay(0, mkCurrent.tracks); openMixWindow(mkCurrent) })
$('mk-close').addEventListener('click', () => $('mix-make-dlg').close())

// ---------- Keep this vibe going: tracks by the same or similar artists ----------
// "Similar" = artists who share tracks (collabs, remixes) or sit next to each
// other in the DJs' tracklists, plus shared labels, the mix's genres and energy.
let artistGraph = null
function buildArtistGraph() {
  if (artistGraph) return artistGraph
  artistGraph = new Map()
  const link = (a, b, w) => { if (a === b) return; const m = artistGraph.get(a) || new Map(); m.set(b, (m.get(b) || 0) + w); artistGraph.set(a, m) }
  const byEp = new Map()
  for (const t of allTracks()) { (byEp.get(t.ep) || byEp.set(t.ep, []).get(t.ep)).push(t) }
  for (const list of byEp.values()) {
    list.forEach((t, i) => {
      const A = t.artists.map((x) => x.toLowerCase())
      for (const a of A) for (const b of A) link(a, b, 3)
      const nb = list[i + 1]
      if (nb) for (const a of A) for (const b of nb.artists.map((x) => x.toLowerCase())) { link(a, b, 1); link(b, a, 1) }
    })
  }
  return artistGraph
}
async function vibeFor(seed, limit = 10) {
  const g = buildArtistGraph()
  let seedArtists = seed.artists.map((a) => a.toLowerCase())
  if (!seedArtists.length) { // no names for this moment: use the episode's tracklist
    seedArtists = [...new Set(allTracks().filter((t) => t.ep === seed.ep).flatMap((t) => t.artists.map((a) => a.toLowerCase())))].slice(0, 12)
  }
  const near = new Map()
  for (const a of seedArtists) for (const [b, w] of g.get(a) || []) if (!seedArtists.includes(b)) near.set(b, (near.get(b) || 0) + w)
  const seedF = await features(seed)
  const seen = new Set([songKey(seed)])
  const pool = allTracks().filter((t) => t.id !== seed.id && !isBlocked(t))
  await Promise.all(pool.filter((t) => epOf(t)?.beats).slice(0, 400).map(features))
  const score = (t) => {
    let s = 0
    for (const a of t.artists.map((x) => x.toLowerCase())) { if (seedArtists.includes(a)) s += 4; s += Math.min(3, (near.get(a) || 0) * 0.6) }
    if (seed.label && t.label && seed.label.toLowerCase() === t.label.toLowerCase()) s += 1.2
    s += genreScore(t)
    const f = MIX.feats.get(t.id)
    if (f && seedF) s += Math.max(0, 1 - Math.abs(f.energy - seedF.energy) * 3)
    if (t.ep === seed.ep) s -= 0.5
    if (t.approx) s -= 0.2
    return s + (hashNum(t.id) % 100) / 1000
  }
  const out = []; const per = new Map()
  for (const [sc, t] of pool.map((t) => [score(t), t]).sort((a, b) => b[0] - a[0])) {
    if (sc < 0.8) break
    const k = songKey(t); const c = per.get(t.ep) || 0
    if (seen.has(k) || c >= 2) continue
    seen.add(k); per.set(t.ep, c + 1); out.push(t)
    if (out.length >= limit) break
  }
  return { list: out, seedArtists }
}
let vibeList = []
async function openVibe() {
  const seed = mixTrackNow()
  if (!seed) { toast('Start an episode first, then keep the vibe going.'); return }
  const dlg = $('vibe-dlg')
  $('vb-lead').textContent = 'Finding artists like this…'
  $('vb-list').innerHTML = ''
  dlg.showModal()
  const { list, seedArtists } = await vibeFor(seed)
  vibeList = list
  const names = seed.artists.length ? seed.artists : seedArtists.slice(0, 3)
  $('vb-lead').textContent = list.length
    ? `More like ${names.slice(0, 3).join(', ') || 'this'}${MIX.genres.length ? ` · ${genreNames(MIX.genres).join(', ')}` : ''}`.replace(/\.?$/, '.') + ' Tap one to jump straight there.'
    : 'No close matches in the current episodes yet — try again after the next feed update.'
  $('vb-list').innerHTML = list.map((t, n) => `<li class="vibe-row">
      <button type="button" class="vb-go" data-vibe="${n}"><span class="ct">${t.approx ? '≈ ' : ''}${esc(t.title)}</span><span class="cm">${esc(showsById.get(t.show)?.name || '')} · ${esc(t.epTitle)} · ${esc(fmtTime(t.start))}</span></button>
      <button type="button" class="vb-add" data-vibeadd="${n}" aria-label="Add ${esc(t.title)} to Mix Me Up">＋</button>
    </li>`).join('')
  $('vb-addall').disabled = !list.length
}
function jumpTo(t) {
  const ep = epOf(t); if (!ep) return
  if (current && current.id === ep.id) { seek(t.start); const app = podigeeApp(); if (app && app.player.media.paused) togglePlay(); startCountdown(); return }
  positions[ep.id] = { t: t.start > 30 ? t.start : 0, d: ep.duration || 0 }
  savePositions()
  select(ep, { autoplay: true })
}
$('vibe-btn').addEventListener('click', openVibe)
$('vb-close').addEventListener('click', () => $('vibe-dlg').close())
$('vb-list').addEventListener('click', (e) => {
  const go = e.target.closest('[data-vibe]'), add = e.target.closest('[data-vibeadd]')
  if (go) { $('vibe-dlg').close(); const t = vibeList[Number(go.dataset.vibe)]; jumpTo(t); toast(`Up next: ${t.title}`) }
  if (add) { mixAdd(vibeList[Number(add.dataset.vibeadd)]); add.textContent = '✓'; add.disabled = true }
})
$('vb-addall').addEventListener('click', () => {
  let n = 0
  for (const t of vibeList) if (!MIX.tracks.some((x) => x.id === t.id || songKey(x) === songKey(t))) { MIX.tracks.push(t); n++ }
  saveMix(); autoOrder().then(renderMix); renderMix()
  $('vibe-dlg').close()
  toast(`Added ${n} track${n === 1 ? '' : 's'} to Mix Me Up`)
  if (MIX.tracks.length >= 5 && !MIX.prompted) { MIX.prompted = true; saveMix(); setTimeout(openMixReady, 700) }
})

// ---------- My Aha! Mix: open the newest mix from the header ----------
async function showMixSheet(m) {
  if (!m) return
  mkCurrent = m
  const dlg = $('mix-make-dlg')
  $('mk-title').textContent = 'My Aha! Mix'
  $('mk-steps').hidden = true; $('mk-progress').hidden = true; $('mk-done').hidden = false
  $('mk-name').value = m.name
  mkMeta(); mkLinks()
  if (!dlg.open) dlg.showModal()
  await drawCover()
}
$('aha-btn').addEventListener('click', () => { $('aha-btn').classList.remove('fresh'); showMixSheet(MIX.saved[0]) })

// ---------- Play my mix: one tap turns the Mix Me Up tracks into a playing set ----------
function renderFab() {
  const fab = $('mix-fab'); if (!fab) return
  const n = MIX.tracks.length
  fab.hidden = !(MP.playing || n >= 2)
  fab.classList.toggle('playing', MP.playing && !MP.paused)
  if (MP.playing) {
    $('fab-label').textContent = MP.paused ? 'Resume mix' : 'Pause mix'
    $('fab-sub').textContent = `Track ${MP.i + 1} of ${MP.list.length}`
  } else {
    const mins = Math.round(MIX.tracks.reduce((a, t) => a + Math.max(0, t.end - t.start - XF), 0) / 60)
    $('fab-label').textContent = 'Play my mix'
    $('fab-sub').textContent = `${n} tracks · ${mins} min`
  }
  fab.setAttribute('aria-label', MP.playing ? `${$('fab-label').textContent}, ${$('fab-sub').textContent}` : `Play my mix: ${n} tracks, blended`)
}
$('mix-fab').addEventListener('click', async () => {
  if (MP.playing) { openMixWindow(); return }
  if (MIX.tracks.length < 2) return
  $('fab-label').textContent = 'Mixing…'
  await autoOrder(); renderMix()
  mixPlay(0, MIX.tracks)
  openMixWindow()
})

// ---------- Vanta.js scenes: artistic stage visuals (MIT, by Teng Bao) ----------
// Fog, Halo, Waves and Topology, coloured from the playing show. Each track gets
// its own scene; kicks swell and brighten it, the highs add shimmer.
const VANTA_BASE = 'https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/'
const THREE_JS = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r134/three.min.js'
const P5_JS = 'https://cdnjs.cloudflare.com/ajax/libs/p5.js/1.1.9/p5.min.js'
const SCENES = [
  { id: 'fog', name: 'Fog', fn: 'FOG' },
  { id: 'halo', name: 'Halo', fn: 'HALO' },
  { id: 'waves', name: 'Waves', fn: 'WAVES' },
  { id: 'topology', name: 'Topology', fn: 'TOPOLOGY', p5: true },
]
const VANTA = { state: 'idle', effect: null, scene: null, key: '', offset: 0, loaded: new Set(), lastSet: 0, el: $('sv-vanta') }
async function vantaLoad() {
  if (VANTA.state !== 'idle') return
  if (reducedMotion.matches || typeof WebGLRenderingContext === 'undefined') { VANTA.state = 'failed'; return }
  VANTA.state = 'loading'
  try {
    await loadScript(THREE_JS)
    VANTA.state = 'ready'
    tripApplyMode()
    await vantaScene(false)
  } catch (error) {
    console.warn('Vanta visuals unavailable, using the light bars', error)
    VANTA.state = 'failed'
    tripApplyMode()
    if (tripActive()) tripStart()
  }
}
const hexInt = (h) => parseInt(String(h).replace('#', ''), 16)
function mixHex(a, b, t) {
  const A = hexInt(a), B = hexInt(b)
  const ch = (x, s) => (x >> s) & 255
  const m = (s) => Math.round(ch(A, s) * (1 - t) + ch(B, s) * t)
  return (m(16) << 16) | (m(8) << 8) | m(0)
}
function vantaOptions(scene) {
  const show = (getComputedStyle(document.documentElement).getPropertyValue('--show').trim() || '#b9a6f2')
  const base = { el: VANTA.el, THREE: window.THREE, mouseControls: false, touchControls: false, gyroControls: false, minHeight: 200, minWidth: 200, scale: 1, scaleMobile: 1 }
  if (scene.id === 'fog') return { ...base, highlightColor: mixHex(show, '#f7b733', 0.45), midtoneColor: hexInt(show), lowlightColor: mixHex(show, '#0d1013', 0.65), baseColor: 0x1b1f22, blurFactor: 0.6, speed: 0.7, zoom: 0.9 }
  if (scene.id === 'halo') return { ...base, baseColor: hexInt(show), color2: 0xf7b733, backgroundColor: 0x121517, amplitudeFactor: 1.0, size: 1.2 }
  if (scene.id === 'waves') return { ...base, color: mixHex(show, '#0d1013', 0.72), shininess: 45, waveHeight: 16, waveSpeed: 0.7, zoom: 0.85 }
  return { ...base, p5: window.p5, color: hexInt(show), backgroundColor: 0x121517 }
}
async function vantaScene(announce) {
  if (VANTA.state !== 'ready' || SV.stage.hidden) return
  const now = position()
  const seg = segs.kind === 'track' ? segIndex(now) : Math.floor(now / 600)
  VANTA.key = `${current?.id}|${seg}`
  const scene = SCENES[(hashNum(VANTA.key) + VANTA.offset) % SCENES.length]
  try {
    if (scene.p5 && !window.p5) await loadScript(P5_JS)
    if (!VANTA.loaded.has(scene.id)) { await loadScript(`${VANTA_BASE}vanta.${scene.id}.min.js`); VANTA.loaded.add(scene.id) }
    const make = window.VANTA && window.VANTA[scene.fn]
    if (!make) throw new Error(`no ${scene.fn}`)
    VANTA.el.classList.add('swap')
    await pause(250)
    if (VANTA.effect) { try { VANTA.effect.destroy() } catch { /* gone */ } }
    VANTA.effect = make(vantaOptions(scene)); VANTA.scene = scene
    requestAnimationFrame(() => VANTA.el.classList.remove('swap'))
    if (announce !== false) { const l = $('sv-scene'); l.textContent = scene.name; l.classList.add('show'); clearTimeout(l._t); l._t = setTimeout(() => l.classList.remove('show'), 2200) }
  } catch (error) {
    console.warn('Vanta scene failed', scene.id, error)
    if (!VANTA.effect) { VANTA.state = 'failed'; tripApplyMode(); if (tripActive()) tripStart() } else { VANTA.offset++ }
  }
}
function vantaStop() { if (VANTA.effect) { try { VANTA.effect.destroy() } catch { /* gone */ } VANTA.effect = null; VANTA.key = '' } }
function vantaBeat(now, k, h, playing) {
  if (VANTA.state !== 'ready') return
  if (!VANTA.effect && !VANTA.el.classList.contains('swap')) { vantaScene(false); return }
  const seg = segs.kind === 'track' ? segIndex(now) : Math.floor(now / 600)
  if (VANTA.key && VANTA.key !== `${current?.id}|${seg}`) { VANTA.offset = 0; vantaScene(true); return }
  const kk = playing ? k : 0, hh = playing ? h : 0
  VANTA.el.style.setProperty('--vk', kk.toFixed(3)); VANTA.el.style.setProperty('--vh', hh.toFixed(3))
  // shader scenes take live values; others move through scale and light only
  const t = performance.now()
  if (VANTA.effect && t - VANTA.lastSet > 90 && VANTA.scene) {
    VANTA.lastSet = t
    try {
      if (VANTA.scene.id === 'fog') VANTA.effect.setOptions({ zoom: 0.9 + kk * 0.1, blurFactor: 0.58 + hh * 0.12 })
      else if (VANTA.scene.id === 'halo') VANTA.effect.setOptions({ amplitudeFactor: 0.8 + kk * 1.4, size: 1.15 + kk * 0.25 })
    } catch { /* ignore */ }
  }
}

// ---------- I'm the DJ now: reorder by hand and set every blend ----------
const BLENDS = [0, 4, 6, 8, 16]
const blendLabel = (x) => (x === 0 ? 'Cut' : `${x}s blend`)
function renderDJ() {
  const list = MIX.tracks
  const live = MP.playing && MP.list === MIX.tracks
  $('dj-lead').textContent = live ? `Live · track ${MP.i + 1} of ${list.length} — drag what’s coming up, or mix in the next one now.` : `${list.length} tracks · ${MIX.manual ? 'your order' : 'smart order'} — drag to reorder, tap a blend to change it.`
  $('dj-drop').querySelector('span').textContent = live ? 'Stop the mix' : 'Drop the mix'
  $('dj-drop').classList.toggle('live', live)
  $('dj-drop').querySelector('svg').innerHTML = live ? '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor"/>' : '<path d="M8 5.2v13.6L19 12z" fill="currentColor"/>'
  $('dj-next').hidden = !live || MP.i + 1 >= list.length
  $('dj-list').innerHTML = list.map((t, n) => {
    const f = MIX.feats.get(t.id)
    const on = live && t.id === MP.curId
    return `<li class="dj-item${on ? ' on' : ''}${live && n < MP.i ? ' played' : ''}" data-id="${esc(t.id)}">
      <button type="button" class="dj-handle" aria-label="Drag to move ${esc(t.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></button>
      <span class="dj-n">${on ? '<span class="dj-eq" aria-label="playing"><i></i><i></i><i></i></span>' : n + 1}</span>
      <span class="dj-main"><span class="ct">${t.approx ? '≈ ' : ''}${esc(t.title)}</span><span class="cm">${t.ext ? `Your track · ${esc(t.ext.genre || 'preview')}` : esc(showsById.get(t.show)?.name || '')} · ${esc(fmtTime(Math.max(0, t.end - t.start)))} ${bpmTag(f)}</span>${tagChips(t)}${t.ext ? `<span class="dj-bed"><button type="button" data-bedmode="${esc(t.id)}">Beat: ${esc(t.bed?.mode || 'subtle')}</button><button type="button" data-tap="${esc(t.id)}">${t.bed?.bpm ? `${t.bed.bpm} BPM` : 'Tap tempo'}</button></span>` : ''}</span>
      <span class="dj-move"><button type="button" data-up="${n}" aria-label="Move up" ${n === 0 ? 'disabled' : ''}>↑</button><button type="button" data-down="${n}" aria-label="Move down" ${n === list.length - 1 ? 'disabled' : ''}>↓</button></span>
      ${n < list.length - 1 ? `<button type="button" class="dj-blend" data-blend="${n}" aria-label="Transition into the next track: ${blendLabel(xfOf(t))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7c6 0 10 10 16 10M4 17c6 0 10-10 16-10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>${blendLabel(xfOf(t))}</button>` : '<span class="dj-end">End of mix</span>'}
    </li>`
  }).join('')
}
function applyDJOrder(ids) {
  const byId = new Map(MIX.tracks.map((t) => [t.id, t]))
  const next = ids.map((id) => byId.get(id)).filter(Boolean)
  if (next.length !== MIX.tracks.length) return
  MIX.tracks.splice(0, MIX.tracks.length, ...next) // same array, so a playing mix follows the new order
  MIX.manual = true
  if (MP.playing && MP.list === MIX.tracks) { MP.i = Math.max(0, MIX.tracks.findIndex((t) => t.id === MP.curId)); buildMixSegments() }
  saveMix(); renderMix(); renderDJ(); renderFab()
}
function moveTrack(from, to) {
  if (to < 0 || to >= MIX.tracks.length) return
  if (MP.playing && MP.list === MIX.tracks && (from <= MP.i || to <= MP.i)) { toast('That part has played — move what’s coming up'); return }
  const ids = MIX.tracks.map((t) => t.id); const [x] = ids.splice(from, 1); ids.splice(to, 0, x); applyDJOrder(ids)
}
$('dj-list').addEventListener('click', (e) => {
  const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]'), bl = e.target.closest('[data-blend]')
  if (up) { const n = Number(up.dataset.up); moveTrack(n, n - 1); $('dj-list').querySelector(`[data-up="${n - 1}"]`)?.focus() }
  if (down) { const n = Number(down.dataset.down); moveTrack(n, n + 1); $('dj-list').querySelector(`[data-down="${n + 1}"]`)?.focus() }
  if (bl) {
    const t = MIX.tracks[Number(bl.dataset.blend)]
    t.xf = BLENDS[(BLENDS.indexOf(xfOf(t)) + 1) % BLENDS.length]
    if (!MP.canFade && t.xf > 0) toast('This device plays blends as quick cuts (iPhone can’t fade web audio)')
    saveMix(); renderDJ(); if (MP.playing) buildMixSegments()
  }
})
// drag by the handle (mouse, touch or pen)
$('dj-list').addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.dj-handle'); if (!h) return
  const item = h.closest('.dj-item'); const list = $('dj-list')
  if (item.classList.contains('played') || item.classList.contains('on')) { toast('That part has played — move what’s coming up'); return }
  e.preventDefault()
  item.classList.add('dragging')
  const id = e.pointerId
  // listen on the window: moving the row in the list would drop a captured pointer
  const move = (ev) => {
    if (ev.pointerId !== id) return
    ev.preventDefault()
    const items = [...list.querySelectorAll('.dj-item:not(.dragging)')]
    const after = items.find((el) => { const r = el.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2 }) || null
    if (after && after.classList.contains('played')) return
    if (item.nextElementSibling !== after && !(after === null && item === list.lastElementChild)) {
      if (after) list.insertBefore(item, after); else list.appendChild(item)
    }
    const r = list.getBoundingClientRect()
    if (ev.clientY < r.top + 40) list.scrollTop -= 12; else if (ev.clientY > r.bottom - 40) list.scrollTop += 12
  }
  const up = (ev) => {
    if (ev.pointerId !== id) return
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
    item.classList.remove('dragging')
    applyDJOrder([...list.querySelectorAll('.dj-item')].map((el) => el.dataset.id))
  }
  window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
})
$('dj-open').addEventListener('click', () => { renderDJ(); $('dj-dlg').showModal() })
$('dj-close').addEventListener('click', () => $('dj-dlg').close())
$('dj-smart').addEventListener('click', async () => {
  if (MP.playing && MP.list === MIX.tracks) { toast('Stop the mix to re-order it automatically'); return }
  MIX.manual = false; await autoOrder(true); saveMix(); renderMix(); renderDJ(); toast('Smart order: warm-up → peak → cool-down')
})
$('dj-drop').addEventListener('click', () => {
  if (MP.playing && MP.list === MIX.tracks) { mixStop(); renderDJ(); return }
  mixPlay(0, MIX.tracks); renderDJ()
})
$('dj-next').addEventListener('click', () => { if (MP.i + 1 < MP.list.length) { mixPlay(MP.i + 1, MP.list, xfOf(MP.list[MP.i])); renderDJ() } })
// keep the booth in step with playback
MP.decks.forEach((a) => a.addEventListener('playing', () => { if ($('dj-dlg').open) renderDJ() }))

// ---------- Mixer: levels, faders and a crossfader, top-right ----------
// Levels follow each track's beat map (kick and highs). The broadcasters'
// audio can't be analysed live in the browser without muting it.
const MXL = { lvl: [0, 0, 0], peak: [0, 0, 0], hold: [0, 0, 0], raf: 0 }
function engineMedia() { const app = podigeeApp(); return app && app.player.media }
function applyPlayerGain() { const m = engineMedia(); if (m && MP.canFade) { try { m.volume = Math.max(0, Math.min(1, MX.player * MX.master)) } catch { /* fixed */ } } }
function applyDeckGains() { MP.decks.forEach((el, d) => deckOut(d)) }
function levelAt(bytes, t, fallback) {
  if (bytes) { const v = bytes[Math.floor(t * VIZ_FPS)] || 0; return Math.min(1, Math.max((v >> 4) / 15 * 0.92, (v & 15) / 15 * 0.7) + 0.08) }
  if (!fallback) return 0
  const ph = (t * 128 / 60) % 1; return 0.45 + Math.pow(1 - ph, 4) * 0.4 // gentle 128 BPM when there's no beat map yet
}
function deckLevel(d) {
  const el = MP.decks[d]; if (el.paused) return 0
  const t = MP.list.find((x) => x.id === el.dataset.track); const ep = t && epOf(t)
  if (ep && ep.beats && !beatCache.has(ep.id)) beatBytes(ep)
  return levelAt(ep && beatCache.get(ep.id), el.currentTime, true) * MP.base[d]
}
function mxFrame() {
  MXL.raf = 0
  const mixing = MP.playing
  let raw
  if (mixing) { const a = deckLevel(0) * MX.a, b = deckLevel(1) * MX.b; raw = [a, b, Math.min(1, Math.max(a, b) * MX.master)] }
  else { const m = engineMedia(); const on = m && !m.paused; const p = on ? levelAt(beatMap, position(), true) * MX.player : 0; raw = [p, 0, p * MX.master] }
  const now = performance.now()
  raw.forEach((v, i) => {
    MXL.lvl[i] = v > MXL.lvl[i] ? v : MXL.lvl[i] * 0.88 + v * 0.12 // fast attack, smooth release
    if (MXL.lvl[i] >= MXL.peak[i]) { MXL.peak[i] = MXL.lvl[i]; MXL.hold[i] = now } else if (now - MXL.hold[i] > 900) MXL.peak[i] = Math.max(0, MXL.peak[i] - 0.015)
  })
  const box = $('mixer')
  box.style.setProperty('--l0', MXL.lvl[0].toFixed(3)); box.style.setProperty('--l1', MXL.lvl[1].toFixed(3)); box.style.setProperty('--l2', MXL.lvl[2].toFixed(3))
  box.style.setProperty('--p0', MXL.peak[0].toFixed(3)); box.style.setProperty('--p1', MXL.peak[1].toFixed(3)); box.style.setProperty('--p2', MXL.peak[2].toFixed(3))
  // crossfader follows automatic blends
  if (mixing && !MX.dragging) { const x = Math.atan2(MP.base[1] * (MP.decks[1].paused ? 0 : 1), MP.base[0] * (MP.decks[0].paused ? 0 : 1)) / (Math.PI / 2); if (Number.isFinite(x)) $('mx-x').value = String(Math.round(x * 100)) }
  const busy = mixing || isPlaying() || MXL.lvl.some((v) => v > 0.01)
  if (busy && !document.hidden) MXL.raf = requestAnimationFrame(mxFrame)
}
function mxKick() { if (!MXL.raf && !document.hidden) MXL.raf = requestAnimationFrame(mxFrame) }
function mxRender() {
  const mixing = MP.playing
  $('mixer').classList.toggle('mixing', mixing)
  $('mixer').hidden = IS_TV || !(current || mixing)
  $('mx-l0').textContent = mixing ? 'Deck A' : 'Player'
  $('mx-strip-b').hidden = !mixing
  $('mx-xwrap').hidden = !mixing
  $('mx-f0').value = String(Math.round((mixing ? MX.a : MX.player) * 100))
  $('mx-note').textContent = !MP.canFade ? 'Levels follow the beat. On iPhone, set volume with the side buttons — faders work on Android, Mac and PC.' : mixing ? 'Drag the crossfader to blend into the next track yourself.' : 'Levels follow each track’s beat map.'
  for (const id of ['mx-f0', 'mx-f1', 'mx-fm', 'mx-x']) $(id).disabled = !MP.canFade && id !== 'mx-x'
  mxKick()
}
$('mx-toggle').addEventListener('click', () => {
  MX.open = !MX.open
  $('mx-panel').hidden = !MX.open
  $('mx-toggle').setAttribute('aria-expanded', String(MX.open))
  mxRender()
})
$('mx-f0').addEventListener('input', (e) => { const v = Number(e.target.value) / 100; if (MP.playing) { MX.a = v; applyDeckGains() } else { MX.player = v; store.write('mx-player', v); applyPlayerGain() } mxKick() })
$('mx-f1').addEventListener('input', (e) => { MX.b = Number(e.target.value) / 100; applyDeckGains(); mxKick() })
$('mx-fm').addEventListener('input', (e) => { MX.master = Number(e.target.value) / 100; store.write('mx-master', MX.master); applyDeckGains(); applyPlayerGain(); mxKick() })
$('mx-fm').value = String(Math.round(MX.master * 100))
// manual crossfade: push towards the other deck to bring in the next track
function mxCommit() {
  const cur = MP.d, other = 1 - cur
  MP.decks[cur].pause(); setBase(MP.decks[cur], 1); setBase(MP.decks[other], 1)
  MP.d = other; MP.i += 1; MP.curId = MP.list[MP.i]?.id; MX.manual = false
  mediaSessionFor(MP.list[MP.i]); renderMixBar(); renderMix()
  if ($('dj-dlg').open) renderDJ()
}
$('mx-x').addEventListener('pointerdown', () => { MX.dragging = true })
window.addEventListener('pointerup', () => { MX.dragging = false })
$('mx-x').addEventListener('input', (e) => {
  if (!MP.playing || MP.fading) return
  const x = Number(e.target.value) / 100
  const cur = MP.d, other = 1 - cur
  const frac = cur === 0 ? x : 1 - x // how far towards the other deck
  const next = MP.list[MP.i + 1]
  if (frac > 0.02 && !MX.manual) {
    if (!next) { toast('That’s the last track in the mix'); e.target.value = String(cur === 0 ? 0 : 100); return }
    loadDeck(MP.decks[other], next); setBase(MP.decks[other], 0); MP.decks[other].play().catch(() => {}); MX.manual = true
  }
  if (!MX.manual) return
  if (!MP.canFade) { if (frac >= 0.5) { setBase(MP.decks[other], 1); mxCommit() } return }
  setBase(MP.decks[cur], Math.cos(frac * Math.PI / 2)); setBase(MP.decks[other], Math.sin(frac * Math.PI / 2))
  if (frac >= 0.98) mxCommit()
  else if (frac < 0.02) { MP.decks[other].pause(); setBase(MP.decks[other], 1); MX.manual = false }
})

// ---------- Add any track: search the Apple Music catalogue by artist ----------
// Songs come in as their 30-second previews (what any website may play without
// a listener's own streaming login), with a generated techno beat underneath.
let jsonpN = 0
function itunes(kind, params) {
  return new Promise((resolve, reject) => {
    const cb = `__itunes${++jsonpN}`
    const country = (navigator.language.split('-')[1] || 'US').toUpperCase()
    const q = new URLSearchParams({ ...params, country, callback: cb })
    const el = document.createElement('script')
    const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')) }, 9000)
    function cleanup() { clearTimeout(timer); delete window[cb]; el.remove() }
    window[cb] = (data) => { cleanup(); resolve((data && data.results) || []) }
    el.onerror = () => { cleanup(); reject(new Error('failed')) }
    el.src = `https://itunes.apple.com/${kind}?${q}`
    document.head.appendChild(el)
  })
}
function extTrack(r) {
  return { id: `it:${r.trackId}`, ext: { tid: r.trackId, src: r.previewUrl, art: r.artworkUrl100, genre: r.primaryGenreName || '' },
    show: 'search', epTitle: r.collectionName || '', start: 0, end: 29, title: `${r.artistName} - ${r.trackName}`, approx: false,
    artists: [r.artistName], label: '', bed: { mode: 'subtle', bpm: 0 } }
}
let findResults = []
const previewEl = new Audio()
previewEl.preload = 'none'
async function runFind(q) {
  if (!q.trim()) return
  $('find-list').innerHTML = '<li class="cm">Searching…</li>'
  try {
    const res = (await itunes('search', { term: q, media: 'music', entity: 'song', attribute: 'artistTerm', limit: '30' })).filter((r) => r.previewUrl)
    findResults = res
    $('find-list').innerHTML = res.map((r, n) => {
      const inMix = MIX.tracks.some((t) => t.id === `it:${r.trackId}`)
      return `<li class="find-row-item">
        <img src="${esc(r.artworkUrl100 || '')}" alt="" width="52" height="52" loading="lazy">
        <span class="fi-main"><span class="ct">${esc(r.trackName)}</span><span class="cm">${esc(r.artistName)} · ${esc(r.collectionName || '')}${r.primaryGenreName ? ` · ${esc(r.primaryGenreName)}` : ''}</span></span>
        <button type="button" class="fi-play" data-prev="${n}" aria-label="Preview ${esc(r.trackName)}">▶</button>
        <button type="button" class="vb-add" data-find="${n}" aria-label="Add ${esc(r.trackName)} to your mix" ${inMix ? 'disabled' : ''}>${inMix ? '✓' : '＋'}</button>
      </li>`
    }).join('') || `<li class="cm">No songs found for “${esc(q)}”. Try the artist’s full name.</li>`
  } catch { $('find-list').innerHTML = '<li class="cm">The music catalogue didn’t answer — check your connection and try again.</li>' }
}
document.querySelectorAll('.find-open').forEach((b) => b.addEventListener('click', () => { $('find-dlg').showModal(); $('find-q').focus() }))
$('find-form').addEventListener('submit', (e) => { e.preventDefault(); runFind($('find-q').value) })
$('find-close').addEventListener('click', () => $('find-dlg').close())
$('find-dlg').addEventListener('close', () => { previewEl.pause(); document.querySelectorAll('.fi-play').forEach((b) => (b.textContent = '▶')) })
$('find-list').addEventListener('click', (e) => {
  const pv = e.target.closest('[data-prev]'), add = e.target.closest('[data-find]')
  if (pv) {
    const r = findResults[Number(pv.dataset.prev)]
    const same = previewEl.src === r.previewUrl && !previewEl.paused
    document.querySelectorAll('.fi-play').forEach((b) => (b.textContent = '▶'))
    if (same) { previewEl.pause(); return }
    previewEl.src = r.previewUrl; previewEl.play().catch(() => {}); pv.textContent = '❚❚'
  }
  if (add) {
    const t = extTrack(findResults[Number(add.dataset.find)])
    mixAdd(t); add.textContent = '✓'; add.disabled = true
  }
})

// ---------- The techno bed: a beat generated in the browser under added songs ----------
// Kick on every beat, open hat on the off-beat, ticking 16ths, a clap on 2 and 4
// and a rolling off-beat bass. Tempo = the mix's (or what you tap in).
const BED = { ctx: null, out: null, timer: 0, next: 0, step: 0, track: null, deck: -1 }
const BED_LEVEL = { off: 0, subtle: 0.32, full: 0.65 }
function mixTempo() { const b = MIX.tracks.map((t) => MIX.feats.get(t.id)?.bpm).filter(Boolean); return b.length ? Math.round(b.reduce((a, x) => a + x, 0) / b.length) : 128 }
function bedCtx() {
  if (!BED.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; BED.ctx = new AC(); BED.out = BED.ctx.createGain(); BED.out.gain.value = 0; BED.out.connect(BED.ctx.destination) }
  if (BED.ctx.state === 'suspended') BED.ctx.resume().catch(() => {})
  return BED.ctx
}
let noiseBuf = null
function noise(ctx) { if (noiseBuf) return noiseBuf; noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return noiseBuf }
function hit(ctx, when, kind) {
  const g = ctx.createGain(); g.connect(BED.out)
  if (kind === 'kick') {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, when); o.frequency.exponentialRampToValueAtTime(45, when + 0.12)
    g.gain.setValueAtTime(1, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.35); o.connect(g); o.start(when); o.stop(when + 0.4)
  } else if (kind === 'bass') {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 55
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(0.35, when + 0.01); g.gain.exponentialRampToValueAtTime(0.001, when + 0.12)
    o.connect(f); f.connect(g); o.start(when); o.stop(when + 0.15)
  } else {
    const src = ctx.createBufferSource(); src.buffer = noise(ctx)
    const f = ctx.createBiquadFilter(); f.type = kind === 'clap' ? 'bandpass' : 'highpass'; f.frequency.value = kind === 'clap' ? 1500 : 8000
    const len = kind === 'ohat' ? 0.12 : kind === 'clap' ? 0.16 : 0.03
    const lvl = kind === 'ohat' ? 0.35 : kind === 'clap' ? 0.45 : 0.14
    g.gain.setValueAtTime(lvl, when); g.gain.exponentialRampToValueAtTime(0.001, when + len)
    src.connect(f); f.connect(g); src.start(when); src.stop(when + len + 0.02)
  }
}
function bedSchedule() {
  const ctx = BED.ctx; if (!ctx || !BED.track) return
  const el = MP.decks[BED.deck]
  const level = BED_LEVEL[BED.track.bed?.mode || 'subtle'] * (MP.base[BED.deck] ?? 1) * MX.master
  BED.out.gain.setTargetAtTime(el.paused ? 0 : level, ctx.currentTime, 0.05)
  const spb = 60 / (BED.track.bed?.bpm || mixTempo()) / 4 // seconds per 16th
  while (BED.next < ctx.currentTime + 0.12) {
    const s = BED.step % 16
    if (s % 4 === 0) hit(ctx, BED.next, 'kick')
    if (s % 4 === 2) { hit(ctx, BED.next, 'ohat'); hit(ctx, BED.next, 'bass') }
    if (s % 4 === 3) hit(ctx, BED.next, 'bass')
    if (s === 4 || s === 12) hit(ctx, BED.next, 'clap')
    hit(ctx, BED.next, 'hat')
    BED.next += spb; BED.step++
  }
}
function bedStart(deck, track) {
  const ctx = bedCtx(); if (!ctx) return
  if (BED.track === track && BED.deck === deck && BED.timer) return
  BED.track = track; BED.deck = deck
  // line the beat up with the song: start of the clip, or where you tapped
  const el = MP.decks[deck], spb = 60 / (track.bed?.bpm || mixTempo()) / 4
  const since = Math.max(0, el.currentTime - (track.bed?.phase || 0))
  const steps = Math.ceil(since / spb)
  BED.step = steps; BED.next = ctx.currentTime + (steps * spb - since)
  clearInterval(BED.timer); BED.timer = setInterval(bedSchedule, 25)
}
function bedStop() { clearInterval(BED.timer); BED.timer = 0; BED.track = null; if (BED.out) BED.out.gain.setTargetAtTime(0, BED.ctx.currentTime, 0.05) }
// follow the decks: run the bed while an added song is playing on either one
setInterval(() => {
  if (!MP.playing) { if (BED.track) bedStop(); return }
  let pick = null
  MP.decks.forEach((el, d) => { if (el.paused) return; const t = MP.list.find((x) => x.id === el.dataset.track); if (t?.ext && (t.bed?.mode || 'subtle') !== 'off' && (!pick || MP.base[d] > MP.base[pick.d])) pick = { d, t } })
  if (pick) bedStart(pick.d, pick.t); else if (BED.track) bedStop()
}, 200)
// unlock audio on the first tap (iPhone needs this)
window.addEventListener('pointerdown', () => { if (MIX.tracks.some((t) => t.ext)) bedCtx() }, { once: false, passive: true })

// beat controls for added songs in the DJ booth
const BED_MODES = ['subtle', 'full', 'off']
const taps = []
document.addEventListener('click', (e) => {
  const m = e.target.closest('[data-bedmode]'), tp = e.target.closest('[data-tap]')
  if (m) {
    const t = MIX.tracks.find((x) => x.id === m.dataset.bedmode); if (!t) return
    t.bed = { ...(t.bed || {}), mode: BED_MODES[(BED_MODES.indexOf(t.bed?.mode || 'subtle') + 1) % 3] }
    saveMix(); renderMix(); if ($('dj-dlg').open) renderDJ()
    if (BED.track && BED.track.id === t.id) BED.track = t
  }
  if (tp) {
    const t = MIX.tracks.find((x) => x.id === tp.dataset.tap); if (!t) return
    const now = performance.now(); taps.push(now); while (taps.length > 6) taps.shift()
    if (taps.length >= 2 && now - taps[taps.length - 2] > 2000) taps.splice(0, taps.length - 1)
    if (taps.length >= 4) {
      const gaps = taps.slice(1).map((x, i) => x - taps[i]); const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length
      const bpm = Math.round(60000 / avg)
      if (bpm >= 70 && bpm <= 180) {
        const d = MP.decks.findIndex((el) => el.dataset.track === t.id && !el.paused)
        t.bed = { ...(t.bed || {}), bpm, phase: d >= 0 ? MP.decks[d].currentTime % (60 / bpm) : 0 }
        saveMix(); if (BED.track?.id === t.id) { clearInterval(BED.timer); BED.timer = 0; bedStart(BED.deck, t) }
        tp.textContent = `${bpm} BPM`
      }
    } else tp.textContent = `Tap ${4 - taps.length}…`
  }
})

// ---------- The mix window: a full-screen player for playlists ----------
const MW = { open: false, meta: { name: 'My mix', artists: [], genres: [] }, idle: 0, curId: '' }
function mwMetaFor(list, given) {
  if (given) return { name: given.name, artists: given.artists || [], genres: given.genres || [] }
  const ids = list.map((t) => t.id).join('|')
  const m = MIX.saved.find((x) => x.tracks.map((t) => t.id).join('|') === ids)
  return m ? { name: m.name, artists: m.artists || [], genres: m.genres || [] } : { name: 'My mix', artists: MIX.pref.slice(), genres: MIX.genres.slice() }
}
function openMixWindow(given) {
  if (!MP.playing && !MIX.tracks.length) return
  MW.meta = mwMetaFor(MP.list.length ? MP.list : MIX.tracks, given)
  MW.open = true
  $('mixwin').hidden = false
  document.documentElement.style.overflow = 'hidden'
  renderMW(true)
  Promise.all((MP.list.length ? MP.list : MIX.tracks).map(features)).then(() => { if (MW.open) renderMW() })
  artStart()
  mwWake()
  $('mw-toggle').focus({ preventScroll: true })
}
function closeMixWindow() {
  nouvelleStop()
  MW.open = false
  $('mixwin').hidden = true; $('mw-pl-menu').hidden = true
  document.documentElement.style.overflow = ''
  artStop()
  $('mix-fab').focus({ preventScroll: true })
}
function mwShowName(t) { return t.ext ? `Your track · ${t.ext.genre || 'preview'}` : `${showsById.get(t.show)?.name || ''}${t.epTitle ? ` · ${t.epTitle}` : ''}` }
function renderMW(first) {
  const list = MP.list.length ? MP.list : MIX.tracks
  const i = MP.playing ? MP.i : 0
  const t = list[i]; if (!t) return
  $('mw-name').textContent = MW.meta.name
  $('mw-title').textContent = t.title.replace(/^\s*\d{1,3}[.)]\s*/, '').replace(/\s*\[[^\]]*\]\s*$/, '')
  $('mw-sub').textContent = mwShowName(t)
  $('mw-count').textContent = `Track ${i + 1} of ${list.length}`
  $('mixwin').classList.toggle('is-playing', MP.playing && !MP.paused)
  $('mw-toggle').setAttribute('aria-label', MP.playing && !MP.paused ? 'Pause' : 'Play')
  $('mw-prev').disabled = i === 0; $('mw-next').disabled = i >= list.length - 1
  const total = list.reduce((a, x) => a + segLen(x), 0)
  $('mw-total').textContent = fmtTime(total)
  $('mw-progress').innerHTML = list.map((x, n) => `<span class="mbs${n < i ? ' done' : n === i ? ' now' : ''}" style="flex-grow:${segLen(x).toFixed(1)}"><i></i></span>`).join('')
  $('mw-list').innerHTML = list.map((x, n) => `<li><button type="button" class="${n === i ? 'on' : ''}" data-mwjump="${n}"><span class="tt">${n === i ? '<span class="dj-eq" aria-label="playing"><i></i><i></i><i></i></span>' : n + 1}</span><span><span class="ct">${x.approx ? '≈ ' : ''}${esc(x.title)}</span><span class="cm">${x.sub ? `<b class="sub-tag ${x.sub}">${MODE_NAMES[x.sub]}</b> ` : ''}${esc(mwShowName(x))}</span>${tagChips(x)}</span></button></li>`).join('')
  if (t.id !== MW.curId) { const firstArt = !MW.curId || first; MW.curId = t.id; artMorphTo(t, firstArt ? 0 : (MP.lastFade || 1.6)); const mm = document.querySelector('.mw-main'); mm.classList.remove('swap'); void mm.offsetWidth; mm.classList.add('swap') }
}
function mwProgress(inTrack) {
  const list = MP.list, t = list[MP.i]; if (!t) return
  MW.prog = inTrack / segLen(t)
  songScrub(inTrack)
  const cur = $('mw-progress').children[MP.i]
  if (cur) cur.firstElementChild.style.width = `${Math.max(0, Math.min(100, (inTrack / segLen(t)) * 100))}%`
  const before = list.slice(0, MP.i).reduce((a, x) => a + segLen(x), 0)
  $('mw-el').textContent = fmtTime(before + Math.max(0, Math.min(segLen(t), inTrack)))
}
function mwWake() {
  $('mixwin').classList.remove('calm')
  clearTimeout(MW.idle)
  MW.idle = setTimeout(() => { if (MW.open && $('mw-list-wrap').hidden && $('mw-pl-menu').hidden) $('mixwin').classList.add('calm') }, 7000)
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) $('mixwin').addEventListener(ev, mwWake, { passive: true })
$('mw-close').addEventListener('click', closeMixWindow)
$('mixwin').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); if (!$('mw-pl-menu').hidden) $('mw-pl-menu').hidden = true; else closeMixWindow() } })
$('mw-toggle').addEventListener('click', () => { if (!MP.playing) { mixPlay(0, MIX.tracks); return } $('mb-toggle').click(); renderMW() })
$('mw-prev').addEventListener('click', () => { if (MP.i > 0) mixPlay(MP.i - 1, MP.list) })
$('mw-next').addEventListener('click', () => mixNext())
$('mw-tracks').addEventListener('click', () => {
  const w = $('mw-list-wrap'); w.hidden = !w.hidden
  $('mw-tracks').setAttribute('aria-expanded', String(!w.hidden))
  if (!w.hidden) w.querySelector('.on')?.scrollIntoView({ block: 'center' })
})
$('mw-list').addEventListener('click', (e) => { const b = e.target.closest('[data-mwjump]'); if (b) mixPlay(Number(b.dataset.mwjump), MP.list.length ? MP.list : MIX.tracks) })
$('mix-bar').addEventListener('click', (e) => { if (!e.target.closest('button')) openMixWindow() })

// add the playing track to a playlist
function mwPlMenu() {
  const t = (MP.list.length ? MP.list : MIX.tracks)[MP.i] || MIX.tracks[0]; if (!t) return
  const m = $('mw-pl-menu')
  m.innerHTML = '' +
    `<p class="om-title">This track</p>` +
    `<button type="button" role="menuitem" data-mwnever="1">Never this style…</button>` +
    `<button type="button" role="menuitem" data-spotify="1">Add this track to Spotify</button>` +
    `<button type="button" role="menuitem" data-spotifymix="1">Save these tracks to Spotify</button>`
  m.hidden = false
  const r = $('mw-addpl').getBoundingClientRect()
  m.style.top = `${r.bottom + 8}px`; m.style.left = `${Math.max(12, Math.min(innerWidth - m.offsetWidth - 12, r.right - m.offsetWidth))}px`
  m.querySelector('button, input')?.focus()
}
$('mw-addpl').addEventListener('click', () => { if ($('mw-pl-menu').hidden) mwPlMenu(); else $('mw-pl-menu').hidden = true })
$('mw-pl-menu').addEventListener('click', (e) => {
  const cur = (MP.list.length ? MP.list : MIX.tracks)[MP.playing ? MP.i : 0]
  if (e.target.closest('[data-mwnever]')) { $('mw-pl-menu').hidden = true; if (cur) neverMenu(cur, $('mw-addpl')); return }
  if (e.target.closest('[data-mwsave]')) { $('mw-pl-menu').hidden = true; $('mw-save').click(); return }
  if (e.target.closest('[data-likethis]')) { $('mw-pl-menu').hidden = true; if (cur) likeThis(cur); return }
  if (e.target.closest('[data-spotify]')) { $('mw-pl-menu').hidden = true; if (cur) spotifyAdd([cur]); return }
  if (e.target.closest('[data-spotifymix]')) { $('mw-pl-menu').hidden = true; spotifyAdd((MP.list.length ? MP.list : MIX.tracks).slice(), MW.meta?.name || 'My mix'); return }
  const b = e.target.closest('[data-addpl]'); if (!b) return
  const t = (MP.list.length ? MP.list : MIX.tracks)[MP.i]; const p = MIX.saved[Number(b.dataset.addpl)]
  if (!t || !p) return
  if (p.tracks.some((x) => x.id === t.id)) toast(`Already in ${p.name}`)
  else if (isBlocked(t)) toast(`You said never: ${isBlocked(t).v}`)
  else { p.tracks.push({ ...t }); saveMix(); renderMix(); toast(`Added to ${p.name}`) }
  $('mw-pl-menu').hidden = true
})
$('mw-pl-menu').addEventListener('submit', (e) => {
  e.preventDefault()
  const t = (MP.list.length ? MP.list : MIX.tracks)[MP.i]; if (!t) return
  const name = $('pl-new-name').value.trim() || `Playlist · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
  MIX.saved.unshift({ id: Date.now(), name, artists: t.artists.slice(0, 3), genres: MIX.genres.slice(), tracks: [{ ...t }] })
  saveMix(); renderMix(); $('mw-pl-menu').hidden = true
  toast(`Made “${name}” with this track`)
})

// share and save
function mwCurrent() { const list = MP.list.length ? MP.list : MIX.tracks; return { id: Date.now(), name: MW.meta.name, artists: MW.meta.artists, genres: MW.meta.genres, tracks: list.slice() } }
$('mw-share').addEventListener('click', () => showMixSheet(mwCurrent()))
$('mw-save').addEventListener('click', () => {
  $('ws-name').value = MW.meta.name
  const probe = new File(['x'], 'x.png', { type: 'image/png' })
  $('ws-phone').hidden = !(navigator.canShare && navigator.canShare({ files: [probe] }))
  $('mwsave-dlg').showModal(); $('ws-name').select()
})
$('mwsave-dlg').addEventListener('close', async () => {
  const how = $('mwsave-dlg').returnValue
  if (how !== 'save' && how !== 'phone') return
  const name = $('ws-name').value.trim() || 'My Afterglowing mix'
  MW.meta.name = name; $('mw-name').textContent = name
  mkCurrent = { ...mwCurrent(), name }
  // keep it in Your mixes under this name too
  const ids = mkCurrent.tracks.map((t) => t.id).join('|')
  const same = MIX.saved.find((m) => m.tracks.map((t) => t.id).join('|') === ids)
  if (same) same.name = name; else MIX.saved.unshift({ ...mkCurrent })
  saveMix(); renderMix()
  await drawCover()
  const files = []
  if ($('ws-cover').checked && coverBlob) files.push(new File([coverBlob], fileName('png'), { type: 'image/png' }))
  if ($('ws-list').checked) {
    const lines = ['#EXTM3U', `#PLAYLIST:${name}`]
    for (const t of mkCurrent.tracks) { const ep = epOf(t); if (!ep) continue; lines.push(`#EXTINF:${Math.round(t.end - t.start)},${t.title}`, `#EXTVLCOPT:start-time=${Math.round(t.start)}`, `#EXTVLCOPT:stop-time=${Math.round(t.end)}`, ep.audio) }
    files.push(new File([lines.join('\n') + '\n'], fileName('m3u'), { type: 'audio/x-mpegurl' }))
  }
  if ($('ws-text').checked) {
    const txt = [`${name}`, `${mkCurrent.tracks.length} tracks · mixed on Afterglowing`, '', ...mkCurrent.tracks.map((t, i) => `${String(i + 1).padStart(2, '0')}. ${t.title}  (${mwShowName(t)})${trackTags(t).length ? `\n    #${trackTags(t).map((x) => x.label.replace(/\s+/g, '')).join(' #')}` : ''}`), '', mixUrl(name, mkCurrent.artists, mkCurrent.tracks, mkCurrent.genres)].join('\n')
    files.push(new File([txt + '\n'], fileName('txt'), { type: 'text/plain' }))
  }
  if (!files.length) return
  if (how === 'phone') {
    try { await navigator.share({ files, title: name }); return } catch (err) { if (err?.name === 'AbortError') return }
  }
  files.forEach((f, i) => setTimeout(() => download(f, f.name), i * 350))
  toast(`Saved “${name}” to your device`)
})

// ---------- Modern-art compositions with a morphing, trippy dissolve ----------
// Each track gets a Bauhaus / Kandinsky-style composition (circles, rings, half
// discs, bars, arcs, triangles, lines) in its show's colours, pulsing with the
// beat. When the mix moves on, shapes morph into the next composition while the
// canvas swirls, mirrors into a kaleidoscope, slices and shifts hue, then settles.
const ART = { c: $('mw-art'), g: null, raf: 0, from: null, to: null, t0: 0, dur: 0, k: 0, h: 0, w: 0, h2: 0 }
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
function hexRgb(h) { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] }
function rotHue([r, g, b], deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  const m = [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]
  return [r * m[0] + g * m[1] + b * m[2], r * m[3] + g * m[4] + b * m[5], r * m[6] + g * m[7] + b * m[8]].map((v) => Math.max(0, Math.min(255, v)))
}
const lerp = (a, b, x) => a + (b - a) * x
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
// Five progressive scenes, picked per track: aurora ribbons, a tunnel of rings,
// a breathing mandala, a flow field of light and a sunrise horizon. Each one
// builds as the track goes on (more layers, faster motion, brighter light) and
// pushes on every kick.
const STYLES = ['ribbons', 'tunnel', 'bloom', 'flow', 'horizon']
const PALETTES = [
  ['#ff7a59', '#ffb36b', '#ffd29a', '#6b4cff', '#160d2e'], // sunrise
  ['#00c2d1', '#3a86ff', '#8338ec', '#ff006e', '#050816'], // deep ocean
  ['#2de2a6', '#00b3ff', '#a066ff', '#f9f871', '#04101a'], // aurora
  ['#ff3d68', '#ff9a3c', '#ffd166', '#7b2cbf', '#12060f'], // ember
  ['#ff6fb5', '#b388ff', '#5ad1ff', '#ffe29a', '#0d0a1f'], // dusk
  ['#7cffcb', '#4facfe', '#f093fb', '#ffffff', '#07121c'], // ice
]
const rgbStr = (c, a = 1) => `rgba(${c.map((v) => Math.round(v)).join(',')},${a})`
function compFor(t) {
  const R = rng(hashNum(t.id))
  const style = STYLES[hashNum(t.id + 's') % STYLES.length]
  const P = PALETTES[hashNum(t.id + 'p') % PALETTES.length].map(hexRgb)
  const show = hexRgb(t.ext ? '#e2523a' : (showsById.get(t.show)?.color || '#b9a6f2'))
  const pal = [show, P[0], P[1], P[2], P[3]]
  const c = { style, pal, bg: P[4], R, dir: R() < 0.5 ? 1 : -1, sym: 6 + Math.floor(R() * 7), sides: [0, 4, 6, 3][Math.floor(R() * 4)], seed: R() * 100 }
  c.ribbons = Array.from({ length: 7 }, (_, i) => ({ y: 0.2 + R() * 0.55, amp: 0.05 + R() * 0.12, f: 1.5 + R() * 3.5, sp: (0.2 + R() * 0.5) * c.dir, th: 0.02 + R() * 0.07, col: pal[i % pal.length], ph: R() * 6.28 }))
  c.ridges = Array.from({ length: 4 }, (_, i) => ({ h: 0.12 + i * 0.07, seed: R() * 100, sp: 0.01 + i * 0.012 }))
  c.parts = Array.from({ length: 420 }, () => ({ x: R(), y: R(), life: R(), col: pal[Math.floor(R() * pal.length)] }))
  return c
}
function drawScene(g, C, W, H, time, k, h, prog, alpha) {
  if (alpha <= 0.01) return
  const M = Math.min(W, H), cx = W / 2, cy = H * 0.42
  const build = 0.35 + 0.65 * prog // the scene grows through the track
  g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = 'lighter'
  switch (C.style) {
    case 'ribbons': {
      const n = 3 + Math.round(build * 4)
      for (let r = 0; r < n; r++) {
        const R = C.ribbons[r]
        const grad = g.createLinearGradient(0, 0, W, 0)
        grad.addColorStop(0, rgbStr(R.col, 0)); grad.addColorStop(0.5, rgbStr(R.col, 0.22 + h * 0.12 + k * 0.08)); grad.addColorStop(1, rgbStr(R.col, 0))
        g.fillStyle = grad; g.beginPath()
        const yAt = (x) => R.y * H + Math.sin((x / W) * R.f * 6.28 + time * R.sp + R.ph) * R.amp * H * (1 + k * 0.5) + Math.sin((x / W) * R.f * 2.3 - time * R.sp * 1.3 + R.ph * 2) * R.amp * 0.45 * H
        const th = R.th * H * (1.2 + build * 1.2 + k * 0.5)
        for (let x = 0; x <= W + 1; x += W / 64) g.lineTo(x, yAt(x))
        for (let x = W; x >= -1; x -= W / 64) g.lineTo(x, yAt(x) + th * (0.55 + 0.45 * Math.sin((x / W) * 3.1 + time * 0.4 + R.ph)))
        g.closePath(); g.fill()
      }
      break
    }
    case 'tunnel': {
      const n = 14 + Math.round(build * 12), speed = 0.06 + build * 0.1 + k * 0.04
      g.lineCap = 'round'; g.lineJoin = 'round'
      for (let i = 0; i < n; i++) {
        const z = ((i / n) + time * speed) % 1, zz = z * z
        const r = zz * M * 0.95 * (1 + k * 0.08)
        g.strokeStyle = rgbStr(C.pal[i % C.pal.length], Math.min(1, z * 1.4) * 0.8)
        g.lineWidth = 1 + zz * M * 0.012 * (1 + h)
        g.beginPath()
        const rot = time * 0.25 * C.dir + i * 0.18
        if (!C.sides) g.arc(cx, cy, r, 0, Math.PI * 2)
        else for (let s = 0; s <= C.sides; s++) { const a = rot + (s / C.sides) * Math.PI * 2; g[s ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r) }
        g.stroke()
      }
      break
    }
    case 'bloom': {
      const layers = 3 + Math.round(build * 3), sym = C.sym
      for (let l = 0; l < layers; l++) {
        const rr = M * (0.07 + l * 0.065) * (1 + 0.08 * Math.sin(time * 0.6 + l) + k * 0.1)
        g.fillStyle = rgbStr(C.pal[l % C.pal.length], (0.09 + h * 0.06) / (1 + l * 0.25))
        g.strokeStyle = rgbStr(C.pal[(l + 2) % C.pal.length], 0.4)
        g.lineWidth = 1 + l * 0.4
        for (let s = 0; s < sym; s++) {
          const a = (s / sym) * Math.PI * 2 + time * 0.08 * (l % 2 ? 1 : -1) * C.dir
          g.save(); g.translate(cx, cy); g.rotate(a)
          g.beginPath(); g.ellipse(rr, 0, rr * 0.9, rr * (0.22 + 0.12 * Math.sin(time + l)), 0, 0, Math.PI * 2); g.fill(); g.stroke()
          g.restore()
        }
      }
      const glow = g.createRadialGradient(cx, cy, 0, cx, cy, M * 0.22 * (1 + k * 0.4))
      glow.addColorStop(0, rgbStr([255, 250, 240], 0.12 + k * 0.25)); glow.addColorStop(1, rgbStr([255, 250, 240], 0))
      g.fillStyle = glow; g.fillRect(0, 0, W, H)
      break
    }
    case 'flow': {
      const n = Math.round(C.parts.length * (0.4 + build * 0.6)), sp = (0.0025 + k * 0.005) * (0.7 + build * 0.6)
      g.lineWidth = Math.max(1.4, M * 0.006); g.lineCap = 'round'
      for (let i = 0; i < n; i++) {
        const p = C.parts[i]
        const a = Math.sin(p.x * 3.1 + C.seed + time * 0.23) * 2.2 + Math.cos(p.y * 2.7 - time * 0.17 + C.seed) * 2.2 + Math.sin((p.x + p.y) * 6 + time * 0.4)
        const nx = p.x + Math.cos(a) * sp * (H / W), ny = p.y + Math.sin(a) * sp
        g.strokeStyle = rgbStr(p.col, 0.6 + h * 0.4)
        g.beginPath(); g.moveTo(p.x * W, p.y * H); g.lineTo(nx * W, ny * H); g.stroke()
        p.x = nx; p.y = ny; p.life -= 0.012
        if (p.life <= 0 || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) { p.x = C.R(); p.y = C.R(); p.life = 1 }
      }
      break
    }
    case 'horizon': {
      g.globalCompositeOperation = 'source-over'
      const sky = g.createLinearGradient(0, 0, 0, H * 0.62)
      sky.addColorStop(0, rgbStr(C.bg)); sky.addColorStop(0.7, rgbStr(C.pal[4], 0.55)); sky.addColorStop(1, rgbStr(C.pal[1], 0.85))
      g.fillStyle = sky; g.fillRect(0, 0, W, H * 0.62)
      // the sun rises as the track builds, sliced by moving bars
      const sr = M * (0.2 + k * 0.02), sy = H * (0.66 - build * 0.2)
      const sun = g.createLinearGradient(0, sy - sr, 0, sy + sr)
      sun.addColorStop(0, rgbStr(C.pal[3])); sun.addColorStop(1, rgbStr(C.pal[1]))
      g.save(); g.beginPath(); g.arc(cx, sy, sr, 0, Math.PI * 2); g.clip()
      g.fillStyle = sun; g.fillRect(cx - sr, sy - sr, sr * 2, sr * 2)
      g.fillStyle = rgbStr(C.bg, 0.9)
      for (let b = 0; b < 7; b++) { const f = (b / 7 + time * 0.04) % 1; g.fillRect(cx - sr, sy + f * sr, sr * 2, f * sr * 0.09 + 1) }
      g.restore()
      g.globalCompositeOperation = 'lighter'
      const halo = g.createRadialGradient(cx, sy, sr * 0.8, cx, sy, sr * 2.6)
      halo.addColorStop(0, rgbStr(C.pal[1], 0.25 + k * 0.3)); halo.addColorStop(1, rgbStr(C.pal[1], 0))
      g.fillStyle = halo; g.fillRect(0, 0, W, H)
      g.globalCompositeOperation = 'source-over'
      // ridges drifting at different speeds
      C.ridges.forEach((rg, i) => {
        const base = H * (0.62 + i * 0.07)
        g.fillStyle = rgbStr(C.pal[i % 2 ? 4 : 0].map((v, j) => lerp(v, C.bg[j], 0.55 + i * 0.1)))
        g.beginPath(); g.moveTo(0, H)
        for (let x = 0; x <= W + 1; x += W / 40) { const u = x / W + time * rg.sp * C.dir; g.lineTo(x, base - (Math.sin(u * 7 + rg.seed) * 0.5 + Math.sin(u * 17 + rg.seed * 2) * 0.25 + 0.6) * rg.h * H * 0.5) }
        g.lineTo(W, H); g.closePath(); g.fill()
      })
      // light on the water
      g.globalCompositeOperation = 'lighter'
      for (let l = 0; l < 10; l++) { const y = H * 0.9 + l * H * 0.012, w = sr * 2 * (1 - l * 0.07); g.fillStyle = rgbStr(C.pal[1], 0.12 + h * 0.1); g.fillRect(cx - w / 2, y, w, 2) }
      break
    }
  }
  g.restore()
}
function artMorphTo(track, secs) {
  const next = compFor(track)
  if (!ART.to || secs <= 0) { ART.from = null; ART.to = next; ART.dur = 0; return }
  ART.from = ART.to; ART.to = next; ART.t0 = performance.now(); ART.dur = Math.max(1.2, Math.min(16, secs)) * 1000
}
function mwBeat() {
  const el = MP.decks[MP.d]; const t = MP.list[MP.i]
  if (!MP.playing || MP.paused || !t || el.paused) return [0, 0]
  const ep = !t.ext && episodes.find((e) => e.id === t.ep)
  const b = ep && beatCache.get(ep.id)
  if (ep && ep.beats && !b) beatBytes(ep)
  if (b) { const v = b[Math.floor(el.currentTime * VIZ_FPS)] || 0; return [(v >> 4) / 15, (v & 15) / 15] }
  const bpm = t.bed?.bpm || mixTempo(); const ph = (el.currentTime * bpm / 60) % 1
  return [Math.pow(1 - ph, 5) * 0.8, 0.3 + 0.2 * Math.sin(el.currentTime * 7)]
}
function artFrame(ts) {
  ART.raf = 0
  if (!MW.open || document.hidden) return
  const c = ART.c, g = ART.g || (ART.g = c.getContext('2d'))
  const W = Math.round(c.clientWidth * Math.min(1.5, devicePixelRatio || 1)), H = Math.round(c.clientHeight * Math.min(1.5, devicePixelRatio || 1))
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
  const [kick, hi] = mwBeat()
  ART.k = kick > ART.k ? kick : ART.k * 0.86; ART.h = hi > ART.h ? hi : ART.h * 0.8
  const time = ts / 1000
  let x = 1
  if (ART.from && ART.dur) { x = Math.min(1, (ts - ART.t0) / ART.dur); if (x >= 1) ART.from = null }
  const e = ease(x), s = ART.from ? Math.sin(Math.PI * x) : 0 // s = how deep into the trip we are
  const A = ART.from || ART.to, B = ART.to
  const prog = Math.max(0, Math.min(1, MW.prog || 0))
  // background with a light trail, so motion leaves soft streaks
  const bg = A.bg.map((v, i) => lerp(v, B.bg[i], e))
  g.globalCompositeOperation = 'source-over'; g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = (A.style === 'horizon' || B.style === 'horizon') ? 1 : 0.24 + ART.k * 0.1
  g.fillStyle = rgbStr(bg); g.fillRect(0, 0, W, H); g.globalAlpha = 1
  g.save()
  if (s > 0) { g.translate(W / 2, H / 2); g.rotate(s * 0.9 * B.dir); g.scale(1 + s * 0.3, 1 + s * 0.3); g.translate(-W / 2, -H / 2) }
  if (ART.from) drawScene(g, A, W, H, time, ART.k, ART.h, prog, 1 - e)
  drawScene(g, B, W, H, time, ART.k, ART.h, ART.from ? 0 : prog, ART.from ? e : 1)
  g.restore()
  if (s > 0.02) {
    // kaleidoscope: mirrored, rotated copies of the frame blended by difference
    g.save(); g.globalCompositeOperation = 'difference'; g.globalAlpha = 0.55 * s
    for (let k = 1; k <= 3; k++) { g.setTransform(1, 0, 0, 1, 0, 0); g.translate(W / 2, H / 2); g.rotate((k * Math.PI * 2) / 3 + time * 0.3); g.scale(k % 2 ? -1 : 1, 1); g.drawImage(c, -W / 2, -H / 2, W, H) }
    g.restore()
    // horizontal slice displacement
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0)
    const slices = 14, sh = H / slices
    for (let i = 0; i < slices; i++) { const off = Math.sin(i * 1.7 + time * 9) * s * W * 0.06; if (Math.abs(off) > 1) g.drawImage(c, 0, i * sh, W, sh, off, i * sh, W, sh) }
    g.restore()
  }
  c.style.filter = NV.active ? 'grayscale(1) contrast(1.7) brightness(.92)' : s > 0.02 ? `hue-rotate(${Math.round(s * 160)}deg) saturate(${(1 + s * 0.8).toFixed(2)})` : ''
  $('mixwin').classList.remove('light-art')
  ART.raf = requestAnimationFrame(artFrame)
}
function artStart() { if (!ART.raf) ART.raf = requestAnimationFrame(artFrame) }
function artStop() { if (ART.raf) cancelAnimationFrame(ART.raf); ART.raf = 0 }
document.addEventListener('visibilitychange', () => { if (!document.hidden && MW.open) artStart() })

// ---------- New Wave: film moments and a 60s Paris cinema look at each transition ----------
// Only films that are public domain in Europe and the US (every author died more
// than 70 years ago), streamed from the Internet Archive, muted and credited.
const FILMS = [
  { id: 'Levoyagedanslalune', file: 'Le_voyage_dans_la_lune_A_trip_to_the_moon__Georges_Mlis_1902_512kb.mp4', credit: 'Le Voyage dans la Lune — Georges Méliès, 1902 · Internet Archive, CC BY-NC-SA copy' },
  { id: 'FilmsLumiere1', file: 'Films Lumiere 1.mp4', credit: 'Films Lumière — Louis & Auguste Lumière, 1895–1897 · public domain, Internet Archive' },
  { id: 'FilmsLumiere2', file: 'Films Lumiere 2.mp4', credit: 'Films Lumière — Louis & Auguste Lumière, 1895–1897 · public domain, Internet Archive' },
]
const NV = { on: false, active: false, timers: [], film: null }
const nvLater = (fn, ms) => NV.timers.push(setTimeout(fn, ms))
function nouvelleStop() {
  NV.timers.forEach(clearTimeout); NV.timers = []; NV.active = false
  const v = $('mw-film'); v.classList.remove('show'); try { v.pause() } catch { /* none */ }
  $('mixwin').classList.remove('nouvelle', 'cut'); $('mw-card').classList.remove('show'); $('mw-credit').classList.remove('show')
}
function nouvelle(track, secs) {
  nouvelleStop()
  NV.active = true
  const win = $('mixwin'); win.classList.add('nouvelle')
  // jump cuts
  ;[0, 280, 620].forEach((ms) => { nvLater(() => win.classList.add('cut'), ms); nvLater(() => win.classList.remove('cut'), ms + 90) })
  // title card: the next track, Godard-style colours
  const words = track.title.replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s*\(.*?\)\s*/g, ' ').trim().split(/\s+/).slice(0, 8)
  const cols = ['#e2382c', '#f3ece0', '#2f5bd3']
  $('mw-card').innerHTML = `<span>${words.map((w, i) => `<b style="color:${cols[i % 3]}">${esc(w.toUpperCase())}</b>`).join(' ')}</span>`
  nvLater(() => $('mw-card').classList.add('show'), 700)
  nvLater(() => $('mw-card').classList.remove('show'), 2300)
  // a moment from a public-domain film, dissolved into the art
  const f = FILMS[hashNum(track.id) % FILMS.length]
  const v = $('mw-film'), url = `https://archive.org/download/${f.id}/${encodeURIComponent(f.file)}`
  const start = () => {
    const d = Number.isFinite(v.duration) ? v.duration : 300
    try { v.currentTime = d * (0.05 + (hashNum(track.id + 'f') % 850) / 1000) } catch { /* not seekable yet */ }
    v.play().then(() => { v.classList.add('show'); $('mw-credit').textContent = f.credit; $('mw-credit').classList.add('show') }).catch(() => {})
  }
  if (NV.film !== url) { NV.film = url; v.src = url; v.preload = 'metadata'; v.addEventListener('loadedmetadata', start, { once: true }) } else start()
  const hold = Math.max(5, Math.min(14, secs + 4)) * 1000
  nvLater(() => { v.classList.remove('show'); $('mw-credit').classList.remove('show') }, hold)
  nvLater(() => { try { v.pause() } catch { /* none */ } NV.active = false; win.classList.remove('nouvelle') }, hold + 1200)
}
function setNouvelle(on) {
  NV.on = on; store.write('nouvelle', on)
  $('mw-nouvelle').setAttribute('aria-checked', String(on))
  if (!on) nouvelleStop()
  else if (MW.open) { const t = MP.list[MP.i]; if (t) nouvelle(t, 3) }
}
$('mw-nouvelle').addEventListener('click', () => { setNouvelle(!NV.on); toast(NV.on ? 'New Wave on: film moments and a 60s cinema look at every transition' : 'New Wave off') })
$('mw-nouvelle').setAttribute('aria-checked', String(NV.on))

// ---------- Power and Chill: sub harder or calmer tracks into what's coming up ----------
// Power picks the hardest-driving tracks (strongest kicks, fastest tempo) with quick 4 s blends;
// Chill picks the softest, slowest ones with long 16 s blends to cool down. Turning a mode off,
// or switching to the other, takes its unplayed tracks back out.
const MODE = { on: null, busy: false }
const MODE_NAMES = { power: 'Power', cruise: 'Cruise', chill: 'Chill' }
const MODE_N = 3
function modeClear(kind) {
  const list = MP.list
  for (let n = list.length - 1; n > MP.i; n--) if (list[n].sub && (!kind || list[n].sub === kind)) list.splice(n, 1)
}
async function modePicks(kind) {
  const list = MP.list
  const seen = new Set(list.map(songKey)), ids = new Set(list.map((t) => t.id))
  const pool = allTracks().filter((t) => epOf(t)?.beats && !isBlocked(t) && !t.moment && !/^(?:track|id)\s*\d*$/i.test(t.title.trim()) && t.title.length > 6 && !ids.has(t.id) && !seen.has(songKey(t)))
  // tracks from episodes with beat maps only — they're the ones whose energy we actually know
  const cand = pool.sort((a, b) => hashNum(a.id + kind) - hashNum(b.id + kind)).slice(0, 360)
  await Promise.all(cand.map(features))
  const score = (t) => {
    const f = MIX.feats.get(t.id); if (!f) return null
    const bpm = f.bpm || 128
    const s = kind === 'power' ? f.energy * 3 + Math.max(0, bpm - 126) / 10 : kind === 'chill' ? (0.6 - f.energy) * 3 + Math.max(0, 128 - bpm) / 10
      : 1.5 - Math.abs(f.energy - 0.168) * 40 - Math.abs(bpm - 128) / 8 // cruise: steady middle energy, ~128 BPM
    return s + genreScore(t) * 0.25 - (t.approx ? 0.2 : 0)
  }
  const ranked = cand.map((t) => [score(t), t]).filter((x) => x[0] != null).sort((a, b) => b[0] - a[0])
  const out = [], eps = new Set()
  for (const [, t] of ranked) { if (eps.has(t.ep) || seen.has(songKey(t))) continue; eps.add(t.ep); seen.add(songKey(t)); out.push(t); if (out.length >= MODE_N) break }
  return out
}
function modeButtons() {
  $('mw-power').setAttribute('aria-pressed', String(MODE.on === 'power'))
  $('mw-chill').setAttribute('aria-pressed', String(MODE.on === 'chill'))
  $('mixwin').classList.toggle('mode-power', MODE.on === 'power')
  $('mixwin').classList.toggle('mode-chill', MODE.on === 'chill')
  $('mw-cruise').setAttribute('aria-pressed', String(MODE.on === 'cruise'))
  $('mixwin').classList.toggle('mode-cruise', MODE.on === 'cruise')
}
// Switch the energy: keep the track that's playing, replace everything after it
// with tracks from that mode's library (the next blend goes straight into it).
async function setMode(kind) {
  if (!MP.playing || !MP.list.length || !MODE.on) { playMode(kind); return }
  if (MODE.on === kind) { toast(`${MODE_NAMES[kind]} is already on`); return }
  MODE.on = kind; modeButtons(); modeCards()
  if (MW.meta) MW.meta.name = MODE_NAMES[kind]
  MP.list.splice(MP.i + 1)
  MP.list.push(...modeQueue(kind, null, MP.list))
  PRO.planFor = ''; PRO.plan = null
  renderMW()
  toast(`${MODE_NAMES[kind]} — blending into it next`)
}
$('mw-power').addEventListener('click', () => setMode('power'))
$('mw-chill').addEventListener('click', () => setMode('chill'))
$('mw-cruise').addEventListener('click', () => setMode('cruise'))

// ---------- Tags for every track in your mixes ----------
// Worked out from the track itself: its genre (title, label words and the show,
// then its tempo), its energy and tempo from the beat map, its mood words, which
// version it is, and its record label.
const KEYTAG = new Map()
const SHOW_GENRE = { asot: 'trance', fsoe: 'trance', vonyc: 'trance', 'pure-trance': 'trance', gdjb: 'trance', abgt: 'progressive', resonation: 'progressive', phalanx: 'uplifting', 'craig-connelly': 'uplifting', 'deep-devotions': 'progressive' }
const MOODS = [
  ['Uplifting', /uplifting|euphori|anthem|sunrise|higher|rise\b|heaven|soar/i],
  ['Dark', /\bdark|night|shadow|black|void|abyss|underworld|midnight/i],
  ['Emotional', /emotion|tears|heart|love|memor|forever|lost|alone|home\b|goodbye/i],
  ['Dreamy', /dream|cloud|float|ocean|sky|stars?\b|horizon|aurora|lunar|moon/i],
  ['Vocal', /\b(?:feat\.?|ft\.?|vocal|with)\b/i],
]
function trackTags(t) {
  const out = []
  const f = MIX.feats?.get(t.id)
  const text = `${t.title} ${t.label || ''}`
  // genre
  if (t.ext?.genre) out.push({ k: 'genre', label: t.ext.genre })
  else {
    const order = ['uplifting', 'psytrance', 'melodic-techno', 'tech-house', 'deep-house', 'progressive', 'techno', 'trance', 'breaks']
    let g = order.map((id) => GENRES.find((x) => x.id === id)).find((x) => x && x.kw.test(text))
    if (!g && f?.bpm) g = GENRES.find((x) => x.id === (f.bpm < 118 ? 'chill' : f.bpm <= 127 ? 'progressive' : f.bpm <= 135 ? 'trance' : 'uplifting'))
    if (!g) g = GENRES.find((x) => x.id === SHOW_GENRE[t.show])
    if (g) out.push({ k: 'genre', label: g.name })
  }
  // energy (thresholds from the spread of beat maps across all the shows)
  if (f) out.push({ k: 'energy', label: f.energy >= 0.19 ? 'Peak time' : f.energy >= 0.171 ? 'Driving' : f.energy >= 0.152 ? 'Groove' : 'Mellow' })
  if (f?.bpm) out.push({ k: 'tempo', label: f.bpm >= 136 ? 'Fast' : f.bpm >= 128 ? 'Club tempo' : 'Laid back' })
  // mood words, at most two
  MOODS.filter(([, re]) => re.test(t.title)).slice(0, 2).forEach(([m]) => out.push({ k: 'mood', label: m }))
  // version
  const v = /intro edit/i.test(t.title) ? 'Intro edit' : /\bdub\b/i.test(t.title) ? 'Dub' : /extended/i.test(t.title) ? 'Extended' : /remix|rework|\brmx\b/i.test(t.title) ? 'Remix' : /\b(?:original|club) mix\b/i.test(t.title) ? 'Original mix' : ''
  if (v) out.push({ k: 'version', label: v })
  if (t.label) out.push({ k: 'label', label: t.label.trim() })
  if (t.sub) out.push({ k: t.sub, label: MODE_NAMES[t.sub] })
  if (t.bridge) out.push({ k: 'bridge', label: 'Bridge' })
  const ki = PRO.info.get(t.id); if (ki && ki.then) ki.then((v) => { if (v?.key) KEYTAG.set(t.id, v.key.camelot) })
  if (KEYTAG.has(t.id)) out.push({ k: 'key', label: KEYTAG.get(t.id) })
  return out
}
function tagChips(t) {
  const tags = trackTags(t).filter((x) => !MODE_NAMES[x.k])
  return tags.length ? `<span class="tags">${tags.map((x) => `<span class="tag t-${x.k}">${esc(x.label)}</span>`).join('')}</span>` : ''
}
function mixTopTags(list, n = 3) {
  const c = new Map()
  for (const t of list) for (const x of trackTags(t)) if (x.k === 'genre' || x.k === 'mood' || x.k === 'energy') c.set(x.label, (c.get(x.label) || 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).filter(([, k]) => k > 1 || list.length < 3).map(([l]) => l)
}

// ---------- Never this style: a rule that keeps tracks like this out of every mix ----------
// The rule is the track's genre, an artist on it, or its label. Mixes, Power,
// Cruise and Chill, "More like these", "Keep this vibe going" and Add to playlist
// all skip anything that matches. Unblock from the list under Mix Me Up.
const NEVER = { rules: store.read('never', []), t: null }
function isBlocked(t) {
  if (!NEVER.rules.length || !t) return null
  const genre = (trackTags(t).find((x) => x.k === 'genre')?.label || '').toLowerCase()
  const arts = (t.artists || []).map((a) => a.toLowerCase()), label = (t.label || '').trim().toLowerCase()
  return NEVER.rules.find((r) => { const v = r.v.toLowerCase(); return r.k === 'genre' ? v === genre : r.k === 'artist' ? arts.includes(v) : r.k === 'label' ? v === label : false }) || null
}
function neverMenu(t, anchor) {
  NEVER.t = t
  const m = $(anchor.closest('#mixwin') ? 'mw-pl-menu' : 'never-menu')
  const genre = trackTags(t).find((x) => x.k === 'genre')?.label
  const opts = [genre && ['genre', genre, `This genre: ${genre}`], ...(t.artists || []).slice(0, 3).map((a) => ['artist', a, `This artist: ${a}`]), t.label && ['label', t.label.trim(), `This label: ${t.label.trim()}`]].filter(Boolean)
  m.innerHTML = `<p class="om-title">Never add tracks like this again</p>` + opts.map(([k, v, l]) => `<button type="button" role="menuitem" data-neverk="${k}" data-neverv="${esc(v)}">${esc(l)}</button>`).join('') +
    `<p class="om-note">Removes what’s coming up that matches and keeps it out of every mix and playlist from now on.</p>`
  m.hidden = false
  const r = anchor.getBoundingClientRect()
  m.style.top = `${Math.min(innerHeight - m.offsetHeight - 12, r.bottom + 8)}px`; m.style.left = `${Math.max(12, Math.min(innerWidth - m.offsetWidth - 12, r.right - m.offsetWidth))}px`
  m.querySelector('button')?.focus()
}
function addNever(k, v) {
  if (!NEVER.rules.some((r) => r.k === k && r.v.toLowerCase() === v.toLowerCase())) NEVER.rules.push({ k, v })
  store.write('never', NEVER.rules)
  // take matching tracks out of the mix and out of what's coming up
  const live = MP.playing && MP.list.length
  const cur = live ? MP.list[MP.i] : null
  let gone = 0
  for (let n = MIX.tracks.length - 1; n >= 0; n--) { const t = MIX.tracks[n]; if (t !== cur && isBlocked(t)) { MIX.tracks.splice(n, 1); gone++ } }
  if (live && MP.list !== MIX.tracks) for (let n = MP.list.length - 1; n > MP.i; n--) if (isBlocked(MP.list[n])) { MP.list.splice(n, 1); gone++ }
  if (live && MP.list === MIX.tracks) MP.i = Math.max(0, MIX.tracks.indexOf(cur))
  saveMix(); renderMix()
  if (MW.open) renderMW()
  toast(`Never again: ${v}${gone ? ` · ${gone} removed` : ''}${cur && isBlocked(cur) ? ' · skipping this one' : ''}`)
  if (cur && isBlocked(cur)) setTimeout(() => mixNext(), 600)
}
function renderNever() {
  const el = $('never-list'); if (!el) return
  el.hidden = !NEVER.rules.length
  el.innerHTML = NEVER.rules.length ? `<span class="cm">Never:</span> ${NEVER.rules.map((r, n) => `<button type="button" class="never-chip" data-unnever="${n}" aria-label="Allow ${esc(r.v)} again">${esc(r.v)} <span aria-hidden="true">×</span></button>`).join('')}` : ''
}
$('never-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-unnever]'); if (!b) return
  const [r] = NEVER.rules.splice(Number(b.dataset.unnever), 1); store.write('never', NEVER.rules); renderNever(); toast(`${r.v} is allowed again`)
})
$('mw-never').addEventListener('click', (e) => {
  const m = $('mw-pl-menu'); if (!m.hidden && m.querySelector('[data-neverk]')) { m.hidden = true; return }
  const t = (MP.list.length ? MP.list : MIX.tracks)[MP.playing ? MP.i : 0]; if (t) neverMenu(t, e.currentTarget)
})
$('mix-list').addEventListener('click', (e) => { const b = e.target.closest('[data-never]'); if (b) neverMenu(MIX.tracks[Number(b.dataset.never)], b) })
for (const id of ['never-menu', 'mw-pl-menu']) $(id).addEventListener('click', (e) => {
  const b = e.target.closest('[data-neverk]'); if (!b) return
  e.currentTarget.hidden = true; addNever(b.dataset.neverk, b.dataset.neverv)
})
document.addEventListener('pointerdown', (e) => { const m = $('never-menu'); if (!m.hidden && !m.contains(e.target) && !e.target.closest('[data-never]')) m.hidden = true })
renderNever()

// ---------- Voice: say "power", "cruise" or "chill" (works through AirPods or EarPods mics) ----------
// Tap Voice and speak one command. Safari on iPhone (iOS 14.5+) and Chrome support it.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition
const VOICE = { rec: null, on: false, t: 0, hands: false, paused: false }
async function setModeTo(kind) { await setMode(kind) }
function voiceCommand(said) {
  if (VOICE.route && VOICE.route(said)) return
  const t = said.toLowerCase()
  const heard = $('voice-heard'); heard.textContent = `“${said.trim()}”`; heard.hidden = false; clearTimeout(VOICE.t); VOICE.t = setTimeout(() => { heard.hidden = true }, 2600)
  if (/\b(power|harder|hard|pump|energy|turn it up|go big)\b/.test(t)) return setModeTo('power')
  if (/\b(cruise|cruising|crews|middle|medium|steady|in between|between|groove)\b/.test(t)) return setModeTo('cruise')
  if (/\b(chill|chilled|cool|calm|relax|slow|down)\b/.test(t)) return setModeTo('chill')
  if (/\b(next|skip)\b/.test(t)) return mixNext()
  if (/\b(back|previous|last one)\b/.test(t)) return mixPlay(Math.max(0, MP.i - 1), MP.list)
  if (/\b(pause|stop|hold)\b/.test(t)) { if (MP.playing && !MP.paused) $('mw-toggle').click(); return }
  if (/\b(play|resume|go)\b/.test(t)) { if (!MP.playing || MP.paused) $('mw-toggle').click(); return }
}
// Hands-free: tap the mic once and it keeps listening (through AirPods when they're
// connected) for "power", "cruise" or "chill" until you tap it again.
function voiceUi() {
  $('mw-voice').setAttribute('aria-pressed', String(VOICE.hands)); $('mw-voice').classList.toggle('hands', VOICE.hands)
  $('mixwin').classList.toggle('listening', VOICE.hands)
}
function voiceStart() {
  const r = new SR(); VOICE.rec = r
  r.lang = navigator.language || 'en-US'; r.continuous = true; r.interimResults = false; r.maxAlternatives = 3
  r.onresult = (e) => { const res = e.results[e.results.length - 1]; if (!res.isFinal && res.isFinal !== undefined) return; const alts = [...res].map((a) => a.transcript); voiceCommand(alts.find((a) => /power|cruise|crews|chill|cool|calm|next|skip|pause|play|back/i.test(a)) || alts[0]) }
  r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { VOICE.hands = false; voiceUi(); toast('Allow the microphone (and Siri & Dictation on iPhone) to use voice') } }
  r.onend = () => {
    if (!VOICE.hands) return
    // keep listening while the player is open and the screen is on
    if (document.hidden || (!MW.open && !LINK.code)) { VOICE.paused = true; return }
    setTimeout(() => { if (VOICE.hands) try { voiceStart() } catch { VOICE.hands = false; voiceUi(); toast('Tap the mic to listen again') } }, 250)
  }
  r.start()
}
function voiceListen() {
  if (!SR) { toast('Voice needs Safari on iPhone (iOS 14.5 or later) or Chrome'); return }
  if (VOICE.hands) { VOICE.hands = false; voiceUi(); try { VOICE.rec?.stop() } catch { /* stopped */ } toast('Voice off'); return }
  VOICE.hands = true; voiceUi()
  try { voiceStart(); toast('Listening — say “power”, “cruise” or “chill”') } catch { VOICE.hands = false; voiceUi(); toast('Voice is busy — try again in a second') }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && VOICE.hands && VOICE.paused && MW.open) { VOICE.paused = false; try { voiceStart() } catch { /* needs a tap */ } } })
$('mw-voice').addEventListener('click', voiceListen)
if (!SR) $('mw-voice').title = 'Voice needs Safari on iPhone (iOS 14.5+) or Chrome'

// ---------- Song scrubber: big, draggable, and on the lock screen too ----------
// One bar for the song that's playing: elapsed on the left, time left on the
// right, a thick bar with a large handle to drag or tap anywhere on. The same
// position goes to the iPhone lock screen, Control Center and AirPods controls,
// so you can scrub or jump 15 s without unlocking the phone on a run.
const SCRUB = { drag: false }
const songLen = (t) => Math.max(1, t.end - t.start)
function songScrub(inTrack, preview) {
  const t = MP.list[MP.i]; if (!t) return
  if (SCRUB.drag && preview == null) return
  const len = songLen(t), at = Math.max(0, Math.min(len, preview ?? inTrack)), pct = (at / len) * 100
  $('mw-s-fill').style.width = `${pct}%`; $('mw-s-thumb').style.left = `${pct}%`
  $('mw-s-el').textContent = fmtTime(at); $('mw-s-left').textContent = `−${fmtTime(len - at)}`
  const sc = $('mw-scrub'); sc.setAttribute('aria-valuemax', String(Math.round(len))); sc.setAttribute('aria-valuenow', String(Math.round(at))); sc.setAttribute('aria-valuetext', `${fmtTime(at)} of ${fmtTime(len)}`)
}
function seekInTrack(sec) {
  const t = MP.list[MP.i], a = MP.decks[MP.d]; if (!t || !MP.playing) return
  // keep a little room before the end so the next blend still happens
  const room = (MP.canFade ? xfOf(t) : 0) + 1.5
  const to = Math.max(0, Math.min(songLen(t) - room, sec))
  try { a.currentTime = t.start + to } catch { return }
  songScrub(to); LOCK.at = -99; lockScreenPos(to)
}
function seekBy(d) { const t = MP.list[MP.i]; if (t) seekInTrack(MP.decks[MP.d].currentTime - t.start + d) }
const LOCK = { at: -99 }
function lockScreenPos(inTrack) {
  const t = MP.list[MP.i]; if (!t || !navigator.mediaSession?.setPositionState) return
  if (Math.abs(inTrack - LOCK.at) < 5) return // only when it drifts, not on every tick
  LOCK.at = inTrack
  try { navigator.mediaSession.setPositionState({ duration: songLen(t), position: Math.max(0, Math.min(songLen(t), inTrack)), playbackRate: 1 }) } catch { /* not supported */ }
}
{
  const sc = $('mw-scrub')
  const ratio = (e) => { const r = sc.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) }
  const tip = $('mw-s-tip')
  const show = (e) => {
    const t = MP.list[MP.i]; if (!t) return 0
    const x = ratio(e) * songLen(t)
    songScrub(0, x); tip.hidden = false; tip.textContent = fmtTime(x); tip.style.left = `${ratio(e) * 100}%`
    return x
  }
  sc.addEventListener('pointerdown', (e) => {
    if (!MP.playing || !MP.list[MP.i]) return
    e.preventDefault(); SCRUB.drag = true; sc.classList.add('dragging'); sc.setPointerCapture?.(e.pointerId); show(e)
  })
  sc.addEventListener('pointermove', (e) => { if (SCRUB.drag) show(e) })
  const end = (e) => { if (!SCRUB.drag) return; const x = show(e); SCRUB.drag = false; sc.classList.remove('dragging'); tip.hidden = true; seekInTrack(x) }
  sc.addEventListener('pointerup', end); sc.addEventListener('pointercancel', () => { SCRUB.drag = false; sc.classList.remove('dragging'); tip.hidden = true })
  sc.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15, PageUp: 60, PageDown: -60 }[e.key]
    if (step) { e.preventDefault(); seekBy(step) } else if (e.key === 'Home') { e.preventDefault(); seekInTrack(0) }
  })
}

// ---------- Pro mixing: every blend in tempo, on the beat, on the phrase, in key ----------
// For each track the player measures, from its beat map, the exact tempo and
// where the beats fall near its start and near its end (a Fourier fit over a
// minute of kicks: tempo to a few hundredths of a BPM, beats to a few ms). It
// reads its key from the saved harmony profiles. Then for every hand-over:
//  - the next track is time-stretched to the current tempo (pitch kept, ±8% max)
//    and kept locked to the beat while both play;
//  - the blend starts on a 16-beat phrase of the outgoing track, lasts 16, 32 or
//    64 beats (Power, normal/Cruise, Chill), and the next track comes in on a
//    phrase of its own, past the radio DJ's own blend;
//  - tracks whose tempo or key won't blend get a bridge track from the library
//    between them; on iPhone (fixed volume) the hand-over is a beat-locked cut.
const PRO = { info: new Map(), chroma: new Map(), plan: null, planFor: '', glide: 0, sync: 0, full: new WeakSet() }
const PREROLL = 2.5 // seconds the next deck runs silently to lock onto the beat
const MAX_STRETCH = 0.08

function fitGrid(k, fps, a, z, lo = 110, hi = 150, step = 0.1) {
  a = Math.max(0, Math.floor(a)); z = Math.min(k.length, Math.floor(z))
  if (z - a < fps * 12) return null
  let m = 0; for (let i = a; i < z; i++) m += k[i]; m /= z - a
  // one Fourier bin at the beat frequency, by rotating a phasor (no trig per sample)
  const S = (bpm) => {
    const w = (2 * Math.PI * bpm) / 60 / fps, c = Math.cos(w), sn = Math.sin(w)
    let re = 0, im = 0, cr = 1, ci = 0
    for (let i = a; i < z; i++) { const v = k[i] - m; re += v * cr; im -= v * ci; const t = cr * c - ci * sn; ci = cr * sn + ci * c; cr = t }
    return [re, im]
  }
  let best = 0, bb = 0
  for (let b = lo; b <= hi; b += step) { const [r, i] = S(b); const v = r * r + i * i; if (v > best) { best = v; bb = b } }
  for (let b = bb - step; b <= bb + step; b += 0.004) { const [r, i] = S(b); const v = r * r + i * i; if (v > best) { best = v; bb = b } }
  const [re, im] = S(bb), P = 60 / bb
  let t0 = (-Math.atan2(im, re) / (2 * Math.PI)) * P; t0 = ((t0 % P) + P) % P
  return { bpm: bb, P, beat: a / fps + t0, strength: Math.sqrt(best) / (z - a) }
}
const wrapP = (d, P) => { d %= P; if (d > P / 2) d -= P; if (d < -P / 2) d += P; return d }
// the grid around a moment, trusted only if both halves of the window agree
function gridAround(bytes, at, span = 64, hint = 0) {
  const k = PRO.kick || (PRO.kick = new WeakMap())
  let kk = k.get(bytes); if (!kk) { kk = Float32Array.from(bytes, (v) => v >> 4); k.set(bytes, kk) }
  const fps = VIZ_FPS, a = (at - span / 2) * fps, z = (at + span / 2) * fps, mid = at * fps
  const g = hint ? fitGrid(kk, fps, a, z, hint - 3, hint + 3) : fitGrid(kk, fps, a, z); if (!g) return null
  const g1 = fitGrid(kk, fps, a, mid, g.bpm - 0.6, g.bpm + 0.6, 0.05), g2 = fitGrid(kk, fps, mid, z, g.bpm - 0.6, g.bpm + 0.6, 0.05)
  g.ok = !!(g1 && g2 && Math.abs(g1.bpm - g2.bpm) < 0.6 && Math.abs(wrapP(g1.beat - g2.beat, g.P)) < 0.035)
  return g
}
const beatNear = (g, t) => g.beat + Math.round((t - g.beat) / g.P) * g.P
// beat style: where in the beat the kicks and the hats/claps land (8 slots per
// beat) and how hard each hits, over the minute next to the hand-over
function grooveOf(bytes, g, a, z) {
  if (!g) return null
  const kb = new Float64Array(8), hb = new Float64Array(8); let ks = 0, hs = 0, n = 0
  for (let i = Math.max(0, Math.floor(a * VIZ_FPS)); i < Math.min(bytes.length, z * VIZ_FPS); i++) {
    const ph = ((((i / VIZ_FPS - g.beat) / g.P) % 1) + 1) % 1, bin = Math.floor(ph * 8) % 8
    const k = bytes[i] >> 4, h = bytes[i] & 15; kb[bin] += k; hb[bin] += h; ks += k; hs += h; n++
  }
  if (!n) return null
  const norm = (v) => { const m = v.reduce((x, y) => x + y, 0) / 8 || 1; return [...v].map((x) => x / m) }
  return { k: norm(kb), h: norm(hb), kl: ks / n, hl: hs / n }
}
const cosSim = (a, b) => { let n = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { n += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i] } return n / Math.sqrt(x * y || 1) }
function grooveSim(A, B) {
  if (!A || !B) return 0
  return 0.45 * cosSim(A.k, B.k) + 0.25 * cosSim(A.h, B.h) + 0.15 * (1 - Math.min(1, Math.abs(A.kl - B.kl) / 4)) + 0.15 * (1 - Math.min(1, Math.abs(A.hl - B.hl) / 4))
}
const GROOVE_MIN = 0.8 // below this the beat styles are further apart than three in four of the radio DJs' own hand-overs
const TEMPO_MAX = 0.05 // at most 5% tempo change for a blend

// key from 10 s harmony windows (Krumhansl–Kessler profiles) → Camelot
const KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
async function chromaBytes(ep) {
  if (!ep?.chroma) return null
  if (PRO.chroma.has(ep.id)) return PRO.chroma.get(ep.id)
  const p = fetch(`data/${ep.chroma}`).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => (b ? new Uint8Array(b) : null)).catch(() => null)
  PRO.chroma.set(ep.id, p); return p
}
function keyOf(bytes, a, z) {
  const w0 = Math.max(0, Math.floor(a / 10)), w1 = Math.min(bytes.length / 12, Math.floor(z / 10))
  if (w1 - w0 < 4) return null
  const c = new Float64Array(12) // pitch classes from C
  for (let w = w0; w < w1; w++) for (let p = 0; p < 12; p++) c[(p + 9) % 12] += bytes[w * 12 + p]
  const corr = (prof, tonic) => { let sx = 0, sy = 0; for (let i = 0; i < 12; i++) { sx += c[i]; sy += prof[i] } const mx = sx / 12, my = sy / 12; let n = 0, dx = 0, dy = 0; for (let i = 0; i < 12; i++) { const x = c[(i + tonic) % 12] - mx, y = prof[i] - my; n += x * y; dx += x * x; dy += y * y } return n / Math.sqrt(dx * dy || 1) }
  let best = -2, key = null
  for (let t = 0; t < 12; t++) for (const minor of [false, true]) { const r = corr(minor ? KK_MIN : KK_MAJ, t); if (r > best) { best = r; key = { tonic: t, minor } } }
  if (best < 0.45) return null
  const major = key.minor ? (key.tonic + 3) % 12 : key.tonic
  const num = (((major * 7) % 12) + 7) % 12 + 1
  return { camelot: `${num}${key.minor ? 'A' : 'B'}`, num, minor: key.minor, conf: best }
}
function keyClash(a, b) {
  if (!a || !b) return 0 // unknown: don't block
  if (a.num === b.num) return 0
  const d = Math.min((a.num - b.num + 12) % 12, (b.num - a.num + 12) % 12)
  if (d === 1 && a.minor === b.minor) return 0.5
  if (d === 2 && a.minor === b.minor) return 1.5 // "energy boost" moves, usable
  return 3
}

async function mixInfo(t) {
  if (PRO.info.has(t.id)) return PRO.info.get(t.id)
  const p = (async () => {
    if (t.ext || t.moment) return null
    const ep = episodes.find((e) => e.id === t.ep)
    const bytes = await beatBytes(ep); if (!bytes) return null
    const len = t.end - t.start
    const hint = (await features(t))?.bpm || 0
    // try a few spots near each end until the beat is steady enough to lock onto
    const firstOk = (spots) => { let g0 = null; for (const at of spots) { const g = gridAround(bytes, at, 48, hint); if (g?.ok) return g; g0 = g0 || g } return g0 }
    const gIn = firstOk([40, 56, 28, 72].filter((d) => d < len * 0.45).map((d) => t.start + d))
    const gOut = firstOk([40, 56, 28, 72].filter((d) => d < len * 0.45).map((d) => t.end - d))
    const grIn = grooveOf(bytes, gIn, t.start + 12, Math.min(t.end, t.start + 68))
    const grOut = grooveOf(bytes, gOut, Math.max(t.start, t.end - 68), t.end - 12)
    const cb = await chromaBytes(ep)
    const key = cb ? keyOf(cb, t.start + 20, t.end - 20) : null
    return { gIn, gOut, key, grIn, grOut }
  })()
  PRO.info.set(t.id, p); return p
}
function tempoGap(ia, ib) { const a = ia?.gOut?.bpm, b = ib?.gIn?.bpm; return a && b ? Math.abs(a / b - 1) : 1 }
// Strict: a pair only blends if the beats can be locked on both sides, the
// tempo is within 5%, the keys sit together on the Camelot wheel (same, one
// step, or relative major/minor) and the beat styles match. Lower is better;
// Infinity means "don't mix these".
function mixableScore(ia, ib) {
  if (!ia || !ib || !ia.gOut?.ok || !ib.gIn?.ok) return Infinity
  const gap = tempoGap(ia, ib)
  if (gap > TEMPO_MAX) return Infinity
  const clash = keyClash(ia.key, ib.key)
  if (clash > 0.5) return Infinity
  const g = grooveSim(ia.grOut, ib.grIn)
  if (g < GROOVE_MIN) return Infinity
  return gap * 20 + clash + (1 - g) * 5
}

// put bridge tracks wherever two neighbours can't be blended cleanly
async function ensureMixable(list, from = 0, to = Infinity) {
  if (!list || list.length < 2) return { added: 0, moved: 0, swapped: 0 }
  const res = { added: 0, moved: 0, swapped: 0 }
  for (let i = Math.max(0, from); i < Math.min(list.length - 1, to) && res.added + res.swapped < 8; i++) {
    const A = list[i], B = list[i + 1]
    if (A.ext || B.ext) continue // your own searched tracks play as you chose them
    const [ia, ib] = await Promise.all([mixInfo(A), mixInfo(B)])
    if (mixableScore(ia, ib) !== Infinity) continue
    // 1. a later track in this mix that fits: play it next instead
    let pick = -1, ps = Infinity
    for (let j = i + 2; j < list.length; j++) { if (list[j].ext) continue; const sc = mixableScore(ia, await mixInfo(list[j])); if (sc < ps) { ps = sc; pick = j } }
    if (pick > 0) { const [m] = list.splice(pick, 1); list.splice(i + 1, 0, m); res.moved++; continue }
    const taken = new Set(list.map(songKey))
    // 2. a bridge from the whole library that fits both
    const C = await libraryFit(ia, ib, taken, A, B)
    if (C) { list.splice(i + 1, 0, { ...C, bridge: true }); res.added++; continue }
    // 3. no clean way in: play a library track that fits now, and move this one to the end
    const R = await libraryFit(ia, null, taken, A, null)
    if (R) { const [m] = list.splice(i + 1, 1); list.splice(i + 1, 0, { ...R, bridge: true }); if ((m.deferred || 0) < 2) list.push({ ...m, deferred: (m.deferred || 0) + 1 }); res.swapped++; continue }
  }
  return res
}
// best track from every episode with a beat map that blends out of ia (and into ib)
async function libraryFit(ia, ib, taken, A, B) {
  if (!ia?.gOut?.ok) return null
  const target = ib?.gIn?.ok ? (ia.gOut.bpm + ib.gIn.bpm) / 2 : ia.gOut.bpm
  const pool = (MODE.on && LIB.ready ? LIB[MODE.on] : allTracks()).filter((t) => epOf(t)?.beats && !t.moment && !isBlocked(t) && !taken.has(songKey(t)) && t.title.length > 6 && !/^(?:track|id)\s*\d*$/i.test(t.title.trim()))
  await Promise.all(pool.map(features))
  const near = pool.map((t) => [Math.abs((MIX.feats.get(t.id)?.bpm || 0) - target) + (hashNum(t.id + taken.size) % 100) / 400, t]).filter((x) => x[0] < 5).sort((x, y) => x[0] - y[0]).slice(0, 24).map((x) => x[1])
  let best = null, bestS = Infinity
  for (const C of near) {
    await new Promise((r) => setTimeout(r, 0)) // keep the page responsive
    const ic = await mixInfo(C)
    const s1 = mixableScore(ia, ic), s2 = ib ? mixableScore(ic, ib) : 0
    if (s1 === Infinity || s2 === Infinity) continue
    const s = s1 + s2 - genreScore(C) * 0.3 - (A && C.show === A.show ? 0.2 : 0)
    if (s < bestS) { bestS = s; best = C }
    if (bestS < 0.8) break // a very clean fit: good enough
  }
  return best
}
function blendBeats(t) {
  const xf = xfOf(t)
  if (xf === 0) return 0
  return xf <= 4 ? 16 : xf >= 12 ? 64 : 32
}
async function planTransition(A, B) {
  const [ia, ib] = await Promise.all([mixInfo(A), mixInfo(B)])
  if (!ia?.gOut?.ok || !ib?.gIn?.ok) { PRO.why = `beat grid not trusted (${ia?.gOut?.ok ? 'in' : 'out'})`; return null }
  const gA = ia.gOut, gB = ib.gIn
  const beats = blendBeats(A)
  const gap = tempoGap(ia, ib)
  const cut = !MP.canFade || beats === 0 || gap > MAX_STRETCH
  // outgoing: end its blend 8 beats before the radio DJ's next hand-over, on a phrase
  const endA = beatNear(gA, A.end) - 8 * gA.P
  const len = cut ? 0 : beats * gA.P
  let outStart = endA - len
  outStart = beatNear(gA, A.end) - Math.ceil((beatNear(gA, A.end) - outStart) / (16 * gA.P)) * 16 * gA.P
  if (outStart - A.start < 30) { PRO.why = 'outgoing track too short'; return null }
  // incoming: in on a phrase 16 beats past where the radio DJ finished bringing it in
  const inPoint = beatNear(gB, B.start) + 16 * gB.P
  if (inPoint + len * (gA.P ? gB.P / gA.P : 1) + 20 > B.end) { PRO.why = 'incoming track too short'; return null }
  return { outStart, len, inPoint, bpmA: gA.bpm, bpmB: gB.bpm, cut, beats: cut ? 0 : beats, keyA: ia.key?.camelot, keyB: ib.key?.camelot, gap }
}
function loadDeckAt(a, t, pos) {
  const ep = epOf(t); if (!ep) return false
  if (!eqAllows(a, ep.audio)) return false
  a.dataset.track = t.id
  if (a.dataset.src !== ep.audio) { a.src = ep.audio; a.dataset.src = ep.audio }
  const seek = () => { try { a.currentTime = Math.max(0, pos) } catch { /* not seekable yet */ } }
  if (a.readyState >= 1) seek(); else a.addEventListener('loadedmetadata', seek, { once: true })
  return true
}
function proPrepare(A, B) {
  const key = `${A.id}>${B.id}`
  if (PRO.planFor === key) return
  PRO.planFor = key; PRO.plan = null
  const list = MP.list, i = MP.i
  if (PRO.busy) { PRO.planFor = ''; return } // one check at a time; try again on the next tick
  PRO.busy = true
  const full = !PRO.full.has(list); if (full) PRO.full.add(list)
  ensureMixable(list, i, full ? Infinity : i + 1).finally(() => { PRO.busy = false }).then((r) => {
    if (PRO.planFor !== key) return null
    const n = r.added + r.moved + r.swapped
    if (n) {
      toast(full ? `Mix checked: ${r.moved ? `${r.moved} reordered, ` : ''}${r.added + r.swapped} track${r.added + r.swapped === 1 ? '' : 's'} added from the library so every blend fits` : `Next blend didn’t fit — ${r.moved ? 'reordered' : `added ${list[i + 1].title.replace(/\s*\[[^\]]*\]\s*$/, '')}`}`)
      if (MW.open) renderMW(); renderMix(); if (list === MIX.tracks) saveMix()
      B = list[i + 1]; PRO.planFor = `${A.id}>${B.id}`
    }
    return planTransition(A, B)
  }).then((p) => {
    const key2 = `${A.id}>${B.id}`
    if (PRO.planFor !== key2) return
    PRO.plan = p ? { ...p, key: key2 } : { failed: true, key: key2 }
    window.__proPlan = { ...PRO.plan, why: PRO.why, aStart: A.start, aEnd: A.end, from: A.title, to: B.title }
    if (p) { const other = MP.decks[1 - MP.d]; if (other.paused) loadDeckAt(other, B, p.inPoint - PREROLL * (p.bpmA / p.bpmB)) }
  }).catch(() => { PRO.plan = { failed: true, key: PRO.planFor } })
}
function setStretch(el, rate) {
  el.preservesPitch = true; el.webkitPreservesPitch = true; el.mozPreservesPitch = true
  try { el.playbackRate = rate } catch { /* unsupported rate */ }
}
function proTransition(pl) {
  const A = MP.decks[MP.d], B = MP.decks[1 - MP.d]
  const iA = MP.i, list = MP.list, next = list[iA + 1]
  clearInterval(PRO.glide)
  MP.fading = true
  const rA = A.playbackRate || 1
  const rate = Math.max(1 - MAX_STRETCH, Math.min(1 + MAX_STRETCH, (pl.bpmA * rA) / pl.bpmB))
  const expected = () => pl.inPoint + ((A.currentTime - pl.outStart) / rA) * rate
  if (B.dataset.track !== next.id) loadDeckAt(B, next, expected())
  setStretch(B, rate)
  B.muted = true; setBase(B, 0)
  try { if (Math.abs(B.currentTime - expected()) > 0.3) B.currentTime = expected() } catch { /* not ready */ }
  B.play().catch(() => {})
  let ema = 0, n = 0, swapped = false, errs = []
  const stats = { rate, errs }
  window.__mixdbg = { ...pl, rate, stats }
  clearInterval(PRO.sync)
  PRO.sync = setInterval(() => {
    if (!MP.playing || MP.list !== list) { clearInterval(PRO.sync); MP.fading = false; B.muted = false; return }
    if (MP.paused) return
    const tA = A.currentTime
    // keep the incoming deck locked to the outgoing one's beat
    const e = B.currentTime - expected()
    ema = n++ ? ema * 0.7 + e * 0.3 : e
    if (Math.abs(e) > 0.12 && !B.seeking) { try { B.currentTime = expected() + 0.02 } catch { /* */ } ema = 0; n = 0 }
    else setStretch(B, rate * (1 - Math.max(-0.03, Math.min(0.03, ema * 0.8))))
    if (tA >= pl.outStart) errs.push(e)
    const x = pl.len ? (tA - pl.outStart) / pl.len : (tA >= pl.outStart ? 1 : -1)
    if (x < 0) return
    B.muted = false
    if (pl.cut) { setBase(B, 1); A.pause() } else {
      setBase(B, Math.sin(Math.min(1, x / 0.55) * Math.PI / 2))
      setBase(A, Math.cos(Math.max(0, Math.min(1, (x - 0.45) / 0.55)) * Math.PI / 2))
    }
    if (!swapped && (pl.cut || x >= 0.5)) {
      // the new track takes over the display halfway through the blend
      swapped = true
      MP.lastFade = pl.cut ? 0.4 : (pl.len * (1 - x)) / rA
      MP.d = 1 - MP.d; MP.i = iA + 1; MP.curId = next.id
      mediaSessionFor(next); renderMixBar(); renderMix()
    }
    if (x >= 1) {
      clearInterval(PRO.sync)
      A.pause(); setBase(A, 1); setStretch(A, 1)
      MP.fading = false
      stats.done = true
      // ease back to the track's own tempo over the next half minute
      PRO.glide = setInterval(() => { const r = B.playbackRate; if (Math.abs(r - 1) < 0.002 || MP.fading) { if (!MP.fading) setStretch(B, 1); clearInterval(PRO.glide); return } setStretch(B, r + (1 - r) * 0.04) }, 250)
    }
  }, 30)
}
// When nothing in the library blends cleanly: don't mix. The track fades out on
// its own, a line from Audrey Hepburn or the French New Wave fills the pause in
// the 60s title-card style, then the next track comes up from silence.
const QUOTES = [
  ['Rome! By all means, Rome.', 'Princess Ann (Audrey Hepburn) · Roman Holiday, 1953'],
  ['New York Herald Tribune!', 'Patricia (Jean Seberg) · À bout de souffle, 1960'],
  ['Le cinéma, c’est la vérité vingt-quatre fois par seconde.', 'Le Petit Soldat · Jean-Luc Godard, 1960'],
  ['Qu’est-ce que je peux faire ? J’sais pas quoi faire !', 'Marianne (Anna Karina) · Pierrot le Fou, 1965'],
  ['The film of tomorrow will be an act of love.', 'François Truffaut, 1957'],
  ['All you need for a movie is a girl and a gun.', 'Jean-Luc Godard'],
  ['Paris nous appartient.', 'Jacques Rivette, 1961'],
]
function quoteCard(n) {
  const [q, who] = QUOTES[n % QUOTES.length]
  const cols = ['#e2382c', '#f3ece0', '#2f5bd3']
  $('mw-card').innerHTML = `<span class="quote"><b>${q.split(/\s+/).map((w, i) => `<i style="color:${cols[i % 3]}">${esc(w)}</i>`).join(' ')}</b><small>${esc(who)}</small></span>`
  $('mw-card').classList.add('show')
  if (!MW.open) toast(`“${q}” — ${who}`)
}
function endThenNext(a, i, list) {
  MP.fading = true
  const t0 = performance.now(), secs = MP.canFade ? 3 : 0
  const iv = setInterval(() => {
    const x = secs ? Math.min(1, (performance.now() - t0) / (secs * 1000)) : 1
    setBase(a, Math.cos(x * Math.PI / 2))
    if (x < 1) return
    clearInterval(iv); a.pause(); setBase(a, 1)
    if (MP.list !== list || MP.i !== i) { MP.fading = false; return }
    PRO.quote = (PRO.quote ?? hashNum(list[i].id)) + 1
    quoteCard(PRO.quote)
    setTimeout(() => {
      $('mw-card').classList.remove('show')
      MP.fading = false
      if (MP.list !== list || MP.i !== i) return
      if (i + 1 >= list.length) { mixStop(); return }
      mixPlay(i + 1, list, 0)
      const b = MP.decks[MP.d]
      if (MP.canFade) { setBase(b, 0); const s0 = performance.now(); const up = setInterval(() => { const y = Math.min(1, (performance.now() - s0) / 2500); setBase(b, Math.sin(y * Math.PI / 2)); if (y >= 1) clearInterval(up) }, 40) }
    }, 4800)
  }, 40)
}

// ---------- More like this: tracks in the same style, straight into your playlists ----------
// Style = tempo, key, beat style (where kicks and hats land), energy and genre,
// matched across every episode with a beat map. The matches go into Mix Me Up
// and into a new saved playlist named after the track.
const cleanTitle = (t) => t.title.replace(/^\s*\d{1,3}[.)]\s*/, '').replace(/\s*\[[^\]]*\]\s*$/, '').trim()
async function styleMatches(seed, n = 10) {
  const is = await mixInfo(seed), fseed = await features(seed)
  const g0 = is?.gIn || is?.gOut, sbpm = g0?.ok ? g0.bpm : fseed?.bpm
  const genre = trackTags(seed).find((x) => x.k === 'genre')?.label
  const arts = new Set(seed.artists.map((a) => a.toLowerCase()))
  const pool = allTracks().filter((t) => t.id !== seed.id && songKey(t) !== songKey(seed) && epOf(t)?.beats && !t.moment && !isBlocked(t) && t.title.length > 6 && !/^(?:track|id)\s*\d*$/i.test(t.title.trim()))
  await Promise.all(pool.map(features))
  const cheap = (t) => {
    const f = MIX.feats.get(t.id); if (!f || !sbpm) return Infinity
    let c = Math.abs((f.bpm || 0) - sbpm) / 3 + Math.abs(f.energy - (fseed?.energy ?? f.energy)) * 25
    if (genre && trackTags(t).find((x) => x.k === 'genre')?.label === genre) c -= 1
    if (t.artists.some((a) => arts.has(a.toLowerCase()))) c -= 1.2
    if (t.label && seed.label && t.label.toLowerCase() === seed.label.toLowerCase()) c -= 0.6
    return c
  }
  const short = pool.map((t) => [cheap(t), t]).filter((x) => x[0] < 3).sort((a, b) => a[0] - b[0]).slice(0, 40)
  const scored = []
  for (const [c, t] of short) {
    await new Promise((r) => setTimeout(r, 0))
    const it = await mixInfo(t)
    const gt = it?.gIn || it?.gOut
    let sc = c
    if (gt?.ok && g0?.ok) sc += Math.abs(gt.bpm / g0.bpm - 1) * 30
    sc += keyClash(is?.key, it?.key) * 0.8
    if (is?.grIn && it?.grIn) sc += (1 - grooveSim(is.grIn, it.grIn)) * 6
    scored.push([sc, t])
  }
  scored.sort((a, b) => a[0] - b[0])
  const out = [], seen = new Set([songKey(seed)]), per = new Map()
  for (const [, t] of scored) { const k = songKey(t), c = per.get(t.ep) || 0; if (seen.has(k) || c >= 2) continue; seen.add(k); per.set(t.ep, c + 1); out.push(t); if (out.length >= n) break }
  return out
}
async function likeThis(seed) {
  toast(`Finding tracks in the style of ${cleanTitle(seed)}…`)
  const found = await styleMatches(seed)
  if (!found.length) { toast('No close matches in the library yet — try again after the next update.'); return }
  let added = 0
  for (const t of found) if (!MIX.tracks.some((x) => x.id === t.id || songKey(x) === songKey(t))) { MIX.tracks.push(t); added++ }
  const name = `Like ${cleanTitle(seed).split(' - ').pop().replace(/\s*\([^)]*\)?\s*$/, '').trim().slice(0, 44)}`
  const pl = MIX.saved.find((m) => m.name === name)
  const tracks = [seed, ...found].map((t) => ({ ...t }))
  if (pl) pl.tracks = tracks; else MIX.saved.unshift({ id: Date.now(), name, artists: seed.artists.slice(0, 3), genres: MIX.genres.slice(), tracks })
  saveMix(); renderMix()
  if (MW.open) renderMW()
  toast(`${added} tracks like it added to Mix Me Up, and saved as the playlist “${name}”`)
}
function likeFromUrl() {
  const q = new URLSearchParams(location.search).get('like'); if (!q) return
  const norm = (x) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const nq = norm(q), seed = allTracks().find((t) => norm(t.title).includes(nq))
  if (!seed) { toast(`Couldn’t find “${q}” in the library`); return }
  history.replaceState(null, '', location.pathname)
  likeThis(seed)
}

// ---------- Add on Spotify ----------
// Opens the track in Spotify (the app on a phone), searched by artist and
// title, where Add to playlist is one tap. Mashups and radio edits may not
// exist on Spotify; the search then shows the nearest versions.
function openSpotify(t) {
  const q = cleanTitle(t).replace(/\s*\((?:[^)]*\b(?:mashup|bootleg|edit|intro)\b[^)]*)\)/i, '').replace(/\s+-\s+/, ' ')
  window.open(`https://open.spotify.com/search/${encodeURIComponent(q)}`, '_blank', 'noopener')
}

// ---------- Spotify: add tracks to your own Spotify playlists ----------
// Uses your own Spotify developer app (personal use, Spotify Premium). You
// paste its Client ID once; sign-in uses Spotify's PKCE flow, so no secret is
// ever stored. Tracks are matched by artist and title and added to a playlist
// called "Afterglowing" (or, for a whole mix, one named after the mix).
const SPOT = { api: 'https://api.spotify.com/v1', auth: 'https://accounts.spotify.com' }
const spotRedirect = () => `${location.origin}${location.pathname.replace(/index\.html$/, '')}`
const spotId = () => store.read('spotifyClientId', '')
function spotTok() { return store.read('spotifyToken', null) }
function b64url(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
async function spotLogin(pending) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)))
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const state = b64url(crypto.getRandomValues(new Uint8Array(12)))
  store.write('spotifyPkce', { verifier, state, pending })
  const q = new URLSearchParams({ response_type: 'code', client_id: spotId(), scope: 'playlist-modify-private playlist-modify-public playlist-read-private', redirect_uri: spotRedirect(), code_challenge_method: 'S256', code_challenge: challenge, state })
  location.href = `${SPOT.auth}/authorize?${q}`
}
async function spotToken(body) {
  const r = await fetch(`${SPOT.auth}/api/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: spotId(), ...body }) })
  if (!r.ok) throw new Error(`Spotify sign-in failed (${r.status})`)
  const j = await r.json()
  const tok = { access: j.access_token, refresh: j.refresh_token || spotTok()?.refresh, exp: Date.now() + (j.expires_in - 60) * 1000 }
  store.write('spotifyToken', tok); return tok
}
async function spotAccess() {
  const t = spotTok(); if (!t) return null
  if (Date.now() < t.exp) return t.access
  if (!t.refresh) return null
  try { return (await spotToken({ grant_type: 'refresh_token', refresh_token: t.refresh })).access } catch { store.write('spotifyToken', null); return null }
}
async function spot(path, opts = {}) {
  const tok = await spotAccess(); if (!tok) throw Object.assign(new Error('signin'), { signin: true })
  const r = await fetch(path.startsWith('http') ? path : SPOT.api + path, { ...opts, headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } })
  if (r.status === 401) { store.write('spotifyToken', null); throw Object.assign(new Error('signin'), { signin: true }) }
  if (r.status === 429) { await new Promise((res) => setTimeout(res, (Number(r.headers.get('Retry-After')) || 2) * 1000)); return spot(path, opts) }
  if (!r.ok) throw new Error(`Spotify said ${r.status}`)
  return r.status === 204 ? null : r.json()
}
async function spotFind(t) {
  const title = cleanTitle(t).split(' - ').slice(1).join(' - ') || cleanTitle(t)
  const base = title.replace(/\s*\([^)]*\)/g, '').trim()
  const remix = (title.match(/\(([^)]*(?:remix|mix|rework)[^)]*)\)/i) || [])[1]
  const artist = t.artists[0] || ''
  for (const q of [`track:${base} artist:${artist}`, `${artist} ${base} ${remix || ''}`.trim(), `${base} ${remix || ''}`.trim()]) {
    const r = await spot(`/search?type=track&limit=5&q=${encodeURIComponent(q)}`)
    const items = r?.tracks?.items || []
    if (!items.length) continue
    const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    const best = (remix && items.find((i) => norm(i.name).includes(norm(remix).split(' ')[0]))) || items.find((i) => norm(i.name).startsWith(norm(base).slice(0, 12))) || items[0]
    return best
  }
  return null
}
async function spotPlaylist(name) {
  let url = '/me/playlists?limit=50'
  for (let n = 0; url && n < 6; n++) {
    const r = await spot(url)
    const hit = (r?.items || []).find((p) => p.name === name)
    if (hit) return hit.id
    url = r?.next
  }
  const made = await spot('/me/playlists', { method: 'POST', body: JSON.stringify({ name, public: false, description: 'Made with Afterglowing' }) })
  return made.id
}
async function spotifyAdd(tracks, mixName) {
  tracks = tracks.filter(Boolean); if (!tracks.length) return
  const pending = { ids: tracks.map((t) => t.id), mixName: mixName || '' }
  if (!spotId()) { spotDialog(pending); return }
  if (!spotTok()) { spotLogin(pending); return }
  try {
    toast(tracks.length > 1 ? `Finding ${tracks.length} tracks on Spotify…` : 'Finding it on Spotify…')
    const uris = [], missing = []
    for (const t of tracks) { const hit = await spotFind(t); if (hit) uris.push(hit.uri); else missing.push(cleanTitle(t)) }
    if (!uris.length) { toast('Not on Spotify — mashups and radio edits often aren’t'); return }
    const name = mixName ? `Afterglowing · ${mixName}` : 'Afterglowing'
    const pl = await spotPlaylist(name)
    for (let i = 0; i < uris.length; i += 100) await spot(`/playlists/${pl}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) })
    toast(`Added ${uris.length} to your Spotify playlist “${name}”${missing.length ? ` · ${missing.length} not on Spotify` : ''}`)
  } catch (e) {
    if (e.signin) spotLogin(pending)
    else toast(`Couldn’t add to Spotify: ${e.message}`)
  }
}
function spotDialog(pending) {
  const d = $('spot-dlg')
  $('sp-uri').textContent = spotRedirect(); $('sp-id').value = spotId()
  d.returnValue = ''; d.showModal()
  d.onclose = () => {
    const v = d.returnValue, id = $('sp-id').value.trim()
    const tracks = allTracks().concat(MIX.tracks).filter((t, i, a) => pending.ids.includes(t.id) && a.findIndex((x) => x.id === t.id) === i)
    if (v === 'open') { if (tracks[0]) openSpotify(tracks[0]); return }
    if (v !== 'connect') return
    if (!/^[0-9a-f]{32}$/i.test(id)) { toast('That doesn’t look like a Client ID (32 letters and numbers)'); return }
    store.write('spotifyClientId', id); store.write('spotifyToken', null)
    spotLogin(pending)
  }
}
$('sp-copy').addEventListener('click', () => { navigator.clipboard?.writeText(spotRedirect()).then(() => toast('Copied')).catch(() => {}) })
async function spotifyReturn() {
  const q = new URLSearchParams(location.search)
  // a link with ?spotify=<Client ID> sets this device up in one tap
  const sid = q.get('spotify')
  if (sid) {
    history.replaceState(null, '', location.pathname)
    if (/^[0-9a-f]{32}$/i.test(sid)) {
      store.write('spotifyClientId', sid); store.write('spotifyToken', null)
      toast('Spotify app saved on this device — tap any Spotify button to sign in')
    } else toast('That Spotify link has an invalid Client ID')
    return
  }
  const code = q.get('code'), state = q.get('state'), err = q.get('error')
  if (!code && !err) return
  const pk = store.read('spotifyPkce', null)
  history.replaceState(null, '', location.pathname)
  if (err || !pk || pk.state !== state) { if (err) toast(err === 'access_denied' ? 'Spotify sign-in cancelled' : `Spotify sign-in failed: ${err}`); return }
  try {
    await spotToken({ grant_type: 'authorization_code', code, redirect_uri: spotRedirect(), code_verifier: pk.verifier })
    store.write('spotifyPkce', null)
    toast('Spotify connected')
    const tracks = pk.pending?.ids?.length ? allTracks().concat(MIX.tracks).filter((t, i, a) => pk.pending.ids.includes(t.id) && a.findIndex((x) => x.id === t.id) === i) : []
    if (tracks.length) spotifyAdd(tracks, pk.pending.mixName)
  } catch (e) { toast(e.message) }
}

$('sv-style').addEventListener('click', () => {
  LOOK.v = LOOK.v === 'milk' ? 'art' : 'milk'; store.write('stage-look', LOOK.v)
  tripStop(); tripStart(); tripApplyMode(); wakeStage()
  toast(LOOK.v === 'milk' ? 'MilkDrop visuals (projectM-style presets)' : 'Artistic visuals')
})

// Visible Spotify buttons: main player, stage, mix window, every Mix Me Up track
$('spot-add').addEventListener('click', () => { const t = mixTrackNow(); if (t) spotifyAdd([t]); else toast('Play a track first') })
$('sv-spotify').addEventListener('click', () => { const t = mixTrackNow(); if (t) spotifyAdd([t]); else toast('Play a track first') })
$('mix-spotify').addEventListener('click', () => { if (!MIX.tracks.length) { toast('Add some tracks to Mix Me Up first'); return } spotifyAdd(MIX.tracks.slice(), 'Mix Me Up') })
$('mix-list').addEventListener('click', (e) => { const b = e.target.closest('[data-spot]'); if (b) spotifyAdd([MIX.tracks[Number(b.dataset.spot)]]) })
$('mw-spotify').addEventListener('click', (e) => {
  const m = $('mw-pl-menu')
  if (!m.hidden && m.querySelector('[data-spotifymix]') && !m.querySelector('[data-addpl]')) { m.hidden = true; return }
  m.innerHTML = `<p class="om-title">Spotify</p><button type="button" role="menuitem" data-spotify="1">Add this track to Spotify</button><button type="button" role="menuitem" data-spotifymix="1">Save the whole mix to Spotify</button>${spotId() ? '<button type="button" role="menuitem" data-spotreset="1">Change Spotify app…</button>' : ''}`
  m.hidden = false
  const r = e.currentTarget.getBoundingClientRect()
  m.style.top = `${r.bottom + 8}px`; m.style.left = `${Math.max(12, Math.min(innerWidth - m.offsetWidth - 12, r.right - m.offsetWidth))}px`
  m.querySelector('button')?.focus()
})
$('mw-pl-menu').addEventListener('click', (e) => { if (e.target.closest('[data-spotreset]')) { $('mw-pl-menu').hidden = true; spotDialog({ ids: [], mixName: '' }) } })

// ---------- Simpler controls: menus instead of rows of buttons ----------
// mix window: Never and Save live in the More menu now
$('mw-never').hidden = true; $('mw-save').hidden = true
function popMenu(anchor, html, onPick) {
  const m = $('mm-menu')
  if (!m.hidden && m.dataset.for === anchor.id + (anchor.dataset.trk || '')) { m.hidden = true; return }
  m.dataset.for = anchor.id + (anchor.dataset.trk || '')
  m.innerHTML = html; m.hidden = false
  const r = anchor.getBoundingClientRect()
  const top = r.bottom + 8 + m.offsetHeight > innerHeight ? r.top - m.offsetHeight - 8 : r.bottom + 8
  m.style.top = `${Math.max(12, top)}px`; m.style.left = `${Math.max(12, Math.min(innerWidth - m.offsetWidth - 12, r.left))}px`
  m.onclick = (e) => { const b = e.target.closest('[data-pick]'); if (!b) return; m.hidden = true; onPick(b.dataset.pick, b) }
  m.querySelector('button')?.focus()
}
document.addEventListener('pointerdown', (e) => { const m = $('mm-menu'); if (!m.hidden && !m.contains(e.target) && !e.target.closest('.mm-btn, .mi-more, #out-tile')) m.hidden = true })
const item = (k, label) => `<button type="button" role="menuitem" data-pick="${k}">${label}</button>`
$('mix-addmenu').addEventListener('click', (e) => popMenu(e.currentTarget,
  item('more', 'More like these — from the radio shows') + item('find', 'Search any track…'),
  (k) => (k === 'more' ? $('mix-more').click() : document.querySelector('.find-open').click())))
$('mix-savemenu').addEventListener('click', (e) => popMenu(e.currentTarget,
  item('create', MIX.tracks.length >= 5 ? 'Name it &amp; build the mix…' : 'Build a full mix from these…') + item('save', 'Save to Your mixes') + item('share', 'Share a link…') + item('spotify', 'Save to Spotify'),
  (k) => ({ create: () => $('mix-create').click(), save: () => $('mix-save').click(), share: () => $('mix-share').click(), spotify: () => $('mix-spotify').click() })[k]()))
$('mix-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-trk]'); if (!b) return
  const n = Number(b.dataset.trk), t = MIX.tracks[n]; if (!t) return
  popMenu(b, item('spot', 'Add to Spotify') + item('like', 'More like this') + item('never', 'Never this style…') + item('del', 'Remove from the mix'),
    (k) => {
      if (k === 'spot') spotifyAdd([t])
      else if (k === 'like') likeThis(t)
      else if (k === 'never') neverMenu(t, b)
      else { MIX.tracks.splice(n, 1); saveMix(); renderMix() }
    })
})
// Cast and Bluetooth: one "Play on…" tile
$('out-tile').addEventListener('click', (e) => {
  const tile = e.currentTarget
  const cast = document.querySelector('.dock .cast-btn')
  const castOk = cast && !cast.dataset.never && castButtons.some((b) => !b.hidden)
  popMenu(tile, item('mirror', 'TV with visuals') + (castOk ? item('tv', 'TV — sound only (Chromecast or AirPlay)') : '') + item('bt', 'Bluetooth, AirPods or speaker'),
    (k) => (k === 'mirror' ? tvLinkDialog() : k === 'tv' ? cast.click() : outputClick({ currentTarget: tile })))
})

// ---------- Mixer EQ: bass, mid and treble, like a DJ channel EQ ----------
// Web Audio filters on the mix decks: a low shelf at 180 Hz, a bell at 1.2 kHz and
// a high shelf at 5 kHz. Fully down is a kill (−26 dB), fully up is +6 dB.
// Browsers only let a page process audio whose server allows it (CORS), so the
// EQ checks each show's server first; while it's on, tracks from a show that
// doesn't allow it are skipped rather than played silently.
const hostOf = (u) => { try { return new URL(u, location.href).host } catch { return '' } }
async function corsOK(url) {
  const h = hostOf(url); if (!h) return false
  if (h === location.host) return true
  if (EQ.hosts.has(h)) return EQ.hosts.get(h)
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 9000)
  let ok = false
  try { const r = await fetch(url, { mode: 'cors', signal: ctl.signal, cache: 'no-store' }); ok = r.ok || r.status === 206; ctl.abort() } catch { ok = false }
  clearTimeout(tm); EQ.hosts.set(h, ok); return ok
}
function eqAllows(a, url) {
  if (!EQ.routed.has(a)) {
    if (EQ.on && (hostOf(url) === location.host || EQ.hosts.get(hostOf(url)) === true)) { a.crossOrigin = 'anonymous'; queueMicrotask(() => eqRoute(a)) } else a.removeAttribute('crossorigin')
    return true
  }
  const ok = hostOf(url) === location.host || EQ.hosts.get(hostOf(url)) === true
  if (ok) { a.crossOrigin = 'anonymous'; return true }
  if (!EQ.hosts.has(hostOf(url))) corsOK(url)
  const show = episodes.find((e) => e.audio === url)?.show
  const name = showsById.get(show)?.name || hostOf(url)
  if (!EQ.warned.has(name)) { EQ.warned.add(name); toast(`Skipped ${name} while EQ is on — its server doesn’t allow EQ. Reload the page to hear it again.`) }
  return false
}
const dB = (v) => (v < 0 ? v * 26 : v * 6) // -1..1 → -26..+6 dB
function eqApply() {
  for (const [k, id] of [['b', 'eq-b'], ['m', 'eq-m'], ['t', 'eq-t']]) { $(id).value = String(Math.round(EQ.g[k] * 100)); $(`${id}v`).textContent = EQ.g[k] <= -0.99 ? 'kill' : `${EQ.g[k] > 0 ? '+' : ''}${dB(EQ.g[k]).toFixed(0)} dB` }
  if (!EQ.low) return
  EQ.low.gain.value = dB(EQ.g.b); EQ.mid.gain.value = dB(EQ.g.m); EQ.high.gain.value = dB(EQ.g.t)
}
function eqGraph() {
  if (EQ.ac) return true
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false
  const ac = new AC()
  EQ.low = ac.createBiquadFilter(); EQ.low.type = 'lowshelf'; EQ.low.frequency.value = 180
  EQ.mid = ac.createBiquadFilter(); EQ.mid.type = 'peaking'; EQ.mid.frequency.value = 1200; EQ.mid.Q.value = 0.8
  EQ.high = ac.createBiquadFilter(); EQ.high.type = 'highshelf'; EQ.high.frequency.value = 5000
  EQ.low.connect(EQ.mid); EQ.mid.connect(EQ.high); EQ.high.connect(ac.destination)
  EQ.ac = ac; eqApply(); return true
}
async function eqRoute(a) {
  if (EQ.routed.has(a)) return true
  const url = a.currentSrc || a.src
  if (url && !(await corsOK(url))) return false
  try {
    if (url && a.crossOrigin !== 'anonymous') {
      // reload this source in CORS mode, keeping its place
      const at = a.currentTime, wasPlaying = !a.paused
      a.crossOrigin = 'anonymous'; a.src = url
      await new Promise((res) => { a.addEventListener('loadedmetadata', res, { once: true }); setTimeout(res, 6000) })
      try { a.currentTime = at } catch { /* */ }
      if (wasPlaying) a.play().catch(() => {})
    } else a.crossOrigin = 'anonymous'
    const src = EQ.ac.createMediaElementSource(a), gain = EQ.ac.createGain()
    src.connect(gain); gain.connect(EQ.low)
    EQ.routed.set(a, { src, gain })
    deckOut(MP.decks.indexOf(a))
    return true
  } catch (e) { console.warn('EQ routing failed', e); return false }
}
async function eqEngage() {
  if (EQ.on) return
  if (!eqGraph()) { $('eq-note').textContent = 'This browser can’t do EQ.'; return }
  EQ.on = true
  if (EQ.ac.state === 'suspended') EQ.ac.resume().catch(() => {})
  // check every show's server once
  const urls = [...new Map(episodes.map((e) => [hostOf(e.audio), e.audio])).values()]
  $('eq-note').textContent = 'Checking which shows allow EQ…'
  await Promise.all(urls.map(corsOK))
  const okShows = [...new Set(episodes.filter((e) => EQ.hosts.get(hostOf(e.audio))).map((e) => showsById.get(e.show)?.name).filter(Boolean))]
  const noShows = [...new Set(episodes.filter((e) => !EQ.hosts.get(hostOf(e.audio))).map((e) => showsById.get(e.show)?.name).filter(Boolean))]
  const playing = MP.decks.filter((a) => a.src)
  for (const a of MP.decks) await eqRoute(a)
  const live = MP.decks.some((a) => EQ.routed.has(a)) || !playing.length
  $('eq-note').textContent = !okShows.length ? 'None of the shows’ servers allow EQ, so it can’t change the sound — sorry.'
    : `EQ works on your mix for ${okShows.join(', ')}.${noShows.length ? ` Not for ${noShows.join(', ')} (their servers don’t allow it).` : ''}${live ? '' : ' Start your mix to hear it.'}`
  if (!MP.playing) $('eq-note').textContent += ' EQ applies to the mix player, not single episodes.'
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) $('eq-note').textContent += ' On iPhone, if the music stops when the screen locks, set EQ to Flat and reload.'
}
for (const [k, id] of [['b', 'eq-b'], ['m', 'eq-m'], ['t', 'eq-t']]) {
  $(id).addEventListener('input', (e) => { EQ.g[k] = Number(e.target.value) / 100; if (Math.abs(EQ.g[k]) < 0.04) EQ.g[k] = 0; store.write('eq', EQ.g); eqApply(); eqEngage() })
  $(id).addEventListener('dblclick', () => { EQ.g[k] = 0; store.write('eq', EQ.g); eqApply() })
}
$('eq-flat').addEventListener('click', () => { EQ.g = { b: 0, m: 0, t: 0 }; store.write('eq', EQ.g); eqApply() })
eqApply()
// starting the mix with a saved EQ that isn't flat turns it on
document.addEventListener('click', (e) => { if ((EQ.g.b || EQ.g.m || EQ.g.t) && !EQ.on && e.target.closest('#mix-play, #mix-fab, #mb-toggle, [data-mixload]')) setTimeout(eqEngage, 300) }, true)

// The floating "Play my mix" button steps aside while Mix Me Up's own Play button is on screen
{
  let inView = false
  const fab = $('mix-fab')
  new IntersectionObserver((es) => { inView = es.some((e) => e.isIntersecting); fab.classList.toggle('tucked', inView) }, { threshold: 0.4 }).observe($('mix-play'))
}
// the "warm-up → peak → cool-down" explainer only while the mix is empty
new MutationObserver(() => { const sub = document.querySelector('#mix-section .crate-sub'); if (sub) sub.hidden = MIX.tracks.length > 0 }).observe($('mix-list'), { childList: true })

// ---------- Visuals on the TV ----------
// Casting and AirPlay send only the sound; the visuals are drawn on this device.
// Mirroring the screen sends both, so: keep the screen awake while a visual
// screen is up (the mirror would stop if the phone locks) and show how to mirror.
const WAKE = { lock: null }
async function wakeOn() {
  if (!('wakeLock' in navigator) || WAKE.lock || document.hidden) return
  try { WAKE.lock = await navigator.wakeLock.request('screen'); WAKE.lock.addEventListener('release', () => { WAKE.lock = null }) } catch { /* not allowed now */ }
}
function wakeOff() { try { WAKE.lock?.release() } catch { /* */ } WAKE.lock = null }
const visualsUp = () => !SV.stage.hidden || MW.open
new MutationObserver(() => (visualsUp() ? wakeOn() : wakeOff())).observe(SV.stage, { attributes: true, attributeFilter: ['hidden'] })
new MutationObserver(() => (visualsUp() ? wakeOn() : wakeOff())).observe($('mixwin'), { attributes: true, attributeFilter: ['hidden', 'class'] })
document.addEventListener('visibilitychange', () => { if (!document.hidden && visualsUp()) wakeOn() })
function mirrorHelp() {
  const ua = navigator.userAgent
  const apple = /iPhone|iPad|iPod/.test(ua), mac = /Macintosh/.test(ua) && !('ontouchend' in document), android = /Android/.test(ua)
  const steps = apple ? [
    'Swipe down from the top-right corner to open Control Center.',
    'Tap Screen Mirroring (the two overlapping rectangles) and choose your TV.',
    'Come back here and open Stage view, or the mix window. Turn the phone sideways to fill the TV.',
    'The screen stays on by itself while the visuals are up. Sound plays through the TV and soundbar.',
  ] : mac ? [
    'Click Control Center in the menu bar, then Screen Mirroring, and choose your TV.',
    'Open Stage view here and press F for full screen.',
  ] : android ? [
    'Pull down the quick settings and tap Smart View / Cast / Screen cast (the name depends on the phone), then choose your TV.',
    'Come back here, open Stage view and turn the phone sideways.',
  ] : [
    'In Chrome, open the ⋮ menu → Cast… → Sources → Cast tab, then choose your TV.',
    'Open Stage view here and press F for full screen.',
  ]
  $('ch-title').textContent = 'Visuals on your TV'
  $('ch-lead').textContent = 'Casting and AirPlay send only the music, because the visuals are drawn on this device. Mirroring your screen sends both.'
  $('ch-steps').innerHTML = steps.map((x) => `<li>${esc(x)}</li>`).join('') +
    `<li>Or open the site on the TV itself, in its web browser: <b>${esc(location.host + location.pathname.replace(/index\.html$/, ''))}tv</b> — the TV then draws the visuals.</li>`
  $('cast-help').showModal()
  $('cast-help').addEventListener('close', () => { $('ch-title').textContent = 'Can’t see your TV or speaker?' }, { once: true })
}

// ---------- Power · Cruise · Chill library ----------
// Every track from every show that has a beat map, measured once (energy and
// tempo, cached on this device) and sorted into three libraries. Each mode plays
// nonstop from its own library with beat-matched blends, topping itself up.
const LIB = { power: [], cruise: [], chill: [], ready: false, tab: store.read('lib-tab', 'power'), shown: 5, cache: store.read('featcache', {}) }
// splits come from this library itself: the softest ~third is Chill, the
// hardest ~third Power; tempo nudges the tracks near a split
const CUT = { lo: 0.155, hi: 0.18 }
function modeOf(f) {
  if (!f) return null
  const e = f.energy + ((f.bpm || 128) - 128) * 0.0008
  return e >= CUT.hi ? 'power' : e < CUT.lo ? 'chill' : 'cruise'
}
const libOk = (t) => epOf(t)?.beats && !t.moment && t.title.length > 6 && !/^(?:track|id)\s*\d*$/i.test(t.title.trim()) && t.end - t.start >= 90
async function buildLibrary() {
  const pool = allTracks().filter(libOk)
  for (const t of pool) { const c = LIB.cache[t.id]; if (c && !MIX.feats.has(t.id)) MIX.feats.set(t.id, { bpm: c[0], energy: c[1] }) }
  let n = 0
  for (const t of pool) {
    if (!MIX.feats.has(t.id)) { await features(t); if (++n % 25 === 0) { sortLibrary(pool); await new Promise((r) => setTimeout(r, 0)) } }
  }
  sortLibrary(pool)
  LIB.ready = true
  const keep = {}; for (const t of pool) { const f = MIX.feats.get(t.id); if (f) keep[t.id] = [f.bpm, Math.round(f.energy * 1000) / 1000] }
  try { store.write('featcache', keep) } catch { /* storage full */ }
  renderLib()
}
function sortLibrary(pool) {
  const es = pool.map((t) => MIX.feats.get(t.id)).filter(Boolean).map((f) => f.energy + ((f.bpm || 128) - 128) * 0.0008).sort((a, b) => a - b)
  if (es.length > 30) { CUT.lo = es[Math.floor(es.length * 0.33)]; CUT.hi = es[Math.floor(es.length * 0.67)] }
  LIB.power = []; LIB.cruise = []; LIB.chill = []
  const seen = new Set()
  for (const t of pool) { const m = modeOf(MIX.feats.get(t.id)); if (!m || isBlocked(t) || seen.has(songKey(t))) continue; seen.add(songKey(t)); LIB[m].push(t) }
  modeCards(); renderLib()
}
function modeCards() {
  document.querySelectorAll('[data-count]').forEach((el) => { const k = el.dataset.count, n = LIB[k].length; el.textContent = n ? `${n} tracks` : LIB.ready ? 'No tracks yet' : 'Sorting tracks…' })
  document.querySelectorAll('.mode-card').forEach((c) => c.classList.toggle('on', MP.playing && MODE.on === c.dataset.mode))
}
function renderLib() {
  const list = LIB[LIB.tab]
  document.querySelectorAll('[data-libtab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.libtab === LIB.tab)))
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>'
  $('lib-list').innerHTML = list.length ? list.slice(0, LIB.shown).map((t, n) => {
    const f = MIX.feats.get(t.id)
    return `<li><button type="button" data-libplay="${n}"><span class="lt">${esc(cleanTitle(t))}</span><span class="lm">${esc(showsById.get(t.show)?.name || '')}${f?.bpm ? ` · ~${f.bpm} BPM` : ''}</span><span class="lp">${PLAY}</span></button></li>`
  }).join('') : `<li class="lib-empty">${LIB.ready ? 'Nothing here yet — more arrives with each hourly update.' : 'Measuring tracks…'}</li>`
  $('lib-more').hidden = list.length <= LIB.shown
}
function modeQueue(kind, first, already = []) {
  const taken = new Set(already.map(songKey)); if (first) taken.add(songKey(first))
  const pool = LIB[kind].filter((t) => !taken.has(songKey(t)) && !isBlocked(t) && !PLAYED.has(songKey(t)))
  const src = pool.length >= 6 ? pool : LIB[kind].filter((t) => !taken.has(songKey(t)) && !isBlocked(t))
  const bag = src.slice().sort(() => Math.random() - 0.5)
  const out = first ? [first] : []
  let last = first || already[already.length - 1]
  while (out.length < 12 && bag.length) {
    // next: the closest tempo among a few random picks, never the same show twice in a row
    const lb = MIX.feats.get(last?.id)?.bpm || 128
    const cand = bag.slice(0, 8).filter((t) => t.show !== last?.show)
    const pick = (cand.length ? cand : bag.slice(0, 8)).sort((a, b) => Math.abs((MIX.feats.get(a.id)?.bpm || lb) - lb) - Math.abs((MIX.feats.get(b.id)?.bpm || lb) - lb))[0]
    bag.splice(bag.indexOf(pick), 1); out.push(pick); last = pick
  }
  return out.map((t) => ({ ...t, xf: { power: 4, cruise: 8, chill: 16 }[kind] }))
}
const PLAYED = new Set()
function playMode(kind, first) {
  if (!LIB[kind].length) { toast(LIB.ready ? `No ${MODE_NAMES[kind]} tracks yet` : 'Still measuring tracks — one moment…'); return }
  MODE.on = kind; modeButtons()
  const q = modeQueue(kind, first || null)
  const pa = podigeeApp(); if (pa && !pa.player.media.paused) pa.player.pause()
  mixPlay(0, q)
  openMixWindow({ name: MODE_NAMES[kind], artists: [], genres: [] })
  modeCards()
}
// keep the stream going: top up before it runs out
setInterval(() => {
  if (!MP.playing || !MODE.on) return
  const t = MP.list[MP.i]; if (t) PLAYED.add(songKey(t))
  if (MP.list.length - MP.i <= 3) MP.list.push(...modeQueue(MODE.on, null, MP.list))
}, 4000)
document.querySelector('.mode-cards').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (!b) return; if (MP.playing && MODE.on) { setMode(b.dataset.mode); openMixWindow({ name: MODE_NAMES[b.dataset.mode] }) } else playMode(b.dataset.mode) })
document.querySelector('.lib-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-libtab]'); if (!b) return; LIB.tab = b.dataset.libtab; LIB.shown = 5; store.write('lib-tab', LIB.tab); renderLib() })
$('lib-list').addEventListener('click', (e) => { const b = e.target.closest('[data-libplay]'); if (b) playMode(LIB.tab, LIB[LIB.tab][Number(b.dataset.libplay)]) })
$('lib-more').addEventListener('click', () => { LIB.shown += 15; renderLib() })

// ---------- TV link: the TV's browser plays music and visuals, the phone is the remote ----------
// Casting and AirPlay carry only sound. Instead, open the site in the TV's own
// browser: it shows a code; type it on the phone and the two talk through a
// public relay (ntfy.sh) — the phone sends what to play, the TV plays it with
// its own visuals and says what's on. Only track/episode ids and commands are sent.
const RELAY = 'https://ntfy.sh/'
const LINK = { code: '', es: null, last: '', sentAt: 0, unlocked: false, pending: null }
const linkTopic = (code, ch) => `afterglowing-${code.toLowerCase()}-${ch}`
function relaySend(code, ch, msg) { return fetch(RELAY + linkTopic(code, ch), { method: 'POST', body: JSON.stringify(msg) }).catch(() => null) }
function relayListen(code, ch, onMsg) {
  const es = new EventSource(RELAY + linkTopic(code, ch) + '/sse')
  es.onmessage = (e) => { try { const d = JSON.parse(e.data); if (d.event && d.event !== 'message') return; onMsg(JSON.parse(d.message)) } catch { /* not ours */ } }
  return es
}
const trackById = (id) => allTracks().find((t) => t.id === id)

if (IS_TV && !isReceiver) {
  // ----- TV side -----
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = store.read('tv-code', '')
  if (!/^[A-Z2-9]{6}$/.test(code)) { code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (v) => ABC[v % ABC.length]).join(''); store.write('tv-code', code) }
  LINK.code = code
  $('tl-code').textContent = code; $('tv-link').hidden = false
  const unlock = () => {
    if (LINK.unlocked) return
    LINK.unlocked = true; $('tl-sound').hidden = true
    for (const a of MP.decks) { a.muted = true; a.play().then(() => { a.pause(); a.muted = false; a.dataset.unlocked = '1' }).catch(() => { a.muted = false }) }
    if (LINK.pending) { const m = LINK.pending; LINK.pending = null; tvRun(m) }
  }
  $('tl-sound').addEventListener('click', unlock)
  document.addEventListener('keydown', unlock, { once: true }); document.addEventListener('pointerdown', unlock, { once: true })
  setTimeout(() => $('tl-sound').focus({ preventScroll: true }), 800)
  const status = () => {
    const mix = MP.playing, t = mix ? MP.list[MP.i] : null
    const now = mix ? `${MODE_NAMES[MODE.on] || 'Mix'} · ${t ? cleanTitle(t) : ''}` : current ? `${current.title}${segs.kind === 'track' && segs.list?.[segs.i] ? ` · ${segs.list[segs.i].title}` : ''}` : 'Ready'
    const playing = mix ? !MP.paused : isPlaying()
    const st = JSON.stringify({ now, playing, mode: mix ? MODE.on : null })
    if (st === LINK.last || performance.now() - LINK.sentAt < 1500) return
    LINK.last = st; LINK.sentAt = performance.now(); relaySend(code, 'st', JSON.parse(st))
  }
  setInterval(status, 2000)
  function tvRun(m) {
    if (!LINK.unlocked && ['mode', 'track', 'ep'].includes(m.t)) { LINK.pending = m; $('tl-s').textContent = 'Your phone sent something to play — press OK on the remote to switch on the sound.'; return }
    if (m.t === 'hello') { LINK.last = ''; $('tl-s').textContent = 'Phone linked. Pick something on your phone.'; setTimeout(() => { $('tv-link').classList.add('small') }, 4000); status(); return }
    if (m.t === 'mode' || m.t === 'track') {
      const go = () => { const tr = m.id ? trackById(m.id) : null; if (MP.playing && MODE.on && !tr) setMode(m.kind); else playMode(m.kind, tr) }
      if (!LIB.ready && !LIB[m.kind].length) { $('tl-s').textContent = 'Sorting tracks on the TV — starting in a moment…'; const iv = setInterval(() => { if (LIB[m.kind].length) { clearInterval(iv); go() } }, 1000) } else go()
    } else if (m.t === 'ep') {
      const ep = episodes.find((x) => x.id === m.id); if (!ep) return
      if (MP.playing) { mixStop(); closeMixWindow() }
      if (m.at) positions[ep.id] = { t: m.at, d: ep.duration || 0 }
      select(ep, { autoplay: true }); setTimeout(openStage, 600)
    } else if (m.t === 'toggle') { if (MP.playing) $('mw-toggle').click(); else togglePlay() }
    else if (m.t === 'next') { if (MP.playing) mixNext(); else D.next.click() }
    else if (m.t === 'prev') { if (MP.playing) mixPlay(Math.max(0, MP.i - 1), MP.list); else D.prev.click() }
    setTimeout(status, 1200)
  }
  relayListen(code, 'cmd', tvRun)
  window.tvLinkDialog = () => toast('This is the TV — link it from your phone with the code shown here')
} else {
  // ----- phone side -----
  const bar = $('tv-bar')
  function linkStart(code) {
    LINK.code = code; store.write('tv-link', code)
    LINK.es?.close()
    LINK.es = relayListen(code, 'st', (m) => {
      $('tvb-now').textContent = m.now || 'Linked'; bar.classList.toggle('paused', !m.playing); LINK.heard = true
      bar.querySelector('[data-tv=toggle]').innerHTML = m.playing ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>'
    })
    bar.hidden = false; $('tvb-now').textContent = 'Linking…'; LINK.heard = false
    relaySend(code, 'cmd', { t: 'hello' })
    setTimeout(() => { if (!LINK.heard && LINK.code === code) $('tvb-now').textContent = 'No answer yet — is the site open on the TV with this code?' }, 9000)
  }
  function linkStop() { LINK.es?.close(); LINK.es = null; LINK.code = ''; store.write('tv-link', ''); bar.hidden = true; toast('TV unlinked — playing here again') }
  window.tvLinkDialog = function tvLinkDialog() {
    const d = $('tvl-dlg')
    $('tvl-url').textContent = `${location.host}${location.pathname.replace(/index\.html$/, '')}tv`
    $('tvl-code').value = LINK.code || ''
    d.returnValue = ''; d.showModal(); setTimeout(() => $('tvl-code').focus(), 50)
    d.onclose = () => {
      if (d.returnValue === 'mirror') { mirrorHelp(); return }
      if (d.returnValue !== 'link') return
      const c = $('tvl-code').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!/^[A-Z2-9]{6}$/.test(c)) { toast('The code is the 6 letters and numbers shown on the TV'); return }
      linkStart(c); toast('Linking to the TV…')
    }
  }
  const send = (m) => { if (LINK.code) relaySend(LINK.code, 'cmd', m) }
  // while linked, playing anything goes to the TV instead
  document.addEventListener('click', (e) => {
    if (!LINK.code) return
    const mode = e.target.closest('.mode-card[data-mode]'), lib = e.target.closest('[data-libplay]'), ep = e.target.closest('[data-play]'), mw = e.target.closest('#mw-power, #mw-cruise, #mw-chill')
    if (!mode && !lib && !ep && !mw) return
    e.preventDefault(); e.stopPropagation()
    if (mode) send({ t: 'mode', kind: mode.dataset.mode })
    else if (mw) send({ t: 'mode', kind: mw.id.slice(3) })
    else if (lib) send({ t: 'track', kind: LIB.tab, id: LIB[LIB.tab][Number(lib.dataset.libplay)]?.id })
    else if (ep) send({ t: 'ep', id: ep.dataset.play, at: positions[ep.dataset.play]?.t || 0 })
    toast('Sent to the TV')
  }, true)
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tv]'); if (!b) return
    const k = b.dataset.tv
    if (k === 'off') linkStop()
    else if (k === 'voice') voiceListen()
    else send({ t: k })
  })
  // voice commands steer the TV while linked
  const localVoice = voiceCommand
  window.__voiceLocal = localVoice
  VOICE.route = (said) => {
    if (!LINK.code) return false
    const t = said.toLowerCase()
    const kind = /\b(power|harder|hard|pump|energy)\b/.test(t) ? 'power' : /\b(cruise|cruising|crews|middle|steady|groove)\b/.test(t) ? 'cruise' : /\b(chill|chilled|cool|calm|relax|slow)\b/.test(t) ? 'chill' : null
    if (kind) send({ t: 'mode', kind })
    else if (/\b(next|skip)\b/.test(t)) send({ t: 'next' })
    else if (/\b(back|previous)\b/.test(t)) send({ t: 'prev' })
    else if (/\b(pause|stop|play|resume)\b/.test(t)) send({ t: 'toggle' })
    const heard = $('voice-heard'); heard.textContent = `“${said.trim()}” → TV`; heard.hidden = false; setTimeout(() => { heard.hidden = true }, 2600)
    toast(`TV: “${said.trim()}”`)
    return true
  }
  if (/^[A-Z2-9]{6}$/.test(store.read('tv-link', ''))) linkStart(store.read('tv-link', ''))
}
