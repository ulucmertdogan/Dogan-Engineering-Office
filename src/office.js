// Pixel isometric office renderer. Draws into a low-res buffer, scaled up with image-rendering:pixelated.
export const W = 400, H = 264;
const OX = 200, OY = 66;
const hex = h => { const n = parseInt(h.slice(1), 16); return (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16); };
const PAL = {};
const C = k => PAL[k] ?? (PAL[k] = hex(k));

let buf, img, ctx;
export function attach(canvas) {
  canvas.width = W; canvas.height = H;
  ctx = canvas.getContext('2d'); img = ctx.createImageData(W, H); buf = new Uint32Array(img.data.buffer);
}
function px(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) buf[y * W + x] = C(c); }
function rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); }
function line(x0, y0, x1, y1, c) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy;
  for (;;) { px(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
}
function poly(pts, c, c2, sparse) { // scanline fill, optional checker dither colour c2
  let y0 = Infinity, y1 = -Infinity; for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const yc = y + 0.5, xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) { if (sparse && (x + 2 * y) % 5) continue; px(x, y, c2 && ((x + y) & 1) && ((x >> 1) + y) % 3 === 0 ? c2 : c); }
  }
}
function outline(pts, c) { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; line(a[0], a[1], b[0], b[1], c); } }
export const P = (x, y, z = 0) => [OX + (x - y) * 16, OY + (x + y) * 8 - z];

// iso box: x,y tile coords, z/h pixels; colours: top, faceX (along x, front-left), faceY (along y, front-right), outline
function box(x, y, z, w, d, h, t, fx, fy, o = '#1b2233', dither) {
  const A = P(x, y + d, z), B = P(x + w, y + d, z), Cc = P(x + w, y, z);
  const At = P(x, y + d, z + h), Bt = P(x + w, y + d, z + h), Ct = P(x + w, y, z + h), Dt = P(x, y, z + h);
  const fxp = [A, B, Bt, At], fyp = [B, Cc, Ct, Bt], tp = [Dt, Ct, Bt, At];
  poly(fxp, fx, dither && shade(fx)); poly(fyp, fy, dither && shade(fy)); poly(tp, t, dither && shade(t));
  outline(fxp, o); outline(fyp, o); outline(tp, o);
  return { fxp, fyp, tp };
}
const shade = c => { const n = parseInt(c.slice(1), 16); const f = v => Math.max(0, Math.round(v * 0.82)).toString(16).padStart(2, '0'); return '#' + f(n >> 16) + f((n >> 8) & 255) + f(n & 255); };
// map (u,v) in 0..1 on a quad [p0 (u0v0), p1 (u1v0), p2 (u1v1), p3 (u0v1)]
const qmap = (q, u, v) => { const a = [q[0][0] + (q[1][0] - q[0][0]) * u, q[0][1] + (q[1][1] - q[0][1]) * u], b = [q[3][0] + (q[2][0] - q[3][0]) * u, q[3][1] + (q[2][1] - q[3][1]) * u]; return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v]; };
const sub = (q, u0, v0, u1, v1) => [qmap(q, u0, v0), qmap(q, u1, v0), qmap(q, u1, v1), qmap(q, u0, v1)];

