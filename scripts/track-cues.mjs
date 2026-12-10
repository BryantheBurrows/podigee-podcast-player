// Finds where one track hands over to the next in a DJ mix.
//
// Every half second we take a spectrum of the audio and keep two things: its
// overall shape (16 log-spaced bands, roughly "timbre") and its harmony (12
// pitch classes, roughly "key"). Inside one track these stay fairly similar; a
// new track changes them. A novelty curve (Foote's checkerboard kernel over a
// self-similarity matrix) peaks at those changes. When the show publishes how
// many tracks it played, we place exactly that many boundaries at the strongest
// peaks near where they would be expected; otherwise we pick clear peaks.

export const FEATURE_HOP_SEC = 0.5
const POOL = 4 // pool 4 half-second frames → 2 s resolution for the analysis
const STEP = FEATURE_HOP_SEC * POOL
const TYPICAL_TRACK_SEC = 255 // about 4¼ minutes per track in these radio shows

// --- feature extraction, fed sample by sample ----------------------------
export function createFeatureExtractor(rate) {
  const N = 2048
  const hop = Math.round(rate * FEATURE_HOP_SEC)
  const buf = new Float64Array(N)
  let pos = 0, sinceHop = 0, filled = 0
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
  const re = new Float64Array(N), im = new Float64Array(N)
  // band edges (bins) from 40 Hz to just under Nyquist, log spaced
  const nyq = rate / 2, binHz = rate / N
  const edges = Array.from({ length: 17 }, (_, i) => Math.max(1, Math.round((40 * Math.pow((nyq * 0.95) / 40, i / 16)) / binHz)))
  const pc = new Int8Array(N / 2).fill(-1)
  for (let k = 1; k < N / 2; k++) { const f = k * binHz; if (f >= 80 && f <= 2000) pc[k] = ((Math.round(12 * Math.log2(f / 440)) % 12) + 12) % 12 }
  const frames = []
  function analyseFrame() {
    for (let i = 0; i < N; i++) { re[i] = buf[(pos + i) % N] * win[i]; im[i] = 0 }
    fft(re, im)
    const bands = new Float32Array(16), chroma = new Float32Array(12)
    for (let b = 0; b < 16; b++) {
      let e = 0
      for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]); k++) e += re[k] * re[k] + im[k] * im[k]
      bands[b] = Math.log(1e-9 + e)
    }
    for (let k = 1; k < N / 2; k++) if (pc[k] >= 0) chroma[pc[k]] += Math.sqrt(re[k] * re[k] + im[k] * im[k])
    let s = 0; for (const v of chroma) s += v
    if (s > 0) for (let c = 0; c < 12; c++) chroma[c] /= s
    frames.push({ bands, chroma })
  }
  return {
    push(x) {
      buf[pos] = x; pos = (pos + 1) % N
      if (filled < N) filled++
      if (++sinceHop >= hop) { sinceHop = 0; if (filled >= N) analyseFrame() }
    },
    frames,
  }
}

function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr
      }
    }
  }
}

// --- novelty -------------------------------------------------------------
function pooledVectors(frames) {
  const T = Math.floor(frames.length / POOL)
  const D = 28
  const X = Array.from({ length: T }, () => new Float64Array(D))
  for (let t = 0; t < T; t++) {
    for (let p = 0; p < POOL; p++) {
      const f = frames[t * POOL + p]
      for (let b = 0; b < 16; b++) X[t][b] += f.bands[b] / POOL
      for (let c = 0; c < 12; c++) X[t][16 + c] += f.chroma[c] / POOL
    }
  }
  // standardise each dimension, weight harmony a little above timbre
  for (let d = 0; d < D; d++) {
    let m = 0; for (const x of X) m += x[d]; m /= T || 1
    let v = 0; for (const x of X) v += (x[d] - m) ** 2; const sd = Math.sqrt(v / (T || 1)) || 1
    const w = d >= 16 ? 1.25 : 1
    for (const x of X) x[d] = ((x[d] - m) / sd) * w
  }
  for (const x of X) { let n = 0; for (const v of x) n += v * v; n = Math.sqrt(n) || 1; for (let d = 0; d < D; d++) x[d] /= n }
  return X
}

