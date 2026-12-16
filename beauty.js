// 매력 포인트 찾기
// 학생이 자신 있는 부위를 고르면, AI가 얼굴 랜드마크(68개 점)로 길이·대칭·비율을 재서
// "숫자로 본 조화"가 가장 돋보이는 부위를 찾아 비교해 준다.
// 원칙: 점수나 순위를 보여 주지 않고, 단점은 말하지 않으며, 실제로 잰 값만 근거로 칭찬한다.
import * as faceapi from './vendor/face-api.esm.js';
import { sfx, fireworks, playSong, stopSong } from './fx.js?v=8';

const PARTS = {
  eyes:  { name: '눈',     obj: '눈을',     emoji: '👀' },
  brows: { name: '눈썹',   obj: '눈썹을',   emoji: '✏️' },
  nose:  { name: '코',     obj: '코를',     emoji: '👃' },
  lips:  { name: '입술',   obj: '입술을',   emoji: '💋' },
  face:  { name: '얼굴형', obj: '얼굴형을', emoji: '🙂' },
};
const ORDER = ['eyes', 'brows', 'nose', 'lips', 'face'];

const $ = (id) => document.getElementById(id);
const detectorOptions = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 });

let snap = null;      // 정지 화면(메모리에만 존재)
let pts = null;       // 68개 랜드마크 (스냅샷 좌표)
let view = null;      // 화면에 보여 주는 얼굴 영역 {x, y, w, h}
let regions = null;   // 부위별 클릭 영역
let hover = null;
let busy = false;
let onCloseCb = null;

// ---------- 열기 / 닫기 ----------
export async function openBeauty(snapshot, onClose) {
  onCloseCb = onClose;
  const faces = await faceapi.detectAllFaces(snapshot, detectorOptions).withFaceLandmarks();
  if (!faces.length) return false;
  const face = faces.reduce((a, b) => (b.detection.box.area > a.detection.box.area ? b : a));
  snap = snapshot;
  pts = face.landmarks.positions.map((p) => ({ x: p.x, y: p.y }));
  regions = buildRegions(pts);
  view = faceView(face.detection.box, snap);

  show('bStepPick');
  $('beauty').hidden = false;
  hover = null;
  busy = false;
  drawFace();
  return true;
}

function closeBeauty() {
  $('beauty').hidden = true;
  stopSong();
  snap = null; pts = null; regions = null;   // 사진을 바로 버림
  for (const id of ['zoomMine', 'zoomAi']) $(id).innerHTML = '';
  if (onCloseCb) onCloseCb();
}

function show(step) {
  for (const id of ['bStepPick', 'bStepAnalyze', 'bStepResult']) $(id).hidden = id !== step;
}

// ---------- 얼굴 그리기와 클릭 ----------
function faceView(box, img) {
  // 이마와 턱이 다 보이도록 여유를 두고 자름
  const x = Math.max(0, box.x - box.width * 0.35);
  const y = Math.max(0, box.y - box.height * 0.55);
  const r = Math.min(img.width, box.x + box.width * 1.35);
  const b = Math.min(img.height, box.y + box.height * 1.3);
  return { x, y, w: r - x, h: b - y };
}

function drawFace() {
  const cv = $('faceCanvas');
  const scale = Math.min(560 / view.w, 460 / view.h);
  cv.width = Math.round(view.w * scale);
  cv.height = Math.round(view.h * scale);
  const g = cv.getContext('2d');
  g.drawImage(snap, view.x, view.y, view.w, view.h, 0, 0, cv.width, cv.height);
  if (!hover) return;
  const s = cv.width / view.w;
  g.save();
  g.lineWidth = 4;
  g.strokeStyle = '#ff6bcb';
  g.shadowColor = '#ff6bcb';
  g.shadowBlur = 14;
  g.fillStyle = 'rgba(255,107,203,.15)';
  for (const r of regions[hover]) {
    const rx = (r.x - view.x) * s, ry = (r.y - view.y) * s;
    if (hover === 'face') {
      g.beginPath();
      r.poly.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, (p.x - view.x) * s, (p.y - view.y) * s));
      g.stroke();
    } else {
      g.beginPath();
      g.roundRect(rx, ry, r.w * s, r.h * s, 12);
      g.fill();
      g.stroke();
    }
  }
  g.restore();
  // 부위 이름 표시
  const lab = `${PARTS[hover].emoji} ${PARTS[hover].name}`;
  g.font = '24px Jua, sans-serif';
  const tw = g.measureText(lab).width;
  g.fillStyle = 'rgba(0,0,0,.6)';
  g.beginPath();
  g.roundRect(cv.width / 2 - tw / 2 - 12, 8, tw + 24, 36, 18);
  g.fill();
  g.fillStyle = '#fff';
  g.fillText(lab, cv.width / 2 - tw / 2, 34);
}

