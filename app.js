// AI 얼굴 나이·성별 측정기
// 모든 처리는 브라우저 안에서만 이루어지며, 영상이나 사진을 저장하거나 서버로 보내지 않습니다.
import * as faceapi from './vendor/face-api.esm.js';
import { initAudio, sfx, setMuted, isMuted, SONG, playSong, stopSong, isSongPlaying } from './fx.js?v=8';
import { initBeauty, openBeauty } from './beauty.js?v=8';

const MEASURE_MS = 3000;   // 측정 시간(밀리초)
const MIN_SAMPLES = 5;     // 결과를 내기 위한 최소 추정 횟수
const MODEL_URL = './models';

const $ = (id) => document.getElementById(id);
const els = {
  intro: $('intro'), stage: $('stage'), result: $('result'),
  startBtn: $('startBtn'), status: $('status'),
  video: $('video'), overlay: $('overlay'), wrap: $('videoWrap'),
  loading: $('loading'), barFill: $('barFill'),
  measureBtn: $('measureBtn'), flipBtn: $('flipBtn'), stopBtn: $('stopBtn'),
  hint: $('hint'),
  genderValue: $('genderValue'), genderConf: $('genderConf'),
  ageValue: $('ageValue'), ageRange: $('ageRange'), comment: $('comment'),
  againBtn: $('againBtn'), beautyBtn: $('beautyBtn'), muteBtn: $('muteBtn'),
};

const detectorOptions = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 });

let stream = null;
let cameras = [];
let cameraIndex = 0;
let running = false;
let measuring = false;
let samples = [];
let measureStart = 0;
let lastTick = 0;
let paused = false;      // 매력 포인트 화면이 열려 있는 동안 얼굴 찾기 멈춤
let snapshot = null;     // 측정이 끝난 순간의 정지 화면 (메모리에만 보관)

// ---------- 1. 모델 불러오기 ----------
async function loadModels() {
  try {
    await faceapi.tf.setBackend('webgl').catch(() => faceapi.tf.setBackend('cpu'));
    await faceapi.tf.ready();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.ageGenderNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    ]);
    els.startBtn.disabled = false;
    els.startBtn.textContent = '📷 카메라 켜기';
  } catch (err) {
    console.error(err);
    setStatus(els.status, 'AI 모델을 불러오지 못했어요. 페이지를 새로고침해 주세요.', true);
    els.startBtn.textContent = '불러오기 실패';
  }
}

// ---------- 2. 카메라 ----------
async function startCamera() {
  stopStream();
  const cam = cameras[cameraIndex];
  const video = cam
    ? { deviceId: { exact: cam.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
    : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } };
  stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
  els.video.srcObject = stream;
  await new Promise((resolve) => {
    if (els.video.readyState >= 1) resolve();
    else els.video.onloadedmetadata = () => resolve();
  });
  await els.video.play();

  const { videoWidth: w, videoHeight: h } = els.video;
  els.overlay.width = w;
  els.overlay.height = h;
  els.wrap.style.aspectRatio = `${w} / ${h}`;

  // 노트북 웹캠(전면)은 거울처럼 보여 주기
  const facing = stream.getVideoTracks()[0].getSettings().facingMode;
  els.wrap.classList.toggle('mirror', facing !== 'environment');
}

function stopStream() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
}

async function onStart() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus(els.status, '이 브라우저는 카메라를 지원하지 않아요. 크롬이나 엣지에서 열어 주세요.', true);
    return;
  }
  initAudio();
  sfx.click();
  els.startBtn.disabled = true;
  setStatus(els.status, '카메라를 켜는 중…');
  try {
    await startCamera();
    // 권한을 받은 뒤에야 카메라 이름 목록을 얻을 수 있음
    cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const currentId = stream.getVideoTracks()[0].getSettings().deviceId;
    cameraIndex = Math.max(0, cameras.findIndex((c) => c.deviceId === currentId));
    els.flipBtn.hidden = cameras.length < 2;

    els.intro.hidden = true;
    els.stage.hidden = false;
    els.startBtn.blur();
    setStatus(els.status, '');
    running = true;
    loop();
  } catch (err) {
    console.error(err);
    const msg = err.name === 'NotAllowedError'
      ? '카메라 사용이 차단되어 있어요. 주소창 왼쪽의 자물쇠 아이콘에서 카메라를 허용해 주세요.'
      : err.name === 'NotFoundError'
        ? '연결된 카메라를 찾지 못했어요.'
        : '카메라를 켜지 못했어요. 다른 프로그램(줌, 팀즈 등)이 카메라를 쓰고 있는지 확인해 주세요.';
    setStatus(els.status, msg, true);
    els.startBtn.disabled = false;
  }
}