// ---------- room ----------
function floor() {
  for (let gx = 0; gx < 12; gx++) for (let gy = 0; gy < 10; gy++) {
    const q = [P(gx, gy), P(gx + 1, gy), P(gx + 1, gy + 1), P(gx, gy + 1)];
    poly(q, (gx + gy) & 1 ? '#3d4d6e' : '#43557a', '#36456a');
    line(q[0][0], q[0][1], q[1][0], q[1][1], '#33415f'); line(q[0][0], q[0][1], q[3][0], q[3][1], '#33415f');
  }
}
function walls(t) {
  // back-right wall along x at y=0, back-left wall along y at x=0
  const h = 62;
  poly([P(0, 0), P(12, 0), P(12, 0, h), P(0, 0, h)], '#5b7fb5', '#5275ab');
  poly([P(0, 0), P(0, 10), P(0, 10, h), P(0, 0, h)], '#4a6a9c', '#44629a');
  line(...P(0, 0), ...P(12, 0), '#2a3a5a'); line(...P(0, 0), ...P(0, 10), '#2a3a5a');
  line(...P(0, 0, h), ...P(12, 0, h), '#8fb0de'); line(...P(0, 0, h), ...P(0, 10, h), '#8fb0de'); line(...P(0, 0), ...P(0, 0, h), '#2a3a5a');
  // skirting
  poly([P(0, 0), P(12, 0), P(12, 0, 3), P(0, 0, 3)], '#2f3f60'); poly([P(0, 0), P(0, 10), P(0, 10, 3), P(0, 0, 3)], '#2a3858');
  // window on left wall with sky
  const win = [P(0, 5.2, 46), P(0, 8.2, 46), P(0, 8.2, 22), P(0, 5.2, 22)];
  poly(win, '#9cc9ef'); poly(sub(win, 0, 0.55, 1, 1), '#bfe0f7'); outline(win, '#e9eef5');
  line(...qmap(win, 0.5, 0), ...qmap(win, 0.5, 1), '#e9eef5');
  // cloud drift
  const cu = ((t / 9000) % 1);
  for (let i = 0; i < 6; i++) { const p = qmap(win, (cu + i * 0.03) % 1, 0.3); rect(p[0], p[1], 3, 1, '#ffffff'); }
  // clock on back wall
  const ck = P(6.2, 0, 50); rect(ck[0] - 4, ck[1] - 4, 8, 8, '#f4f1e8'); outline([[ck[0] - 4, ck[1] - 4], [ck[0] + 3, ck[1] - 4], [ck[0] + 3, ck[1] + 3], [ck[0] - 4, ck[1] + 3]], '#22304a');
  const a = (t / 1000) * Math.PI / 30; line(ck[0], ck[1], ck[0] + Math.round(Math.sin(a) * 3), ck[1] - Math.round(Math.cos(a) * 3), '#c8463c'); px(ck[0], ck[1] - 2, '#22304a');
  // poster: pump curve chart on back wall
  const po = [P(6.9, 0, 54), P(8.4, 0, 54), P(8.4, 0, 36), P(6.9, 0, 36)]; poly(po, '#f6f2e6'); outline(po, '#22304a');
  for (let i = 0; i <= 10; i++) { const p = qmap(po, 0.1 + i * 0.08, 0.2 + (i * i) / 160); px(p[0], p[1], '#2c5fa8'); }
}
function glassWall(x0, y0, x1, y1, h = 50, door = null) {
  const segs = door ? [[0, door[0]], [door[1], 1]] : [[0, 1]];
  for (const [a, b] of segs) {
    const p = (s, z) => P(x0 + (x1 - x0) * s, y0 + (y1 - y0) * s, z);
    const q = [p(a, 0), p(b, 0), p(b, h), p(a, h)];
    poly(q, '#b7d6f0', null, true); outline(q, '#d8e8f6'); line(...p(a, 0), ...p(b, 0), '#5d6f8f');
    for (const g of [.25, .6]) { const u = a + (b - a) * g; line(...p(u, h * .55), ...p(u + (b - a) * .12, h * .9), '#ffffff'); }
  }
}
function wallPanel(x0, y0, x1, y1, h = 50) {
  const q = [P(x0, y0), P(x1, y1), P(x1, y1, h), P(x0, y0, h)]; poly(q, '#4d6fa3', '#46679b'); outline(q, '#22304a');
}
function rug(x, y, w, d, c) { poly([P(x, y), P(x + w, y), P(x + w, y + d), P(x, y + d)], c, shade(c)); }
function plant(x, y) { box(x, y, 0, .5, .5, 9, '#7a4b2e', '#8d5a37', '#6e432a'); const p = P(x + .25, y + .25, 9); for (let i = 0; i < 18; i++) { const a = i * 2.4, r = (i % 5) + 1; px(p[0] + Math.round(Math.cos(a) * r * 1.4), p[1] - 4 - Math.round(Math.abs(Math.sin(a)) * r * 1.6), i % 3 ? '#3f8f4f' : '#5fb26a'); } }
function cooler(x, y, t) { box(x, y, 0, .6, .6, 18, '#e9eef5', '#cdd6e2', '#b4bfcf'); box(x + .1, y + .1, 18, .4, .4, 10, '#a8d8f5', '#7fc2ea', '#69b0dc'); if (((t / 700) | 0) % 6 === 0) { const p = P(x + .3, y + .3, 24); px(p[0], p[1], '#ffffff'); } }