function toImage(e) {
  const cv = $('faceCanvas');
  const rect = cv.getBoundingClientRect();
  return {
    x: view.x + ((e.clientX - rect.left) / rect.width) * view.w,
    y: view.y + ((e.clientY - rect.top) / rect.height) * view.h,
  };
}

function hitTest(p) {
  for (const key of ['lips', 'nose', 'eyes', 'brows']) {
    if (regions[key].some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h)) return key;
  }
  return 'face';   // 볼, 턱, 이마 등 나머지는 얼굴형
}

function buildRegions(P) {
  const box = (idx, padX, padY) => {
    const xs = idx.map((i) => P[i].x), ys = idx.map((i) => P[i].y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = x1 - x0, h = y1 - y0;
    return { x: x0 - w * padX, y: y0 - h * padY, w: w * (1 + 2 * padX), h: h * (1 + 2 * padY) };
  };
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const browTop = Math.min(...range(17, 26).map((i) => P[i].y));
  const chinY = P[8].y;
  // 얼굴형 테두리: 턱선 + 이마 위쪽
  const forehead = browTop - (chinY - browTop) * 0.35;
  const poly = [...range(0, 16).map((i) => P[i]), { x: P[16].x, y: forehead }, { x: P[0].x, y: forehead }, P[0]];
  return {
    eyes: [box(range(36, 41), 0.35, 1.0), box(range(42, 47), 0.35, 1.0)],
    brows: [box(range(17, 21), 0.15, 0.9), box(range(22, 26), 0.15, 0.9)],
    nose: [box(range(27, 35), 0.45, 0.1)],
    lips: [box(range(48, 59), 0.2, 0.35)],
    face: [{ x: 0, y: 0, w: 0, h: 0, poly }],
  };
}

// ---------- 측정 ----------
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (...ps) => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
const sym = (a, b) => Math.min(a, b) / Math.max(a, b);
const near = (r, ideal, tol) => Math.exp(-Math.abs(Math.log(r / ideal)) / tol);   // 1에 가까울수록 이상 비율과 비슷
const pct = (v) => `${Math.round(v * 100)}%`;
const fx2 = (v) => v.toFixed(2);

export function analyze(raw) {
  // 고개 기울기를 보정: 두 눈을 잇는 선이 수평이 되도록 회전
  const eA = mid(...raw.slice(36, 42)), eB = mid(...raw.slice(42, 48));
  const ang = Math.atan2(eB.y - eA.y, eB.x - eA.x);
  const c = Math.cos(-ang), s = Math.sin(-ang);
  const P = raw.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
  const eyeA = mid(...P.slice(36, 42)), eyeB = mid(...P.slice(42, 48));
  const midX = (eyeA.x + eyeB.x) / 2;
  const out = {};

  // 눈
  {
    const wA = dist(P[36], P[39]), wB = dist(P[42], P[45]), gap = dist(P[39], P[42]);
    const sy = sym(wA, wB);
    const ratio = gap / ((wA + wB) / 2);
    out.eyes = {
      m: { eyeSym: sy, eyeFifth: near(ratio, 1, 0.25) },
      facts: [`양쪽 눈 크기 대칭 ${pct(sy)}`, `눈 너비 : 눈 사이 거리 = 1 : ${fx2(ratio)} (얼굴 5등분 규칙은 1 : 1)`],
      praise: sy >= 0.9
        ? '두 눈이 거울처럼 꼭 닮았어요. 또렷하고 반짝이는 눈빛이 매력 포인트!'
        : '눈 사이 간격이 시원시원해요. 눈빛만으로도 이야기가 전해지는 눈이에요!',
    };
  }
  // 눈썹
  {
    const lA = dist(P[17], P[21]), lB = dist(P[22], P[26]);
    const hA = mid(P[37], P[38]).y - P[19].y, hB = mid(P[43], P[44]).y - P[24].y;
    const s1 = sym(lA, lB), s2 = sym(Math.abs(hA), Math.abs(hB));
    out.brows = {
      m: { browLen: s1, browHeight: s2 },
      facts: [`눈썹 길이 대칭 ${pct(s1)}`, `눈과 눈썹 사이 높이 대칭 ${pct(s2)}`],
      praise: s2 >= s1
        ? '양쪽 눈썹 높이가 나란히 균형을 이뤄요. 표정을 또렷하게 만들어 주는 눈썹이에요!'
        : '양쪽 눈썹 길이가 고르게 뻗어 있어요. 얼굴에 깔끔한 테두리를 그려 주네요!',
    };
  }
  // 코
  {
    const nw = dist(P[31], P[35]), gap = dist(P[39], P[42]);
    const ratio = nw / gap;
    const faceW = dist(P[0], P[16]);
    const straight = Math.max(0, 1 - (6 * Math.abs(P[30].x - midX)) / faceW);
    out.nose = {
      m: { noseRatio: near(ratio, 1, 0.3), noseStraight: straight },
      facts: [`콧볼 너비 : 눈 사이 거리 = ${fx2(ratio)} : 1 (얼굴 5등분 규칙은 1 : 1)`, `코끝이 얼굴 중심선에 맞는 정도 ${pct(straight)}`],
      praise: straight >= 0.85
        ? '코끝이 얼굴 한가운데에 반듯하게 자리 잡았어요. 얼굴의 중심을 딱 잡아 주는 코!'
        : '콧볼과 눈 사이 간격이 잘 어울려요. 얼굴 가운데를 든든하게 받쳐 주는 코예요!',
    };
  }
  // 입술
  {
    const upper = Math.max(1, dist(P[51], P[62])), lower = Math.max(1, dist(P[66], P[57]));
    const lr = lower / upper;
    const cornerSym = sym(Math.abs(midX - P[48].x), Math.abs(P[54].x - midX));
    const mw = dist(P[48], P[54]), ipd = dist(eyeA, eyeB);
    const wr = mw / ipd;
    out.lips = {
      m: { lipRatio: near(lr, 1.6, 0.4), lipCorner: cornerSym, lipWidth: near(wr, 0.95, 0.25) },
      facts: [`입꼬리 좌우 대칭 ${pct(cornerSym)}`, `아랫입술 : 윗입술 = ${fx2(lr)} : 1 (고전 미술 비율은 1.6 : 1)`],
      praise: cornerSym >= 0.9
        ? '양쪽 입꼬리가 똑같은 높이로 균형을 이뤄요. 웃을 때 가장 빛나는 입술!'
        : '입술 너비가 두 눈동자 사이와 잘 어울려요. 말할 때마다 표정이 살아나는 입술이에요!',
    };
  }
  // 얼굴형
  {
    const browY = mid(P[19], P[24]).y, noseY = P[33].y, chinY = P[8].y;
    const midT = noseY - browY, lowT = chinY - noseY;
    const thirds = sym(midT, lowT);
    const jawSym = [[1, 15], [3, 13], [5, 11]]
      .map(([a, b]) => sym(Math.abs(midX - P[a].x), Math.abs(P[b].x - midX)))
      .reduce((x, y) => x + y) / 3;
    out.face = {
      m: { thirds, jawSym },
      facts: [`턱선 좌우 대칭 ${pct(jawSym)}`, `얼굴 3등분 (눈썹~코끝 : 코끝~턱) = 1 : ${fx2(lowT / midT)} (고전 규칙은 1 : 1)`],
      praise: jawSym >= thirds
        ? '턱선이 양쪽으로 고르게 이어져요. 어느 각도에서 봐도 안정감 있는 얼굴형!'
        : '얼굴의 위아래 비율이 고르게 나뉘어요. 조화로운 얼굴형이 매력 포인트!',
    };
  }
  return out;
}

// ---------- AI의 선택 ----------
// 측정값마다 원래 나오는 범위가 다르다. (예: 눈썹 높이 대칭은 누구나 95% 안팎, 눈 비율 값은 0.2 안팎)
// 그래서 값을 그대로 비교하면 늘 큰 값이 나오는 부위(눈썹)만 뽑힌다.
// 여러 얼굴 사진 21개에서 잰 평균과 표준편차로 "보통 사람보다 얼마나 돋보이는지"(표준점수)를 구해 비교한다.
const BASE = {
  eyeSym: [0.866, 0.071], eyeFifth: [0.190, 0.032],
  browLen: [0.693, 0.138], browHeight: [0.953, 0.044],
  noseRatio: [0.268, 0.074], noseStraight: [0.599, 0.206],
  lipRatio: [0.625, 0.209], lipCorner: [0.748, 0.184], lipWidth: [0.659, 0.164],
  thirds: [0.815, 0.130], jawSym: [0.614, 0.176],
};
function standardScore(info) {
  const keys = Object.keys(info.m);
  return keys.reduce((sum, k) => sum + (info.m[k] - BASE[k][0]) / BASE[k][1], 0) / keys.length;
}
function pickBest(res) {
  const scores = Object.fromEntries(ORDER.map((p) => [p, standardScore(res[p])]));
  const best = Math.max(...Object.values(scores));
  // 거의 비슷하게 돋보이는 부위가 여럿이면 그중에서 고름 (측정 오차 수준의 차이)
  const close = ORDER.filter((p) => scores[p] >= best - 0.15);
  return close[Math.floor(Math.random() * close.length)];
}

// ---------- 결과 ----------
function zoomCanvas(part) {
  const rs = regions[part];
  let x0, y0, x1, y1;
  if (part === 'face') {
    const xs = rs[0].poly.map((p) => p.x), ys = rs[0].poly.map((p) => p.y);
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  } else {
    x0 = Math.min(...rs.map((r) => r.x)); y0 = Math.min(...rs.map((r) => r.y));
    x1 = Math.max(...rs.map((r) => r.x + r.w)); y1 = Math.max(...rs.map((r) => r.y + r.h));
  }
  // 가로세로 4:3으로 맞추고 여유를 둠
  let w = (x1 - x0) * 1.25, h = (y1 - y0) * 1.25;
  if (w / h > 4 / 3) h = w * 3 / 4; else w = h * 4 / 3;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const cv = document.createElement('canvas');
  cv.width = 480; cv.height = 360;
  const g = cv.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(snap, cx - w / 2, cy - h / 2, w, h, 0, 0, cv.width, cv.height);
  return cv;
}

function fillCard(prefix, part, info) {
  $(`${prefix}Name`).textContent = `${PARTS[part].emoji} ${PARTS[part].name}`;
  $(`${prefix}Facts`).innerHTML = info.facts.map((f) => `<li>📏 ${f}</li>`).join('');
  $(`${prefix}Praise`).textContent = info.praise;
  const z = $(`zoom${prefix === 'mine' ? 'Mine' : 'Ai'}`);
  z.innerHTML = '';
  z.appendChild(zoomCanvas(part));
  z.classList.remove('pop');
  void z.offsetWidth;          // 애니메이션 다시 시작
  z.classList.add('pop');
}

async function choose(part) {
  if (busy) return;
  busy = true;
  sfx.pick();
  show('bStepAnalyze');
  // 분석하는 척하는 연출 (실제 계산은 순식간)
  for (let i = 0; i < 4; i++) { sfx.scan(); await wait(450); }

  const res = analyze(pts);
  const aiPick = pickBest(res);
  const same = aiPick === part;

  fillCard('mine', part, res[part]);
  $('mineTag').textContent = same ? '🙋 나 + 🤖 AI가 고른 매력' : '🙋 내가 고른 매력';
  $('aiCard').hidden = same;
  if (!same) fillCard('ai', aiPick, res[aiPick]);

  $('bTitle').textContent = same ? '🎉 대박! AI와 생각이 똑같아요!' : '✨ 매력 포인트가 두 개나!';
  $('bCompare').textContent = same
    ? `나도 AI도 ${PARTS[part].obj} 골랐어요. 내 매력을 정확히 알고 있네요!`
    : `내가 고른 ${PARTS[part].name}도 멋지고, AI는 자로 재 보니 ${PARTS[aiPick].name}에서 숫자로 된 조화를 찾았어요. 둘 다 내 매력이에요!`;

  show('bStepResult');
  sfx.sparkle();
  playSong();
  fireworks(same ? 10 : 7);
  busy = false;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 이벤트 ----------
export function initBeauty() {
  const cv = $('faceCanvas');
  cv.addEventListener('pointermove', (e) => {
    if (!pts) return;
    const h = hitTest(toImage(e));
    if (h !== hover) { hover = h; drawFace(); sfx.tick(); }
  });
  cv.addEventListener('pointerleave', () => { hover = null; if (pts) drawFace(); });
  cv.addEventListener('click', (e) => { if (pts) choose(hitTest(toImage(e))); });
  document.querySelectorAll('#bChips button').forEach((b) =>
    b.addEventListener('click', () => choose(b.dataset.part)));
  $('bDone').addEventListener('click', () => { sfx.click(); closeBeauty(); });
  $('bClose').addEventListener('click', () => { sfx.click(); closeBeauty(); });
}
