// ─────────────────────────────────────────────────────────────────────────────
// Stand-in for the browser's SpeechRecognition, for browsers where it is missing or blocked
// (Brave, Firefox, some networks). Listens to the open mic, cuts the audio into phrases at
// pauses, and has the server's Whisper turn each phrase into text (/api/transcribe).
// It fires the same events, so TurnListener's turn-taking works unchanged, plus:
//   onspeechstart – the user began a phrase (its words arrive only after it ends)
//   onnothing     – that phrase had no words in it
// ─────────────────────────────────────────────────────────────────────────────

const RATE = 16000; // what Whisper uses
const SILENCE_MS = 600; // a pause this long ends a phrase
const PREROLL_MS = 400; // audio kept from before the phrase was noticed, so its first word isn't clipped
const MIN_VOICED_MS = 200; // shorter sounds are clicks and coughs
const MAX_PHRASE_MS = 25000;
const MIN_LEVEL = 0.012; // quietest level that can count as speech

export const canRecord =
  typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia && (window.AudioContext || window.webkitAudioContext));

let available = null;
/** Does the server have a Groq key? (Asked again next time if the answer was no or didn't arrive.) */
export function whisperAvailable() {
  available ??= fetch('/api/transcribe')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => Boolean(d?.available))
    .catch(() => false)
    .then((ok) => {
      if (!ok) available = null;
      return ok;
    });
  return available;
}

/** Float samples at `rate` → 16 kHz mono 16-bit WAV, base64. */
function wavBase64(blocks, rate) {
  const all = new Float32Array(blocks.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of blocks) {
    all.set(b, at);
    at += b.length;
  }
  const step = Math.max(1, rate / RATE);
  const outRate = Math.round(rate / step);
  const n = Math.floor(all.length / step);
  const bytes = new Uint8Array(44 + n * 2);
  const v = new DataView(bytes.buffer);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, outRate, true);
  v.setUint32(28, outRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const from = Math.floor(i * step);
    const to = Math.max(from + 1, Math.floor((i + 1) * step));
    let sum = 0;
    for (let k = from; k < to; k++) sum += all[k]; // average, so high notes don't fold into speech
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sum / (to - from))) * 32767, true);
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

export class WhisperRecognition {
  /** `mic()` → { ctx, stream }; stream is null until the user allows the mic. */
  constructor(mic) {
    this.mic = mic;
    this.lang = '';
    this._on = false;
    this._queue = Promise.resolve(); // phrases are transcribed in order
  }

  start() {
    this._on = true;
    this._attach();
  }

  abort() {
    this._on = false;
    clearTimeout(this._wait);
    if (this._proc) this._proc.onaudioprocess = null;
    [this._src, this._proc, this._mute].forEach((n) => n?.disconnect());
    this._src = this._proc = this._mute = null;
  }

  _attach() {
    if (!this._on) return;
    const { ctx, stream } = this.mic();
    if (!stream) {
      this._wait = setTimeout(() => this._attach(), 150);
      return;
    }
    this._src = ctx.createMediaStreamSource(stream);
    this._proc = ctx.createScriptProcessor(2048, 1, 1);
    this._mute = ctx.createGain(); // a processor only runs when connected to the output
    this._mute.gain.value = 0;
    this._src.connect(this._proc).connect(this._mute).connect(ctx.destination);

    const blockMs = (2048 / ctx.sampleRate) * 1000;
    const preroll = Math.ceil(PREROLL_MS / blockMs);
    let blocks = [];
    let talking = false;
    let voiced = 0;
    let quiet = 0;
    let floor = 0.004; // background noise, learned as we go
    this._proc.onaudioprocess = (e) => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0));
      const rms = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length);
      const loud = rms > Math.max(MIN_LEVEL, floor * 3);
      blocks.push(data);
      if (loud) {
        voiced += blockMs;
        quiet = 0;
        if (!talking && voiced >= MIN_VOICED_MS) {
          talking = true;
          this.onspeechstart?.();
        }
      } else {
        floor = Math.min(0.03, floor * 0.95 + rms * 0.05);
        quiet += blockMs;
      }
      if (talking && (quiet >= SILENCE_MS || blocks.length * blockMs >= MAX_PHRASE_MS)) {
        this._send(blocks, ctx.sampleRate);
        blocks = [];
        talking = false;
        voiced = quiet = 0;
      } else if (!talking && quiet >= 250) {
        voiced = 0;
        blocks = blocks.slice(-preroll);
      }
    };
  }

  _send(blocks, rate) {
    const audio = wavBase64(blocks, rate);
    this._queue = this._queue.then(async () => {
      if (!this._on) return;
      try {
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audio, mime: 'audio/wav', lang: this.lang }),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error(`Transcription error ${res.status}`);
        const text = (await res.json()).text?.trim();
        if (!this._on) return;
        if (!text) this.onnothing?.();
        else this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: true })] });
      } catch {
        if (this._on) this.onerror?.({ error: 'transcription' });
      }
    });
  }
}