// ---------- furniture ----------
const DESK = ['#dfe3ea', '#c5cbd6', '#aeb6c4'];
function desk(x, y, w = 2.2, d = 1) { return box(x, y, 0, w, d, 16, ...DESK); }
function papers(x, y, n, z = 16) { for (let i = 0; i < n; i++) box(x, y, z + i * 1.5, .5, .38, 1, '#ffffff', '#e6e9ef', '#d7dbe3', '#7d879a'); }
function monitor(x, y, z, draw, t) { // CRT facing viewer-left
  box(x, y, z, .75, .7, 2, '#d9cfb3', '#c7bc9e', '#b3a888');
  const f = box(x + .05, y + .05, z + 2, .65, .6, 17, '#e8dcc0', '#d6c9a8', '#c2b48f');
  const scr = sub(f.fxp, .12, .15, .88, .8); // fxp = [A,B,Bt,At] bottom-left, bottom-right, top-right, top-left
  const s = [scr[3], scr[2], scr[1], scr[0]]; // reorder to top-left, top-right, bottom-right, bottom-left
  poly(s, '#173a2c'); outline(s, '#4c4535');
  if (draw) draw(s, t);
  return s;
}
function keyboard(x, y, z) { box(x, y, z, .7, .28, 1, '#ebe4d0', '#cfc6ad', '#bcb398', '#7c7560'); }
function mug(x, y, z, c = '#ffffff') { box(x, y, z, .16, .16, 4, '#5a3a24', c, shade(c), '#3b3b3b'); }

// screen contents (s = [tl,tr,br,bl])
const S = {
  curve: (s, t) => { for (let i = 0; i < 9; i++) { const u = i / 8, p = qmap(s, .1 + u * .8, .25 + u * u * .55); px(p[0], p[1], '#7dfca5'); } const k = ((t / 400) | 0) % 9 / 8, c = qmap(s, .1 + k * .8, .25 + k * k * .55); px(c[0], c[1] - 1, '#ffffff'); },
  check: (s, t) => { const n = ((t / 600) | 0) % 5; for (let i = 0; i < 4; i++) { const p = qmap(s, .2, .2 + i * .2); px(p[0], p[1], i < n ? '#7dfca5' : '#3c6a52'); const q = qmap(s, .4, .2 + i * .2), r = qmap(s, .85, .2 + i * .2); line(q[0], q[1], r[0], r[1], '#5aa57e'); } },
  sheet: (s, t) => { for (let i = 0; i < 4; i++) { const h = 0.2 + ((i * 7 + ((t / 500) | 0)) % 5) * 0.12, a = qmap(s, .2 + i * .18, .85), b = qmap(s, .2 + i * .18, .85 - h); line(a[0], a[1], b[0], b[1], '#ffd35c'); } },
  game: (s, t) => { const k = ((t / 250) | 0) % 8, j = k < 4 ? k : 8 - k, p = qmap(s, .5, .72); rect(p[0] - 1, p[1] - j, 3, 2, '#5fd1ff'); const g = qmap(s, .1, .8), g2 = qmap(s, .9, .8); line(g[0], g[1], g2[0], g2[1], '#7dfca5'); },
  idle: (s, t) => { const p = qmap(s, .2, .3); if (((t / 500) | 0) % 2) px(p[0], p[1], '#7dfca5'); },
};

