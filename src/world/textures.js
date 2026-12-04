import * as THREE from 'three';
import { mulberry32 } from '../map/fallback.js';

// Textures painted in code (no image files): asphalt, concrete, grass and HDB facades.

let maxAniso = 4;
export function setMaxAnisotropy(n) { maxAniso = n; }

function canvasTexture(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function speckle(ctx, w, h, base, spread, seed, specks = 0, speckColours = []) {
  const rand = mulberry32(seed);
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = (rand() - 0.5) * spread;
    img.data[i * 4] = base[0] + v;
    img.data[i * 4 + 1] = base[1] + v;
    img.data[i * 4 + 2] = base[2] + v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < specks; i++) {
    ctx.fillStyle = speckColours[Math.floor(rand() * speckColours.length)];
    const s = 1 + rand() * 2;
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
  // soft large-scale blotches so tiling is less obvious
  for (let i = 0; i < 18; i++) {
    const x = rand() * w, y = rand() * h, r = 20 + rand() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.5;
    g.addColorStop(0, dark ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

export function makeTextures() {
  return {
    asphalt: canvasTexture(512, 512, (ctx, w, h) => {
      speckle(ctx, w, h, [66, 68, 72], 26, 1, 2600, ['#8a8a8a', '#2a2a2c', '#5a5550']);
      // faint tyre polish bands along the road
      ctx.fillStyle = 'rgba(20,20,22,0.10)';
      ctx.fillRect(w * 0.18, 0, w * 0.14, h);
      ctx.fillRect(w * 0.68, 0, w * 0.14, h);
    }),
    grass: canvasTexture(256, 256, (ctx, w, h) => speckle(ctx, w, h, [86, 128, 60], 40, 2, 1500, ['#6f9a4a', '#4f7a35', '#9ab865'])),
    park: canvasTexture(256, 256, (ctx, w, h) => speckle(ctx, w, h, [74, 122, 54], 38, 3, 1500, ['#5f8f44', '#3f6a2c'])),
    pavement: canvasTexture(256, 256, (ctx, w, h) => {
      speckle(ctx, w, h, [176, 172, 165], 16, 4, 600, ['#9a968e', '#c8c4bc']);
      ctx.strokeStyle = 'rgba(80,80,80,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i <= w; i += 64) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke(); }
      for (let i = 0; i <= h; i += 64) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(w, i); ctx.stroke(); }
    }),
    // One tile = one 3.2 m bay of one 2.8 m storey of an HDB block: white wall,
    // a window with a ledge, an air-con ledge and a coloured band.
    hdb: canvasTexture(128, 112, (ctx, w, h) => {
      ctx.fillStyle = '#f4f2ec';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e4e0d6';
      ctx.fillRect(0, h - 10, w, 10); // floor slab edge
      ctx.fillStyle = '#c9c4b8';
      ctx.fillRect(0, h - 12, w, 2);
      // window
      ctx.fillStyle = '#3e4d5c';
      ctx.fillRect(18, 22, 70, 52);
      const g = ctx.createLinearGradient(18, 22, 88, 74);
      g.addColorStop(0, 'rgba(190,215,235,0.75)');
      g.addColorStop(0.5, 'rgba(110,135,160,0.45)');
      g.addColorStop(1, 'rgba(60,80,100,0.6)');
      ctx.fillStyle = g;
      ctx.fillRect(20, 24, 66, 48);
      ctx.fillStyle = '#e9e6de';
      ctx.fillRect(52, 22, 3, 52); // mullion
      ctx.fillRect(16, 74, 74, 5); // sill
      // air-con ledge and grille
      ctx.fillStyle = '#d9d4c8';
      ctx.fillRect(96, 46, 26, 30);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let y = 50; y < 74; y += 4) ctx.fillRect(98, y, 22, 1.5);
    }),
    voidDeck: canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#2b2d30';
      ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,255,255,0.08)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#d8d3c8';
      ctx.fillRect(0, 0, 18, h); // pillar
      ctx.fillRect(0, 0, w, 14); // beam
    }),
    shophouse: canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#ebe5d8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#56636f';
      for (let x = 10; x < w; x += 40) ctx.fillRect(x, 30, 26, 60);
      ctx.fillStyle = 'rgba(150,180,205,0.5)';
      for (let x = 12; x < w; x += 40) ctx.fillRect(x, 32, 22, 30);
    }),
    roof: canvasTexture(128, 128, (ctx, w, h) => speckle(ctx, w, h, [150, 148, 142], 22, 5, 300, ['#7a7a75'])),
    kerb: canvasTexture(64, 64, (ctx, w, h) => {
      speckle(ctx, w, h, [196, 194, 188], 18, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let x = 0; x < w; x += 32) ctx.fillRect(x, 0, 1, h);
    }),
  };
}

// Round speed-limit sign face.
export function speedSignTexture(limit) {
  return canvasTexture(128, 128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d0021b';
    ctx.lineWidth = 14;
    ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 10, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 54px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(limit), s / 2, s / 2 + 3);
  }, false);
}

export function giveWayTexture() {
  return canvasTexture(128, 128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const tri = (inset) => {
      ctx.beginPath();
      ctx.moveTo(inset * 1.2, inset);
      ctx.lineTo(s - inset * 1.2, inset);
      ctx.lineTo(s / 2, s - inset * 1.4);
      ctx.closePath();
    };
    ctx.fillStyle = '#d0021b'; tri(4); ctx.fill();
    ctx.fillStyle = '#ffffff'; tri(20); ctx.fill();
  }, false);
}

export function stopSignTexture() {
  return canvasTexture(128, 128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + (i * Math.PI) / 4;
      pts.push([s / 2 + Math.cos(a) * (s / 2 - 2), s / 2 + Math.sin(a) * (s / 2 - 2)]);
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.fill();
    ctx.fillStyle = '#d0021b';
    ctx.save(); ctx.translate(s / 2, s / 2); ctx.scale(0.9, 0.9); ctx.translate(-s / 2, -s / 2);
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p))); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', s / 2, s / 2 + 2);
  }, false);
}

export function busStopTexture() {
  return canvasTexture(64, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b5fae';
    ctx.fillRect(4, 4, w - 8, 56);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BUS', w / 2, 44);
    ctx.fillStyle = '#222';
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText('STOP', w / 2, 84);
  }, false);
}
