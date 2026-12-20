// 교환권 HTML 생성 + PDF 출력: node tickets/make.js
const fs = require('fs'), path = require('path');
const kinds = [
  { key: 'gold', count: 36, label: '3개 맞춤!', stars: '★★★', prize: ['츄파춥스 목걸이', '젤리'], sub: '축하해요! 최고 상품 당첨' },
  { key: 'blue', count: 42, label: '2개 맞춤!', stars: '★★', prize: ['과자', '음료수'], sub: '잘했어요! 상품 당첨' },
  { key: 'green', count: 60, label: '꽝', stars: '♡', prize: ['츄파춥스'], sub: '아쉬워요! 참가 선물' },
];
const tickets = [];
for (const k of kinds) for (let i = 1; i <= k.count; i++) tickets.push({ ...k, no: i });
const PER = 14, pages = [];
for (let i = 0; i < tickets.length; i += PER) pages.push(tickets.slice(i, i + PER));

const prefix = { gold: 'A', blue: 'B', green: 'C' };
const ticketHtml = t => `
<div class="t ${t.key}">
  <div class="side"><div class="stars">${t.stars}</div><div class="lbl">${t.label}</div></div>
  <div class="main">
    <div class="top"><span class="ev">MAKER FAIRE 교환권</span><span class="no">No. ${prefix[t.key]}-${String(t.no).padStart(3, '0')}</span></div>
    <div class="prize">${t.prize.join(' <span class="plus">+</span> ')}</div>
    <div class="bot"><span class="sub">${t.sub}</span><span class="stamp">확인</span></div>
  </div>
</div>`;

const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>메이커 페어 교환권</title>
<style>
@font-face{font-family:Jua;src:url(../fonts/Jua-Regular.woff2) format('woff2')}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Jua,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:8.5mm 5mm;display:grid;grid-template-columns:100mm 100mm;grid-template-rows:repeat(7,40mm);page-break-after:always;overflow:hidden}
.page:last-child{page-break-after:auto}
.t{border:0.3mm dashed #888;display:flex;position:relative;background:#fff}
.side{width:24mm;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#fff;gap:1mm}
.stars{font-size:5.5mm;letter-spacing:.3mm}
.lbl{font-size:5mm;text-align:center;line-height:1.1}
.main{flex:1;padding:2.5mm 3mm;display:flex;flex-direction:column;justify-content:space-between}
.top{display:flex;justify-content:space-between;align-items:center;font-size:3.2mm;color:#555}
.ev{font-size:3.6mm;color:#333}
.prize{font-size:6.8mm;line-height:1.15;text-align:center}
.plus{font-size:5mm;color:#999}
.bot{display:flex;justify-content:space-between;align-items:center;font-size:3mm;color:#666}
.stamp{width:11mm;height:11mm;border:0.3mm solid #bbb;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#bbb;font-size:2.8mm;margin-bottom:-1mm}
.gold .side{background:#e8590c}.gold .prize{color:#c2410c}.gold{background:#fff7ed}
.blue .side{background:#1c7ed6}.blue .prize{color:#1864ab}.blue{background:#eff6ff}
.green .side{background:#2f9e44}.green .prize{color:#2b8a3e}.green{background:#f0fdf4}
.green .lbl{font-size:8mm}
</style></head><body>
${pages.map(p => `<div class="page">${p.map(ticketHtml).join('')}</div>`).join('\n')}
</body></html>`;
const out = path.join(__dirname, 'tickets.html');
fs.writeFileSync(out, html);
(async () => {
  const { chromium } = require('playwright');
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.goto('file://' + out); await pg.evaluate(() => document.fonts.ready);
  await pg.pdf({ path: path.join(__dirname, '메이커페어_교환권.pdf'), format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  await pg.setViewportSize({ width: 794, height: 1123 });
  await pg.screenshot({ path: process.argv[2] || path.join(__dirname, 'preview.png'), clip: { x: 0, y: 0, width: 794, height: 1123 } });
  await b.close(); console.log('pages', pages.length, 'tickets', tickets.length);
})();