// ---------- people ----------
// feet at screen (fx,fy). opts: skin, hair, hairStyle, shirt, accent, headset, glasses, beard
function person(fx, fy, o, t, act) {
  const x = fx - 6, y = fy - 34, O = '#1b2233';
  const typing = act === 'typing' && ((t / 180) | 0) % 2, reading = act === 'reading', blink = ((t / 160) | 0) % 25 === 0;
  // torso
  rect(x, y + 15, 12, 13, o.shirt); for (let j = 0; j < 13; j++) { px(x - 1, y + 15 + j, O); px(x + 12, y + 15 + j, O); } for (let i = 0; i < 12; i++) px(x + i, y + 14, O);
  rect(x + 1, y + 16, 2, 8, shade(o.shirt));
  if (o.accent) { px(x + 5, y + 15, '#ffffff'); px(x + 6, y + 15, '#ffffff'); rect(x + 5, y + 16, 2, 5, o.accent); }
  if (o.badge) rect(x + 8, y + 18, 2, 2, '#f4f1e8');
  // arms
  const armY = typing ? y + 21 : y + 17;
  rect(x - 2, armY, 2, 7, shade(o.shirt)); rect(x + 12, typing ? y + 17 : y + 21, 2, 7, shade(o.shirt));
  px(x - 2, armY + 7, o.skin); px(x + 13, (typing ? y + 17 : y + 21) + 7, o.skin);
  // head
  const hy = y + (reading ? 2 : 1);
  rect(x + 1, hy + 2, 10, 11, o.skin);
  for (let i = 1; i < 11; i++) { px(x + i, hy + 1, O); px(x + i, hy + 13, O); } for (let j = 2; j < 13; j++) { px(x, hy + j, O); px(x + 11, hy + j, O); }
  // hair
  const hs = o.hairStyle;
  rect(x + 1, hy + 2, 10, 3, o.hair); px(x + 1, hy + 5, o.hair); px(x + 10, hy + 5, o.hair);
  if (hs === 'long' || hs === 'pony') { rect(x + 1, hy + 5, 1, 7, o.hair); rect(x + 10, hy + 5, 1, 7, o.hair); }
  if (hs === 'bun') { rect(x + 4, hy - 2, 4, 3, o.hair); px(x + 3, hy - 1, O); px(x + 8, hy - 1, O); }
  if (hs === 'pony') { rect(x + 11, hy + 4, 2, 6, o.hair); }
  if (hs === 'short') { rect(x + 3, hy + 1, 6, 1, o.hair); }
  if (hs === 'cap') { rect(x, hy + 1, 12, 3, o.hair); rect(x - 2, hy + 4, 6, 1, shade(o.hair)); }
  // face
  const ey = hy + 7;
  if (!blink) { px(x + 3, ey, O); px(x + 8, ey, O); px(x + 3, ey - 1, O); px(x + 8, ey - 1, O); } else { px(x + 3, ey, O); px(x + 8, ey, O); }
  if (o.glasses) { for (const gx of [2, 7]) { rect(gx + x, ey - 2, 3, 1, O); px(gx + x, ey - 1, O); px(gx + x + 2, ey - 1, O); } px(x + 5, ey - 2, O); px(x + 6, ey - 2, O); }
  if (o.beard) { rect(x + 3, hy + 10, 6, 2, o.hair); } else { px(x + 5, hy + 10, '#9b4b40'); px(x + 6, hy + 10, '#9b4b40'); }
  px(x + 2, ey + 2, '#e9a08a'); px(x + 9, ey + 2, '#e9a08a');
  if (o.headset) { for (let i = 1; i < 11; i++) px(x + i, hy, '#2b2b2b'); rect(x - 1, hy + 5, 2, 4, '#2b2b2b'); rect(x + 11, hy + 5, 2, 4, '#2b2b2b'); line(x + 1, hy + 9, x + 4, hy + 11, '#2b2b2b'); px(x + 5, hy + 11, '#5fd1ff'); }
  return { x: x - 3, y: hy - 3, w: 18, h: 36 };
}
// status bubble above head
const ICON = {
  reading: ['####..', '#..##.', '#...#.', '#.#.#.', '#####.'],
  checking: ['.###..', '#...#.', '#...#.', '.###..', '....##'],
  waiting: ['..#...', '..#...', '..#...', '......', '..#...'],
  done: ['.....#', '....#.', '#..#..', '.##...', '......'],
  error: ['#...#.', '.#.#..', '..#...', '.#.#..', '#...#.'],
  idle: ['......', '......', '#.#.#.', '......', '......'],
  working: ['......', '#.....', '#.#...', '#.#.#.', '......'],
};
const ICOL = { working: '#c08a1e', reading: '#2c5fa8', checking: '#7a3fb0', waiting: '#c8463c', done: '#2f8a4b', error: '#c8463c', idle: '#7d879a' };
function bubble(cx, top, st, t) {
  if (!st || !ICON[st]) return;
  const bob = st === 'waiting' ? (((t / 300) | 0) % 2) : 0, x = cx - 5, y = top - 12 - bob;
  rect(x, y, 10, 8, '#ffffff'); outline([[x - 1, y - 1], [x + 10, y - 1], [x + 10, y + 8], [x - 1, y + 8]], '#1b2233');
  px(cx - 1, y + 9, '#1b2233'); px(cx, y + 9, '#1b2233'); px(cx - 1, y + 8, '#ffffff');
  ICON[st].forEach((r, j) => [...r].forEach((ch, i) => ch === '#' && px(x + 2 + i, y + 1 + j, ICOL[st])));
}

