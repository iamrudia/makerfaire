// 효과음(파일 없이 Web Audio로 직접 합성)과 폭죽 효과
let ctx = null;
let muted = false;

export function initAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}
export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }

function ready() { return ctx && !muted; }

// 기본 음 하나
function tone({ freq = 440, to = null, type = 'sine', dur = 0.15, vol = 0.2, delay = 0 }) {
  if (!ready()) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// 잡음(폭발음)
function noise({ dur = 0.5, vol = 0.35, delay = 0, cutoff = 1800 }) {
  if (!ready()) return;
  const t = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(t);
}

export const sfx = {
  click: () => tone({ freq: 520, to: 1100, type: 'square', dur: 0.09, vol: 0.12 }),            // 뿅
  pick: () => { tone({ freq: 660, type: 'triangle', dur: 0.12 }); tone({ freq: 990, type: 'triangle', dur: 0.18, delay: 0.08 }); },
  tick: () => tone({ freq: 880, type: 'sine', dur: 0.05, vol: 0.08 }),                          // 측정중 째깍
  scan: () => tone({ freq: 300, to: 1200, type: 'sawtooth', dur: 0.35, vol: 0.06 }),            // 분석 스캔
  fanfare: () => {                                                                              // 빠바밤~
    [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, type: 'triangle', dur: 0.22, vol: 0.18, delay: i * 0.11 }));
    tone({ freq: 1047, type: 'square', dur: 0.5, vol: 0.08, delay: 0.44 });
  },
  sparkle: () => [1319, 1568, 2093, 1760].forEach((f, i) => tone({ freq: f, type: 'sine', dur: 0.12, vol: 0.07, delay: i * 0.06 })),
  whistle: (delay = 0) => tone({ freq: 500, to: 1500, type: 'sine', dur: 0.45, vol: 0.05, delay }),
  boom: (delay = 0) => noise({ dur: 0.6, vol: 0.4, delay }),
};

// ---------- 폭죽 ----------
let canvas = null;
let c2d = null;
let particles = [];
let rockets = [];
let animating = false;

function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.className = 'fireworks';
  document.body.appendChild(canvas);
  c2d = canvas.getContext('2d');
  const resize = () => {
    canvas.width = window.innerWidth * devicePixelRatio;
    canvas.height = window.innerHeight * devicePixelRatio;
  };
  resize();
  window.addEventListener('resize', resize);
}

function launch() {
  const W = canvas.width, H = canvas.height;
  rockets.push({
    x: W * (0.15 + Math.random() * 0.7),
    y: H,
    vy: -(H * 0.018 + Math.random() * H * 0.006),
    targetY: H * (0.15 + Math.random() * 0.3),
    hue: Math.floor(Math.random() * 360),
  });
  sfx.whistle();
}

function explode(r) {
  const n = 70 + Math.floor(Math.random() * 40);
  const speed = canvas.width * 0.006;
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n;
    const s = speed * (0.4 + Math.random() * 0.8);
    particles.push({
      x: r.x, y: r.y,
      vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: 1,
      decay: 0.012 + Math.random() * 0.012,
      hue: (r.hue + Math.random() * 50) % 360,
      size: devicePixelRatio * (2 + Math.random() * 2),
    });
  }
  sfx.boom();
}

function frame() {
  c2d.globalCompositeOperation = 'destination-out';
  c2d.fillStyle = 'rgba(0,0,0,0.25)';
  c2d.fillRect(0, 0, canvas.width, canvas.height);
  c2d.globalCompositeOperation = 'lighter';

  for (const r of rockets) {
    r.y += r.vy;
    c2d.fillStyle = `hsl(${r.hue} 100% 75%)`;
    c2d.beginPath();
    c2d.arc(r.x, r.y, 3 * devicePixelRatio, 0, Math.PI * 2);
    c2d.fill();
    if (r.y <= r.targetY) { r.done = true; explode(r); }
  }
  rockets = rockets.filter((r) => !r.done);

  for (const p of particles) {
    p.x += p.vx; p.y += p.vy;
    p.vx *= 0.98; p.vy = p.vy * 0.98 + canvas.height * 0.00012;
    p.life -= p.decay;
    c2d.fillStyle = `hsla(${p.hue} 100% 65% / ${Math.max(p.life, 0)})`;
    c2d.beginPath();
    c2d.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    c2d.fill();
  }
  particles = particles.filter((p) => p.life > 0);

  if (rockets.length || particles.length) requestAnimationFrame(frame);
  else { animating = false; c2d.clearRect(0, 0, canvas.width, canvas.height); }
}

// count발을 시간차를 두고 쏘아 올림
export function fireworks(count = 5) {
  ensureCanvas();
  for (let i = 0; i < count; i++) {
    setTimeout(() => {
      launch();
      if (!animating) { animating = true; requestAnimationFrame(frame); }
    }, i * 350 + Math.random() * 200);
  }
}