function noveltyCurve(X, L) {
  const T = X.length
  const sim = (a, b) => { const A = X[a], B = X[b]; let s = 0; for (let d = 0; d < A.length; d++) s += A[d] * B[d]; return s }
  const g = (i) => Math.exp(-0.5 * ((i / (L * 0.5)) ** 2))
  const nov = new Float64Array(T)
  for (let t = L; t < T - L; t++) {
    let s = 0
    for (let a = -L; a < L; a++) {
      for (let b = -L; b < L; b++) {
        const sign = (a < 0) === (b < 0) ? 1 : -1
        s += sign * g(a + 0.5) * g(b + 0.5) * sim(t + a, t + b)
      }
    }
    nov[t] = Math.max(0, s)
  }
  // smooth and scale to 0..1
  const out = new Float64Array(T)
  for (let t = 0; t < T; t++) { let s = 0, n = 0; for (let k = -2; k <= 2; k++) if (nov[t + k] !== undefined) { s += nov[t + k]; n++ } out[t] = s / n }
  let mx = 0; for (const v of out) mx = Math.max(mx, v)
  if (mx > 0) for (let t = 0; t < T; t++) out[t] /= mx
  return out
}

// --- choosing boundaries ---------------------------------------------------
function placeKnown(nov, n) {
  // n tracks → n-1 boundaries, each near its expected spot, at strong novelty
  const T = nov.length, slot = T / n, k = n - 1
  const minGap = Math.max(20, Math.floor(slot * 0.4))
  const lambda = 0.9
  const NEG = -1e9
  let prev = new Float64Array(T).fill(NEG)
  const back = Array.from({ length: k }, () => new Int32Array(T).fill(-1))
  for (let j = 0; j < k; j++) {
    const cur = new Float64Array(T).fill(NEG)
    const exp = (j + 1) * slot
    // running best of the previous layer up to t - minGap
    let bestVal = j === 0 ? 0 : NEG, bestAt = -1
    for (let t = minGap; t < T - minGap; t++) {
      if (j > 0) { const c = t - minGap; if (c >= 0 && prev[c] > bestVal) { bestVal = prev[c]; bestAt = c } }
      if (bestVal <= NEG / 2) continue
      const pen = lambda * ((t - exp) / slot) ** 2
      cur[t] = bestVal + nov[t] - pen
      back[j][t] = bestAt
    }
    prev = cur
  }
  let t = -1, best = NEG
  for (let i = 0; i < T; i++) if (prev[i] > best) { best = prev[i]; t = i }
  if (t < 0) return null
  const cuts = []
  for (let j = k - 1; j >= 0 && t >= 0; j--) { cuts.unshift(t); t = back[j][t] }
  return cuts.length === k ? cuts : null
}

function placeUnknown(nov) {
  const T = nov.length
  const R = 30 // ±60 s must be the local peak
  const mean = nov.reduce((a, b) => a + b, 0) / (T || 1)
  const sd = Math.sqrt(nov.reduce((a, b) => a + (b - mean) ** 2, 0) / (T || 1))
  const thr = mean + 0.5 * sd
  const peaks = []
  for (let t = R; t < T - R; t++) {
    if (nov[t] < thr) continue
    let isMax = true
    for (let k = -R; k <= R; k++) if (nov[t + k] > nov[t]) { isMax = false; break }
    if (isMax) peaks.push(t)
  }
  // tracks in these shows run about 2–7 minutes: fill long gaps with their best point
  const MIN = 60, MAX = 210
  const cuts = []
  let last = 0
  for (const p of [...peaks, T]) {
    while (p - last > MAX) {
      let bt = last + MIN, bv = -1
      for (let t = last + MIN; t < Math.min(T - MIN, last + MAX); t++) if (nov[t] > bv) { bv = nov[t]; bt = t }
      if (bv < 0) break
      cuts.push(bt); last = bt
    }
    if (p < T && p - last >= MIN) { cuts.push(p); last = p }
  }
  return cuts
}

// frames → cue starts in seconds (first is 0)
export function detectCues(frames, { expectedTracks } = {}) {
  const X = pooledVectors(frames)
  if (X.length < 120) return null // under four minutes: nothing to split
  const nov = noveltyCurve(X, 20)
  let cuts = null, method = 'detected'
  if (expectedTracks && expectedTracks >= 3 && expectedTracks <= 80) { cuts = placeKnown(nov, expectedTracks); method = 'list' }
  if (!cuts) {
    // no tracklist: clear changes, plus a count from the usual track length,
    // so same-key handovers (which change little) still get a boundary
    const clear = placeUnknown(nov)
    const n = Math.max(clear.length + 1, Math.round((X.length * STEP) / TYPICAL_TRACK_SEC))
    cuts = placeKnown(nov, n) || clear
    method = 'estimated'
  }
  return { cues: [0, ...cuts.map((t) => Math.round(t * STEP))], method }
}