// ---------- scene ----------
export const STAFF = {
  gm:      { name: 'Defne Aksoy', role: 'Genel Müdür', feet: [2.5, 1.05], o: { skin: '#f1c7a5', hair: '#b9bcc4', hairStyle: 'bun', shirt: '#36405a', accent: '#c8463c', glasses: true } },
  sales:   { name: 'Kerem Tunalı', role: 'İç Satış Mühendisi', feet: [3.2, 5.3], o: { skin: '#e8b48f', hair: '#3a2a1e', hairStyle: 'short', shirt: '#2d5a8c', accent: '#1b2233', headset: true, badge: true } },
  quality: { name: 'Aylin Er', role: 'Teknik Kalite Mühendisi', feet: [8.9, 5.3], o: { skin: '#f3cfb1', hair: '#7a3b22', hairStyle: 'pony', shirt: '#f2f4f7', accent: '#2f8a4b', glasses: true, badge: true } },
  finance: { name: 'Oğuz Bilgin', role: 'Finans', feet: [6.3, 3.8], o: { skin: '#d9a47e', hair: '#22201e', hairStyle: 'short', shirt: '#7b5d3a', accent: '#e8dcc0', beard: true } },
  game:    { name: 'Ece Yalçın', role: 'Oyun Geliştiricisi', feet: [10.1, 0.95], o: { skin: '#f1c7a5', hair: '#2b6e6a', hairStyle: 'cap', shirt: '#c8463c', accent: null } },
};
const ACT = { reading: 'reading', checking: 'reading', waiting: 'idle', done: 'idle', idle: 'idle', error: 'idle', working: 'typing' };

