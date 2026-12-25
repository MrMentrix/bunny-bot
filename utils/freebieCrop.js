// Crops a screenshot of the Hay Day store "Free Daily Gift" tile to the tile itself (landscape).
// Tablet/landscape screenshots are cropped as they are; portrait phone screenshots are re-laid out
// side by side (text + claim button on the left, item on the right). Returns null if no tile was found.
import { createCanvas, loadImage } from "@napi-rs/canvas";

const near = (p, c, t) => Math.abs(p[0] - c[0]) <= t && Math.abs(p[1] - c[1]) <= t && Math.abs(p[2] - c[2]) <= t;
const BORDER = [240, 200, 125]; // cream rim around the tile (varies a bit between top and sides)
const LIP = [172, 96, 16]; // dark brown lower edge of the tile

function isBorder(p) {
  return p[0] > 226 && p[1] >= 172 && p[1] <= 222 && p[2] >= 88 && p[2] <= 160;
}

export function findTile(data, w, h) {
  const px = (x, y) => {
    const i = (y * w + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  };
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  // top rim: first cream line from the top (the Claim button's white rim further down must not match)
  let top = -1;
  for (let y = 0; y < h - 8; y++) if (isBorder(px(cx, y)) && !isBorder(px(cx, y + 6))) { top = y; break; }
  // Dark lower edge: scan upwards from the bottom so the Claim button's own brown shadow does not match. The exact color
  // first, because the shadow under the tile is similar.
  const lipWithin = (t) => {
    for (let y = h - 1; y > top + 200; y--) {
      if (!near(px(cx, y), LIP, t) || near(px(cx, y - 8), LIP, t)) continue;
      let lip = y - 7;
      while (lip > top && near(px(cx, lip - 1), LIP, t)) lip--;
      return lip;
    }
    return -1;
  };
  const exact = top < 0 ? -1 : lipWithin(10);
  const lip = top < 0 || exact >= 0 ? exact : lipWithin(28);
  if (top < 0 || lip < 0) return null;
  // The rim runs along the whole side (it gets darker in the lower half), a light spot in the gift (rope, paper) only along
  // a bit of it. So a column counts as rim only if it is cream at most of these heights.
  const heights = Array.from({ length: 21 }, (_, i) => Math.round(top + (lip - top) * (0.08 + i * 0.017)));
  const isRim = (x) => heights.filter((y) => isBorder(px(x, y))).length >= heights.length * 0.8;
  let left = -1;
  for (let x = cx; x > 0; x--) if (isRim(x)) { left = x; break; }
  let right = -1;
  for (let x = cx; x < w - 1; x++) if (isRim(x)) { right = x; break; }
  if ([top, lip, left, right].some((v) => v < 0)) return null;
  const tile = { left, top, right, bottom: lip, w: right - left, h: lip - top };
  if (tile.w < w * 0.3 || tile.h < h * 0.15) return null;
  return tile;
}

export async function cropFreebie(buffer) {
  const img = await loadImage(buffer);
  const src = createCanvas(img.width, img.height);
  const sctx = src.getContext("2d");
  sctx.drawImage(img, 0, 0);
  const tile = findTile(sctx.getImageData(0, 0, img.width, img.height).data, img.width, img.height);
  if (!tile) return null;

  const inset = 3; // drop the rim line itself
  const { left, top, w, h } = tile;
  if (w / h >= 1.3) {
    const out = createCanvas(w - inset * 2, h - inset * 2);
    out.getContext("2d").drawImage(src, left + inset, top + inset, w - inset * 2, h - inset * 2, 0, 0, out.width, out.height);
    return out.encode("png");
  }

  // Portrait tile -> landscape layout: [timer, title, text, claim] left, [item, label] right.
  const W = 2000;
  const H = 1000;
  const out = createCanvas(W, H);
  const ctx = out.getContext("2d");
  // Background runs from the darker upper tile colour (text side) to the lighter lower one (item side).
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, "#dc9124");
  grad.addColorStop(0.45, "#ea9f2b");
  grad.addColorStop(1, "#f5c030");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const info = { y0: top + h * 0.03, y1: top + h * 0.4 };
  const item = { y0: top + h * 0.5, y1: top + h * 0.86 };
  // Draw a patch with softly faded edges so no seams show against the background.
  const place = (box, cx, cy, maxW, maxH) => {
    const sh = box.y1 - box.y0;
    const sw = w - inset * 2;
    const scale = Math.min(maxW / sw, maxH / sh);
    const dw = Math.round(sw * scale);
    const dh = Math.round(sh * scale);
    const patch = createCanvas(dw, dh);
    const pctx = patch.getContext("2d");
    pctx.drawImage(src, left + inset, box.y0, sw, sh, 0, 0, dw, dh);
    const fade = (x0, y0, x1, y1) => {
      const g = pctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.07, "rgba(0,0,0,1)");
      g.addColorStop(0.93, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      pctx.globalCompositeOperation = "destination-in";
      pctx.fillStyle = g;
      pctx.fillRect(0, 0, dw, dh);
    };
    fade(0, 0, dw, 0);
    fade(0, 0, 0, dh);
    ctx.drawImage(patch, Math.round(cx - dw / 2), Math.round(cy - dh / 2));
  };
  place(info, W * 0.28, H * 0.5, W * 0.52, H * 0.9);
  place(item, W * 0.74, H * 0.5, W * 0.46, H * 0.84);
  return out.encode("png");
}
