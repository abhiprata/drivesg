import * as THREE from 'three';

// One texture holding every letter we need, so thousands of street names and HDB
// block numbers can be drawn as simple quads in a single draw call.

const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-\'.&()/,';
const COLS = 16;
const CW = 64, CH = 96;

let atlas = null;

export function getAtlas() {
  if (atlas) return atlas;
  const rows = Math.ceil(CHARS.length / COLS);
  const c = document.createElement('canvas');
  c.width = COLS * CW;
  c.height = rows * CH;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 ${CH * 0.72}px "Helvetica Neue", Arial, sans-serif`;
  const glyphs = {};
  [...CHARS].forEach((ch, i) => {
    const x = (i % COLS) * CW, y = Math.floor(i / COLS) * CH;
    ctx.fillText(ch, x + 4, y + CH * 0.78);
    const w = Math.min(CW - 4, ctx.measureText(ch).width + 4);
    glyphs[ch] = {
      u0: x / c.width, u1: (x + w + 2) / c.width,
      v0: 1 - (y + CH) / c.height, v1: 1 - y / c.height,
      aspect: (w + 2) / CH,
    };
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  atlas = { tex, glyphs };
  return atlas;
}

export function textWidth(text, height) {
  const { glyphs } = getAtlas();
  let w = 0;
  for (const ch of text) w += (glyphs[ch] || glyphs[' ']).aspect * height * 0.92;
  return w;
}

// Push quads for `text` into a layer chunk. origin = [x,y,z] of the text's centre-left
// baseline area; right/up are unit vectors. align: 0 left, 0.5 centre.
export function pushText(c, text, origin, right, up, height, color, align = 0.5) {
  const { glyphs } = getAtlas();
  const total = textWidth(text, height);
  let x = -total * align;
  for (const ch of text) {
    const g = glyphs[ch] || glyphs[' '];
    const w = g.aspect * height;
    if (ch !== ' ') {
      const p = (dx, dy) => [
        origin[0] + right[0] * dx + up[0] * dy,
        origin[1] + right[1] * dx + up[1] * dy,
        origin[2] + right[2] * dx + up[2] * dy,
      ];
      const a = p(x, 0), b = p(x + w, 0), d = p(x + w, height), e = p(x, height);
      const verts = [a, b, d, a, d, e];
      const uvs = [[g.u0, g.v0], [g.u1, g.v0], [g.u1, g.v1], [g.u0, g.v0], [g.u1, g.v1], [g.u0, g.v1]];
      for (let k = 0; k < 6; k++) {
        c.pos.push(...verts[k]);
        c.uv.push(...uvs[k]);
        c.col.push(color[0], color[1], color[2]);
      }
    }
    x += w * 0.92;
  }
  return total;
}