export function render(state, t) {
  // state: { status: {gm:'waiting',...}, docs:n, findings:{crit,imp,ok}, board:{todo,doing,done} }
  buf.fill(C('#1e2840'));
  floor(); walls(t);
  rug(4.6, 3.2, 3, 2.6, '#6f4e7c');
  // ---- GM glass office (back-left) ----
  const bd = [P(.6, 0, 52), P(3.4, 0, 52), P(3.4, 0, 30), P(.6, 0, 30)];  // project board on back wall
  poly(bd, '#f4f1e8'); outline(bd, '#22304a');
  const b = state.board || { todo: 0, doing: 0, done: 0 }; const cols = [[b.todo, '#ffd35c'], [b.doing, '#5fd1ff'], [b.done, '#7dfca5']];
  cols.forEach(([n, c], i) => { const h = qmap(bd, .1 + i * .3, .14), h2 = qmap(bd, .3 + i * .3, .14); line(h[0], h[1], h2[0], h2[1], '#22304a'); for (let k = 0; k < Math.min(n, 5); k++) { const p = qmap(bd, .13 + i * .3, .26 + k * .15); rect(p[0], p[1], 4, 2, c); } });
  plant(.25, 3.3);
  const g = STAFF.gm, gp = P(...g.feet); g.hit = person(gp[0], gp[1], g.o, t, ACT[state.status.gm] || 'idle'); bubble(gp[0], g.hit.y, state.status.gm, t);
  desk(1.1, 1.7, 2.2, 1);
  monitor(1.2, 1.75, 16, S[state.status.gm === 'working' ? 'sheet' : 'idle'], t); papers(2.6, 1.95, Math.min(3, state.cards || 1)); mug(2.2, 2.3, 16, '#c8463c');
  glassWall(4, 0, 4, 4, 50); glassWall(0, 4, 4, 4, 50, [.55, .85]);
  // ---- game back room (back-right) ----
  wallPanel(8, 0, 8, 3, 50);
  const gd = STAFF.game, ggp = P(...gd.feet); gd.hit = person(ggp[0], ggp[1], gd.o, t, ACT[state.status.game] || 'typing'); bubble(ggp[0], gd.hit.y, state.status.game, t);
  desk(9.3, 1.5, 2, .9); monitor(9.6, 1.55, 16, S.game, t); keyboard(10.5, 1.75, 16);
  box(11.2, .3, 0, .6, .5, 30, '#2c2c44', '#3b3b5c', '#27273d'); const ar = P(11.2, .55, 24); rect(ar[0] - 2, ar[1] - 2, 5, 3, ((t / 300) | 0) % 2 ? '#ff6ad5' : '#5fd1ff');
  wallPanel(8, 3, 9.4, 3, 24); wallPanel(10.6, 3, 12, 3, 24);
  // ---- finance (center) ----
  const f = STAFF.finance, fp = P(...f.feet); f.hit = person(fp[0], fp[1], f.o, t, ACT[state.status.finance] === 'idle' ? 'typing' : ACT[state.status.finance]); bubble(fp[0], f.hit.y, state.status.finance, t);
  desk(5.2, 4.4, 2, .9); monitor(5.25, 4.45, 16, S.sheet, t); box(6.6, 4.6, 16, .35, .3, 3, '#3b3b3b', '#2b2b2b', '#232323'); mug(6.25, 4.95, 16);
  plant(7.6, 3.4); cooler(7.0, .35, t);
  // ---- inside sales (front-left) ----
  const s = STAFF.sales, sp = P(...s.feet); s.hit = person(sp[0], sp[1], s.o, t, ACT[state.status.sales] || 'idle'); bubble(sp[0], s.hit.y, state.status.sales, t);
  desk(2.0, 6.0, 2.6, 1.15); monitor(2.1, 6.05, 16, S.curve, t); keyboard(3.1, 6.75, 16);
  papers(4.05, 6.1, Math.max(1, Math.min(6, state.docs || 1))); // stack = number of documents
  const op = [P(3.3, 6.15, 16.5), P(3.9, 6.15, 16.5), P(3.9, 6.5, 16.5), P(3.3, 6.5, 16.5)]; poly(op, '#ffffff'); outline(op, '#7d879a'); // open spec
  for (let i = 0; i < 3; i++) { const a = qmap(op, .15, .25 + i * .22), c = qmap(op, .85, .25 + i * .22); line(a[0], a[1], c[0], c[1], '#9aa3b5'); }
  if (state.status.sales === 'reading' && ((t / 450) | 0) % 2) { const pg = qmap(op, .5, .1); line(pg[0], pg[1], pg[0] + 3, pg[1] - 3, '#ffffff'); }
  const cv = [P(4.0, 6.6, 16.5), P(4.5, 6.6, 16.5), P(4.5, 7.0, 16.5), P(4.0, 7.0, 16.5)]; poly(cv, '#fffbe8'); outline(cv, '#7d879a'); // pump curve sheet
  for (let i = 0; i < 6; i++) { const p = qmap(cv, .15 + i * .14, .2 + i * i * .02); px(p[0], p[1], '#c8463c'); }
  // ---- technical quality (front-right) ----
  const q = STAFF.quality, qp = P(...q.feet); q.hit = person(qp[0], qp[1], q.o, t, ACT[state.status.quality] || 'idle'); bubble(qp[0], q.hit.y, state.status.quality, t);
  desk(7.6, 6.0, 2.4, 1.15); monitor(7.7, 6.05, 16, S.check, t); papers(9.35, 6.15, 2);
  const mg = P(8.9, 6.6, 17); rect(mg[0], mg[1] - 1, 3, 3, '#5fd1ff'); line(mg[0] + 3, mg[1] + 2, mg[0] + 5, mg[1] + 4, '#3b3b3b'); // magnifier
  // drawing board (tilted)
  box(10.6, 6.0, 0, .15, .15, 22, '#6c5a46', '#7d6a54', '#5d4c3b'); box(11.1, 7.2, 0, .15, .15, 22, '#6c5a46', '#7d6a54', '#5d4c3b');
  const db = [P(10.4, 6.0, 40), P(11.3, 6.0, 34), P(11.3, 7.5, 22), P(10.4, 7.5, 28)];
  poly(db, '#f6f2e6'); outline(db, '#22304a');
  for (let i = 0; i < 4; i++) { const a = qmap(db, .2, .2 + i * .18), c = qmap(db, .8, .2 + i * .18); line(a[0], a[1], c[0], c[1], '#2c5fa8'); }
  // control panel cabinet with LEDs
  const cab = box(11.0, 4.3, 0, .9, .6, 30, '#3a3f4b', '#4a505e', '#3a3f4b');
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const p = qmap(cab.fxp, .2 + i * .2, .35 + j * .18); const on = ((t / 350 + i * 3 + j * 5) | 0) % 4; px(p[0], p[1], on ? (i + j) % 3 ? '#57e06d' : '#ff5b4d' : '#203024'); }
  // ---- purchasing (coming soon) ----
  desk(4.9, 8.0, 2, .9); const sg = P(5.9, 8.4, 17); rect(sg[0] - 6, sg[1] - 6, 13, 7, '#ffd35c'); outline([[sg[0] - 7, sg[1] - 7], [sg[0] + 7, sg[1] - 7], [sg[0] + 7, sg[1] + 1], [sg[0] - 7, sg[1] + 1]], '#1b2233');
  plant(.4, 8.8); plant(9.0, 9.2);
  ctx.putImageData(img, 0, 0);
}
export function hitTest(lx, ly) {
  for (const [k, v] of Object.entries(STAFF)) { const h = v.hit; if (h && lx >= h.x && lx <= h.x + h.w && ly >= h.y - 14 && ly <= h.y + h.h) return k; }
  return null;
}
export const PURCHASING_SPOT = () => P(5.9, 8.4, 30);
