// Draws the animated picture of a giveaway: a present opens, the bunny pops out holding a prize, more prizes lie at both corners.
// Runs in a worker thread, because drawing takes several seconds and must not stop the bot.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { GifEncoder, GlobalFonts, createCanvas, loadImage } from "@napi-rs/canvas";

const file = fileURLToPath(import.meta.url);
const assets = path.join(path.dirname(file), "..", "assets");
const W = 800, H = 320, FPS = 14, SECONDS = 5, TIMEOUT = 3 * 60 * 1000;
const BG = "#1a1a1e", BG_RGB = [26, 26, 30], TAU = Math.PI * 2;
const FLOOR = 302, CX = 158; // the floor and the middle of the present
const SIZE = 130; // longest side of a prize at scale 1

// color: "#rrggbb"; files: the prize pictures (1 to 6). Resolves to the GIF.
export function renderGiveaway(color, files) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, { workerData: { giveaway: { color, files } } });
    const timer = setTimeout(() => worker.terminate(), TIMEOUT);
    worker.once("message", (gif) => resolve(Buffer.from(gif)));
    worker.once("error", reject);
    worker.once("exit", () => { clearTimeout(timer); reject(new Error("the picture was not finished")); });
  });
}

const canvas = (w, h) => { const c = createCanvas(Math.ceil(w), Math.ceil(h)); return [c, c.getContext("2d")]; };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t));
const overshoot = (t) => 1 + 2.9 * (clamp(t) - 1) ** 3 + 1.9 * (clamp(t) - 1) ** 2;

