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

function hdbFacade() {
  const BW = 128, SH = 112, W = BW * 4, H = SH * 3;
  const rand = mulberry32(77);
  const wins = [];
  const colour = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = '#f3f1eb';
    ctx.fillRect(0, 0, W, H);
    // fine plaster noise
    const img = ctx.getImageData(0, 0, W, H);
    for (let i = 0; i < W * H; i++) {
      const v = (rand() - 0.5) * 10;
      img.data[i * 4] += v; img.data[i * 4 + 1] += v; img.data[i * 4 + 2] += v;
    }
    ctx.putImageData(img, 0, 0);
    for (let r = 0; r < 3; r++) {
      const y0 = r * SH;
      // floor slab and its shadow line
      ctx.fillStyle = '#e2ded3';
      ctx.fillRect(0, y0 + SH - 10, W, 10);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, y0 + SH - 1, W, 1.5);
      for (let b = 0; b < 4; b++) {
        const x0 = b * BW;
        const wx = x0 + 16, wy = y0 + 20, ww = 72, wh = 54;
        // window recess shadow, frame, glass
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 5);
        ctx.fillStyle = '#d7d4cc';
        ctx.fillRect(wx, wy, ww, wh);
        const g = ctx.createLinearGradient(wx, wy, wx + ww * 0.6, wy + wh);
        g.addColorStop(0, '#8fa6ba'); g.addColorStop(0.45, '#4e6375'); g.addColorStop(1, '#2c3a47');
        ctx.fillStyle = g;
        ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        wins.push([wx + 3, wy + 3, ww - 6, wh - 6]);
        const kind = rand();
        if (kind < 0.35) { // curtains
          const c = ['#e8dcc4', '#c9b79a', '#b9c3c9', '#d8c8c0', '#9aa5a0'][Math.floor(rand() * 5)];
          ctx.fillStyle = c;
          const cw = (ww - 6) * (0.3 + rand() * 0.4);
          ctx.fillRect(wx + 3, wy + 3, cw, wh - 6);
          ctx.fillStyle = 'rgba(0,0,0,0.12)';
          for (let x = wx + 6; x < wx + 3 + cw; x += 5) ctx.fillRect(x, wy + 3, 1.5, wh - 6);
        } else if (kind < 0.5) { // dark open window
          ctx.fillStyle = '#1d232a';
          ctx.fillRect(wx + ww / 2, wy + 3, ww / 2 - 3, wh - 6);
        }
        ctx.fillStyle = '#e6e3db';
        ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); // mullion
        ctx.fillRect(wx, wy + wh * 0.32, ww, 2.5); // transom
        ctx.fillStyle = '#eceae3';
        ctx.fillRect(wx - 4, wy + wh, ww + 8, 6); // sill
        // laundry pole holders, some with clothes
        if (rand() < 0.45) {
          ctx.fillStyle = '#9a9a96';
          ctx.fillRect(wx + 4, wy + wh + 8, ww - 8, 2);
          if (rand() < 0.6) {
            for (let k = 0; k < 4; k++) {
              ctx.fillStyle = ['#3a5f8f', '#c84a3a', '#f0f0ea', '#e2b84b', '#555'][Math.floor(rand() * 5)];
              ctx.fillRect(wx + 8 + k * 15 + rand() * 4, wy + wh + 10, 9, 10 + rand() * 6);
            }
          }
        }
        // air-con ledge with a compressor
        ctx.fillStyle = '#dcd8cd';
        ctx.fillRect(x0 + 96, y0 + 44, 28, 34);
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(x0 + 96, y0 + 77, 28, 3);
        if (rand() < 0.7) {
          ctx.fillStyle = '#f5f5f2';
          ctx.fillRect(x0 + 99, y0 + 56, 22, 18);
          ctx.fillStyle = 'rgba(0,0,0,0.25)';
          ctx.beginPath(); ctx.arc(x0 + 110, y0 + 65, 6, 0, 6.3); ctx.fill();
        }
        // rain streaks below ledges
        for (let k = 0; k < 5; k++) {
          const sx = x0 + 10 + rand() * 110, sy = y0 + 70 + rand() * 20, len = 15 + rand() * 40;
          const sg = ctx.createLinearGradient(0, sy, 0, sy + len);
          sg.addColorStop(0, 'rgba(70,70,60,0.13)'); sg.addColorStop(1, 'rgba(70,70,60,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(sx, sy, 2 + rand() * 4, len);
        }
      }
    }
  });
  // gloss map (roughness: white = matte wall, dark = shiny glass)
  const gloss = canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#262626';
    for (const [x, y, w, h] of wins) ctx.fillRect(x, y, w, h);
  });
  gloss.colorSpace = THREE.NoColorSpace;
  return { hdb: colour, hdbGloss: gloss, hdbTile: [BW * 4 / 40, SH * 3 / 40] };
}

// A clump of leaves with see-through gaps, used on the tree crowns.
function leafTexture() {
  const rand = mulberry32(31);
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 520; i++) {
      const a = rand() * 6.28, r = Math.sqrt(rand()) * 112;
      const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
      const l = 30 + rand() * 22;
      ctx.fillStyle = `hsl(${88 + rand() * 30}, ${38 + rand() * 25}%, ${l * (1 - r / 400)}%)`;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rand() * 6.28);
      ctx.beginPath();
      ctx.ellipse(0, 0, 9 + rand() * 6, 3.5 + rand() * 2.5, 0, 0, 6.28);
      ctx.fill();
      ctx.restore();
    }
  }, false);
}

function barkTexture() {
  return canvasTexture(64, 128, (ctx, w, h) => {
    speckle(ctx, w, h, [92, 78, 62], 30, 9, 200, ['#4a3c30', '#7d6a55']);
    ctx.fillStyle = 'rgba(30,22,15,0.35)';
    const rand = mulberry32(12);
    for (let i = 0; i < 14; i++) ctx.fillRect(rand() * w, 0, 1.5, h);
  });
}

export function makeTextures() {
  return {
    leaves: leafTexture(),
    bark: barkTexture(),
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
    // One tile = 4 bays (3.2 m each) x 3 storeys (2.8 m each) of an HDB block, so the
    // windows vary: some with curtains, some open, laundry poles, air-con units, and
    // rain streaks running down from the ledges. hdbGloss is the matching shininess map.
    ...hdbFacade(),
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
    // low-rise (schools, shops, car parks): ribbon windows between concrete bands, 4 m x 4 m tile
    shophouse: canvasTexture(256, 256, (ctx, w, h) => {
      speckle(ctx, w, h, [226, 222, 212], 12, 21);
      const g = ctx.createLinearGradient(0, 70, 0, 190);
      g.addColorStop(0, '#9fb3c4'); g.addColorStop(0.5, '#56697a'); g.addColorStop(1, '#34424f');
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, 66, w, 128);
      ctx.fillStyle = g;
      ctx.fillRect(0, 70, w, 120);
      ctx.fillStyle = '#d8d6d0';
      for (let x = 0; x < w; x += 64) ctx.fillRect(x, 70, 5, 120); // mullions
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(0, 70, w, 30);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, 194, w, 4);
      const rand = mulberry32(5);
      for (let k = 0; k < 10; k++) {
        const sx = rand() * w, sy = 198, len = 20 + rand() * 40;
        const sg = ctx.createLinearGradient(0, sy, 0, sy + len);
        sg.addColorStop(0, 'rgba(60,60,50,0.15)'); sg.addColorStop(1, 'rgba(60,60,50,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(sx, sy, 3, len);
      }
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