function onStop() {
  running = false;
  measuring = false;
  stopStream();
  els.loading.hidden = true;
  els.stage.hidden = true;
  els.result.hidden = true;
  els.intro.hidden = false;
}

async function onFlip() {
  if (cameras.length < 2) return;
  cameraIndex = (cameraIndex + 1) % cameras.length;
  try { await startCamera(); } catch (err) { console.error(err); }
}

// ---------- 3. 얼굴 찾기 반복 ----------
async function loop() {
  if (!running) return;
  if (els.video.readyState >= 2 && !paused) {
    try {
      const faces = await faceapi.detectAllFaces(els.video, detectorOptions).withAgeAndGender();
      draw(faces);
      if (measuring) collect(faces);
      else if (!els.result.hidden) els.hint.textContent = '결과가 나왔어요! 다른 친구도 측정해 보세요. (스페이스바)';
      else els.hint.textContent = faces.length
        ? '얼굴을 찾았어요! 측정하기를 누르세요. (스페이스바도 돼요)'
        : '얼굴을 찾는 중… 화면 가운데로 와 주세요.';
    } catch (err) {
      console.error(err);
    }
  }
  requestAnimationFrame(loop);
}

function draw(faces) {
  const ctx = els.overlay.getContext('2d');
  ctx.clearRect(0, 0, els.overlay.width, els.overlay.height);
  const main = largest(faces);
  for (const f of faces) {
    const { x, y, width, height } = f.detection.box;
    ctx.lineWidth = Math.max(3, els.overlay.width / 250);
    ctx.strokeStyle = f === main ? (measuring ? '#ffd43b' : '#51cf66') : 'rgba(255,255,255,.5)';
    roundRect(ctx, x, y, width, height, 16);
    ctx.stroke();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 여러 명이 찍혀도 가장 크게 보이는(가장 가까운) 얼굴 한 명만 측정
function largest(faces) {
  let best = null;
  for (const f of faces) if (!best || f.detection.box.area > best.detection.box.area) best = f;
  return best;
}

// ---------- 4. 측정 ----------
function onMeasure() {
  if (!running || measuring) return;
  sfx.click();
  measuring = true;
  samples = [];
  snapshot = null;
  measureStart = performance.now();
  els.result.hidden = true;
  els.loading.hidden = false;
  els.measureBtn.disabled = true;
  els.hint.textContent = '움직이지 말고 카메라를 바라봐 주세요.';
  tickProgress();
}

function tickProgress() {
  if (!measuring) return;
  const t = Math.min(1, (performance.now() - measureStart) / MEASURE_MS);
  els.barFill.style.width = `${t * 100}%`;
  if (performance.now() - lastTick > 250) { lastTick = performance.now(); sfx.tick(); }
  if (t >= 1) finishMeasure();
  else requestAnimationFrame(tickProgress);
}

function collect(faces) {
  const f = largest(faces);
  if (!f) return;
  // 남성일 확률로 통일해서 저장 (0 = 여성 쪽, 1 = 남성 쪽)
  const pMale = f.gender === 'male' ? f.genderProbability : 1 - f.genderProbability;
  samples.push({ age: f.age, pMale });
}

function finishMeasure() {
  measuring = false;
  els.loading.hidden = true;
  els.barFill.style.width = '0';
  els.measureBtn.disabled = false;

  if (samples.length < MIN_SAMPLES) {
    els.hint.textContent = '얼굴을 충분히 보지 못했어요. 조금 더 가까이, 밝은 곳에서 다시 해 볼까요?';
    return;
  }

  const ages = samples.map((s) => s.age).sort((a, b) => a - b);
  const age = Math.round(median(ages));
  const low = Math.round(quantile(ages, 0.1));
  const high = Math.round(quantile(ages, 0.9));
  const pMale = samples.reduce((sum, s) => sum + s.pMale, 0) / samples.length;
  const isMale = pMale >= 0.5;
  const conf = Math.round((isMale ? pMale : 1 - pMale) * 100);

  els.genderValue.textContent = isMale ? '남성' : '여성';
  els.genderConf.textContent = `AI 확신도 ${conf}%`;
  snapshot = grabFrame();
  sfx.fanfare();
  els.ageValue.textContent = age;
  els.ageRange.textContent = low === high
    ? `${samples.length}번 측정`
    : `측정값 ${low}~${high}살 사이 · ${samples.length}번 측정`;
  els.comment.textContent = commentFor(age);
  els.result.hidden = false;
  els.hint.textContent = '결과가 나왔어요! 다른 친구도 도전해 보세요.';
  els.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function median(sorted) { return quantile(sorted, 0.5); }
function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function commentFor(age) {
  if (age < 13) return '🧒 AI 눈에는 아직 초등학생처럼 보여요! 동안 인정!';
  if (age < 17) return '🎒 중학생 느낌! AI가 꽤 잘 맞혔을까요?';
  if (age < 20) return '📚 고등학생 느낌! 실제 나이와 비교해 보세요.';
  if (age < 30) return '🎓 AI는 대학생이나 사회초년생으로 봤어요. 어른스러워 보이나 봐요!';
  if (age < 45) return '💼 AI가 꽤 어른으로 봤네요. 조명이나 표정을 바꿔서 다시 해 볼까요?';
  return '🧓 AI가 나이를 많이 봤어요! 웃는 얼굴로 다시 도전해 보세요.';
}

// 지금 화면을 정지 사진으로 (화면에 보이는 대로 좌우 반전 포함)
function grabFrame() {
  const { videoWidth: w, videoHeight: h } = els.video;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (els.wrap.classList.contains('mirror')) { g.translate(w, 0); g.scale(-1, 1); }
  g.drawImage(els.video, 0, 0, w, h);
  return c;
}

// ---------- 매력 포인트 찾기 ----------
async function onBeauty() {
  if (!snapshot || measuring) return;
  sfx.click();
  els.beautyBtn.disabled = true;
  paused = true;
  const ok = await openBeauty(snapshot, () => {
    // 닫히면 다음 사람을 위해 초기화
    paused = false;
    snapshot = null;
    els.result.hidden = true;
    els.wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  els.beautyBtn.disabled = false;
  if (!ok) {
    paused = false;
    els.hint.textContent = '얼굴이 잘 안 보였어요. 정면을 보고 다시 측정해 주세요!';
  }
}

// ---------- 기타 ----------
function setStatus(el, msg, isError = false) {
  el.textContent = msg;
  el.classList.toggle('error', isError);
}

els.startBtn.addEventListener('click', onStart);
els.stopBtn.addEventListener('click', onStop);
els.flipBtn.addEventListener('click', onFlip);
els.measureBtn.addEventListener('click', onMeasure);
els.beautyBtn.addEventListener('click', onBeauty);
els.muteBtn.addEventListener('click', () => {
  setMuted(!isMuted());
  els.muteBtn.textContent = isMuted() ? '🔇' : '🔊';
  initAudio();
});
els.againBtn.addEventListener('click', () => {
  els.wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
  onMeasure();
});
document.addEventListener('keydown', (e) => {
  if ((e.code === 'Space' || e.code === 'Enter') && running && !measuring && !paused
      && !(e.target instanceof HTMLButtonElement && e.target.offsetParent !== null)) {
    e.preventDefault();
    onMeasure();
  }
});

// ---------- 노래 고르기 (이 노트북의 브라우저에만 저장, 서버로 보내지 않음) ----------
function songDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('beauty-inside', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function dbSet(key, val) {
  const db = await songDB();
  return new Promise((res, rej) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
async function dbGet(key) {
  const db = await songDB();
  return new Promise((res, rej) => {
    const r = db.transaction('kv').objectStore('kv').get(key);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const DEFAULT_SONG = { file: SONG.file, start: SONG.start };
function useSong(rec) {
  if (SONG.file.startsWith('blob:')) URL.revokeObjectURL(SONG.file);
  SONG.file = URL.createObjectURL(rec.blob);
  SONG.start = rec.start || 0;
  $('songName').textContent = `✅ 노래: ${rec.name} (${SONG.start}초부터 ${SONG.length}초)`;
  $('songReset').hidden = false;
}
$('songBtn').addEventListener('click', () => $('songFile').click());
$('songTest').addEventListener('click', () => {
  initAudio();
  if (isSongPlaying()) { stopSong(); $('songTest').textContent = '▶ 들어 보기'; return; }
  playSong(() => { $('songTest').textContent = '▶ 들어 보기'; });
  $('songTest').textContent = '■ 멈추기';
});
$('songReset').addEventListener('click', async () => {
  stopSong();
  if (SONG.file.startsWith('blob:')) URL.revokeObjectURL(SONG.file);
  Object.assign(SONG, DEFAULT_SONG);
  $('songName').textContent = '노래: 기본 오르골 멜로디';
  $('songReset').hidden = true;
  try { await dbSet('song', null); } catch (err) { console.error(err); }
});
$('songFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';   // 같은 파일을 다시 골라도 동작하도록
  let ans = null;
  try { ans = prompt('노래를 몇 초부터 틀까요? (후렴 시작 위치, 예: 65)', '0'); } catch { /* 팝업이 막힌 환경 */ }
  const rec = { blob: file, name: file.name, start: Math.max(0, Number(ans) || 0) };
  useSong(rec);
  try { await dbSet('song', rec); } catch (err) {
    console.error(err);
    $('songName').textContent += ' · 이번에만 적용 (시크릿 창에서는 저장이 안 돼요)';
  }
});
dbGet('song').then((rec) => { if (rec) useSong(rec); }).catch(() => {});

initBeauty();
loadModels();