// A prize picture without its empty edges, with a soft shadow. cover: how much of the bunny's chest it would hide.
async function loadPrize(source) {
  const image = await loadImage(source);
  const k = Math.min(1, 400 / Math.max(image.width, image.height));
  const [full, fx] = canvas(image.width * k, image.height * k);
  fx.imageSmoothingQuality = "high";
  fx.drawImage(image, 0, 0, full.width, full.height);
  const { data } = fx.getImageData(0, 0, full.width, full.height);
  let [left, top, right, bottom, filled] = [full.width, full.height, 0, 0, 0];
  for (let y = 0; y < full.height; y++) for (let x = 0; x < full.width; x++) {
    if (data[(y * full.width + x) * 4 + 3] < 40) continue;
    filled++;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  const [w0, h0] = [right - left + 1, bottom - top + 1];
  // Where the upper half sits: the lower half disappears in the present when the bunny holds it.
  let [from, to] = [right, left];
  for (let y = top; y < top + h0 * 0.5; y++) for (let x = left; x <= right; x++) if (data[(y * full.width + x) * 4 + 3] >= 40) { from = Math.min(from, x); to = Math.max(to, x); }
  const scale = SIZE / Math.max(w0, h0), [w, h] = [w0 * scale, h0 * scale], Z = 3, pad = 12;
  const [out, x] = canvas((w + pad * 2) * Z, (h + pad * 2) * Z);
  x.imageSmoothingQuality = "high";
  x.scale(Z, Z);
  x.shadowColor = "rgba(20,12,22,.55)"; x.shadowBlur = 7 * Z; x.shadowOffsetY = 2 * Z;
  x.drawImage(full, left, top, w0, h0, pad, pad, w, h);
  return { w, h, upper: { width: (to - from + 1) * scale, off: ((from + to) / 2 - (left + right) / 2) * scale }, cover: filled * scale * scale, draw: (ctx) => { ctx.imageSmoothingQuality = "high"; ctx.drawImage(out, -w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2); } };
}

// The bunny of the ticket pictures in the wanted colour, without its sign (402x512, drawn 4x).
async function loadBunny(rgb) {
  const BW = 402, BH = 512, Z = 4;
  const [small, sx] = canvas(BW, BH);
  sx.drawImage(await loadImage(path.join(assets, "giveaway-bunny.png")), 0, 0);
  const pixels = sx.getImageData(0, 0, BW, BH), d = pixels.data;
  const sign = new Uint8Array(BW * BH), todo = [[150, 270]];
  while (todo.length) {
    const [x, y] = todo.pop(), k = y * BW + x;
    if (x < 0 || y < 0 || x >= BW || y >= BH || sign[k] || d[k * 4 + 3] < 90) continue;
    sign[k] = 1;
    todo.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  for (let y = 2; y < BH - 2; y++) for (let x = 2; x < BW - 2; x++)
    for (let n = 0; n < 25; n++) if (sign[(y + (n % 5) - 2) * BW + x + Math.floor(n / 5) - 2]) { d[(y * BW + x) * 4 + 3] = 0; break; }
  sx.putImageData(pixels, 0, 0);
  const [big, x] = canvas(BW * Z, BH * Z);
  x.imageSmoothingQuality = "high"; x.filter = "blur(2px)";
  x.drawImage(small, 0, 0, big.width, big.height);
  const out = x.getImageData(0, 0, big.width, big.height), e = out.data;
  for (let k = 0; k < e.length; k += 4) { [e[k], e[k + 1], e[k + 2]] = rgb; e[k + 3] = 255 * clamp((e[k + 3] / 255 - 0.5) * 6 + 0.5); }
  x.putImageData(out, 0, 0);
  return big;
}

async function draw({ color, files }) {
  GlobalFonts.registerFromPath(path.join(assets, "fonts", "Shrikhand.ttf"), "Shrikhand");
  const rgb = color.match(/[0-9a-f]{2}/gi).map((v) => parseInt(v, 16));
  const mix = (to, t) => `rgb(${rgb.map((v, i) => Math.round(lerp(v, to[i], t)))})`;
  const MAIN = mix(rgb, 0), LIGHT = mix([255, 255, 255], 0.55), SHADE = mix(BG_RGB, 0.7);
  const prizes = await Promise.all(files.map(loadPrize));
  const at = (i) => prizes[i % prizes.length];

  // The bunny holds the prize that hides the most of its chest.
  const best = prizes.reduce((a, b) => (b.cover > a.cover ? b : a));
  const thin = best.cover < SIZE * SIZE * 0.3; // a shovel or a saw: it holds three of them
  const size = thin ? 1.3 : Math.min(1.6, Math.max(1.2, 150 / best.upper.width));
  const bunny = await loadBunny(rgb);
  const [heldBig, h] = canvas(1608, 2048);
  h.scale(4, 4);
  // The sign covered the chest, so it is drawn here: the body and the top of the apron with its seam.
  h.lineJoin = h.lineCap = "round";
  h.fillStyle = MAIN;
  h.beginPath(); h.moveTo(131, 346); h.bezierCurveTo(134, 310, 134, 285, 140, 262); h.lineTo(250, 262); h.bezierCurveTo(254, 290, 250, 315, 248, 336); h.lineTo(236, 346); h.fill();
  h.fillStyle = BG;
  h.beginPath(); h.moveTo(152, 350); h.lineTo(158, 292); h.quadraticCurveTo(160, 282, 170, 282); h.lineTo(218, 282); h.quadraticCurveTo(227, 282, 229, 292); h.lineTo(236, 350); h.fill();
  h.strokeStyle = MAIN; h.lineWidth = 5; h.setLineDash([9, 9]);
  h.beginPath(); h.moveTo(160, 340); h.lineTo(167, 298); h.quadraticCurveTo(168, 292, 174, 292); h.lineTo(213, 292); h.quadraticCurveTo(219, 292, 220, 298); h.lineTo(227, 334); h.stroke();
  h.setLineDash([]);
  h.drawImage(bunny, 0, 0, 402, 512);
  h.save();
  h.translate(209 - best.upper.off * size, Math.max(300, 246 + (best.h * size) / 2)); // its top edge stays below the mouth
  h.scale(size, size);
  const copies = thin ? [[-34, 0], [34, 0], [0, 0]] : best.h * size < 110 ? [[0, best.h * 0.6], [0, 0]] : [[0, 0]]; // flat ones are stacked
  for (const [dx, dy] of copies) { h.save(); h.translate(dx, dy); best.draw(h); h.restore(); }
  h.restore();
  for (const [a, b, rx, ry] of [[115, 304, 19, 24], [301, 290, 18, 22]]) { // paws in front
    h.save(); h.beginPath(); h.ellipse(a, b, rx, ry, 0, 0, TAU); h.clip(); h.fillStyle = BG; h.fillRect(0, 0, 402, 512); h.drawImage(bunny, 0, 0, 402, 512); h.restore();
  }
  const [held, hx] = canvas(204, 260);
  hx.imageSmoothingQuality = "high";
  hx.drawImage(heldBig, 0, 0, 204, 260);

  // [prize, sideways, scale, behind the present]; mirrored on the left, with the prizes in another order
  const PILE = [[at(1), 110, 0.64, true], [at(2), 62, 0.5], [at(3), 118, 0.56], [at(5), -110, 0.64, true], [at(4), -62, 0.5], [at(6), -118, 0.56]];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const COLORS = [MAIN, LIGHT, "#ffffff", "#ffe27a", "#a9e3c4"];
  const confetti = Array.from({ length: 44 }, (_, i) => ({ angle: -Math.PI / 2 + (random() - 0.5) * 2.1, speed: 230 + random() * 330, size: 7 + random() * 7, turn: random() * TAU, color: COLORS[i % COLORS.length] }));

  const box = (x) => {
    x.beginPath(); x.roundRect(-92, -112, 184, 112, 12); x.lineWidth = 10; x.strokeStyle = BG; x.stroke(); x.fillStyle = MAIN; x.fill();
    x.fillStyle = "#fff"; x.fillRect(-14, -112, 28, 112);
  };
  const lid = (x) => {
    x.beginPath(); x.roundRect(-104, -34, 208, 36, 10); x.lineWidth = 6; x.strokeStyle = BG; x.stroke(); x.fillStyle = MAIN; x.fill();
    x.fillStyle = "#fff"; x.fillRect(-14, -34, 28, 36); x.strokeStyle = "#fff"; x.lineWidth = 11;
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(0, -36); x.bezierCurveTo(s * 20, -86, s * 74, -78, s * 58, -50); x.bezierCurveTo(s * 48, -34, s * 20, -36, 0, -36); x.stroke(); }
    x.beginPath(); x.arc(0, -40, 10, 0, TAU); x.fill();
  };

  function frame(x, t) {
    const open = t < 1.3 ? 0 : t < 4.1 ? overshoot((t - 1.3) / 0.45) : 1 - smooth((t - 4.1) / 0.45);
    const shake = t < 1.3 ? Math.sin(t * TAU * 5) * 0.05 * smooth(t / 0.3) * smooth((1.3 - t) / 0.12) : 0;
    const settle = t > 4.55 ? Math.sin(((t - 4.55) / 0.45) * TAU) * 0.05 * (1 - (t - 4.55) / 0.45) : 0;
    const pile = (behind) => PILE.forEach(([prize, dx, scale, back], i) => {
      if (!!back !== behind) return;
      const q = (t - 1.36 - i * 0.03) / 0.4;
      x.save();
      const lift = back ? Math.max(0, PILE[i + 2][0].h * 0.56 + 14 - prize.h * scale) : 0; // looks over the prize in front of it
      x.translate(CX + dx, FLOOR - (prize.h / 2) * scale + 7 - lift - (q > 0 && q < 1 ? Math.sin(q * Math.PI) * 14 : 0));
      x.scale(scale, scale);
      prize.draw(x);
      x.restore();
    });
    x.fillStyle = BG; x.fillRect(0, 0, W, H);
    x.lineJoin = x.lineCap = "round";
    x.save();
    x.translate(CX, FLOOR); x.scale(0.9, 0.9); x.translate(-CX, -FLOOR);
    x.fillStyle = SHADE; x.beginPath(); x.ellipse(CX, FLOOR, 168, 9, 0, 0, TAU); x.fill();
    pile(true);
    if (open > 0.01) {
      const bob = open > 0.99 && t < 4.1 ? Math.sin((t - 1.75) * TAU * 1.2) * 3 : 0;
      x.save(); x.beginPath(); x.rect(0, -60, W, FLOOR - 40); x.clip(); x.drawImage(held, CX - 102, lerp(FLOOR - 110, FLOOR - 300, open) + bob); x.restore();
    }
    x.save(); x.translate(CX, FLOOR); x.rotate(shake); x.scale(1 - settle, 1 + settle);
    box(x);
    x.translate(-30 * clamp(open), lerp(-110, -430, clamp(open))); x.rotate(-0.7 * clamp(open));
    lid(x);
    x.restore();
    pile(false);
    x.restore();
    const q = t - 1.35;
    if (q > 0 && q < 2.4) for (const c of confetti) {
      x.save(); x.translate(CX + Math.cos(c.angle) * c.speed * q * 0.95, FLOOR - 120 + Math.sin(c.angle) * c.speed * q + 260 * q * q);
      x.rotate(c.turn + q * 6); x.scale(1, Math.cos(q * 9 + c.turn)); x.fillStyle = c.color; x.fillRect(-c.size / 2, -c.size / 3, c.size, c.size * 0.66); x.restore();
    }
    const pop = t > 1.35 && t < 2.1 ? 1 + Math.sin(((t - 1.35) / 0.75) * Math.PI) * 0.03 : 1;
    x.save(); x.translate(518, 160); x.scale(pop, pop); x.rotate(0.012 * Math.sin((t / SECONDS) * TAU * 2));
    x.font = '88px "Shrikhand"'; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = MAIN; x.fillText("Giveaway!", 0, 0); x.restore();
  }

  // Only the part that changed is stored, which keeps the file small.
  const gif = new GifEncoder(W, H, { repeat: 0, quality: 10 });
  const [screen, x] = canvas(W, H);
  let before = null;
  for (let i = 0; i < SECONDS * FPS; i++) {
    x.setTransform(1, 0, 0, 1, 0, 0);
    frame(x, i / FPS);
    const now = x.getImageData(0, 0, W, H).data;
    let [left, top, right, bottom] = [0, 0, W - 1, H - 1];
    if (before) {
      [left, top, right, bottom] = [W, H, -1, -1];
      for (let p = 0; p < W * H; p++) if (now[p * 4] !== before[p * 4] || now[p * 4 + 1] !== before[p * 4 + 1] || now[p * 4 + 2] !== before[p * 4 + 2]) {
        const px = p % W, py = (p / W) | 0;
        if (px < left) left = px; if (px > right) right = px; if (py < top) top = py; if (py > bottom) bottom = py;
      }
      if (right < 0) [left, top, right, bottom] = [0, 0, 0, 0];
    }
    const [w, hh] = [right - left + 1, bottom - top + 1];
    gif.addFrame(new Uint8Array(x.getImageData(left, top, w, hh).data), w, hh, { delay: Math.round(100 / FPS) * 10, left, top });
    before = now;
  }
  return gif.finish();
}

if (!isMainThread && workerData?.giveaway) draw(workerData.giveaway).then((gif) => parentPort.postMessage(gif));
