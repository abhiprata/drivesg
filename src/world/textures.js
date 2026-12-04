import * as THREE from 'three';
import { mulberry32 } from '../map/fallback.js';

// Small, chunky textures drawn in code with nearest-neighbour filtering: the PS2 look.

function canvasTexture(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapNearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function noise(ctx, size, base, spread, seed) {
  const rand = mulberry32(seed);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = (rand() - 0.5) * spread;
    img.data[i * 4] = Math.max(0, Math.min(255, base[0] + v));
    img.data[i * 4 + 1] = Math.max(0, Math.min(255, base[1] + v));
    img.data[i * 4 + 2] = Math.max(0, Math.min(255, base[2] + v));
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

export function makeTextures() {
  return {
    asphalt: canvasTexture(32, (ctx, s) => noise(ctx, s, [72, 74, 78], 22, 1)),
    grass: canvasTexture(32, (ctx, s) => {
      noise(ctx, s, [96, 132, 70], 34, 2);
    }),
    park: canvasTexture(32, (ctx, s) => noise(ctx, s, [78, 128, 62], 30, 3)),
    pavement: canvasTexture(32, (ctx, s) => {
      noise(ctx, s, [168, 164, 156], 18, 4);
      ctx.fillStyle = 'rgba(90,90,90,0.35)';
      for (let i = 0; i < s; i += 8) { ctx.fillRect(i, 0, 1, s); ctx.fillRect(0, i, s, 1); }
    }),
    windows: canvasTexture(16, (ctx, s) => {
      // one 4 m x 3 m wall tile: a window band with a ledge, HDB-style
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#5d6a78';
      ctx.fillRect(2, 5, 12, 6);
      ctx.fillStyle = '#8fa3b5';
      ctx.fillRect(3, 6, 4, 4);
      ctx.fillRect(9, 6, 4, 4);
      ctx.fillStyle = '#d8d2c6';
      ctx.fillRect(0, 12, s, 2);
    }),
    roof: canvasTexture(16, (ctx, s) => noise(ctx, s, [150, 146, 140], 20, 5)),
  };
}

// Roundel speed sign face as a texture.
export function speedSignTexture(limit) {
  return canvasTexture(64, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d0021b';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 5, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 26px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(limit), s / 2, s / 2 + 1);
  }, false);
}

export function giveWayTexture() {
  return canvasTexture(64, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const tri = (inset) => {
      ctx.beginPath();
      ctx.moveTo(inset * 1.2, inset);
      ctx.lineTo(s - inset * 1.2, inset);
      ctx.lineTo(s / 2, s - inset * 1.4);
      ctx.closePath();
    };
    ctx.fillStyle = '#d0021b'; tri(2); ctx.fill();
    ctx.fillStyle = '#ffffff'; tri(10); ctx.fill();
  }, false);
}
