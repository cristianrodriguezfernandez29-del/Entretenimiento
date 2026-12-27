// LUNARIA · Texturas procedurales, máscara de suciedad y utilidades de dibujo
import * as THREE from '../vendor/three.module.js';

export const GRID_W = 256;
export const GRID_H = 128;
export const GRID_N = GRID_W * GRID_H;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const suavizar = (t) => t * t * (3 - 2 * t);

export function normalizar3(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function hexRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------------------------------------------------------------------------
// Rejilla esférica equirectangular (idéntica al mapeo UV de SphereGeometry)
// ---------------------------------------------------------------------------
export const DIRS = new Float32Array(GRID_N * 3);
(function buildDirs() {
  for (let j = 0; j < GRID_H; j++) {
    const v = (j + 0.5) / GRID_H;
    const theta = (1 - v) * Math.PI;
    const st = Math.sin(theta);
    const y = Math.cos(theta);
    for (let i = 0; i < GRID_W; i++) {
      const u = (i + 0.5) / GRID_W;
      const phi = u * Math.PI * 2;
      const idx = (j * GRID_W + i) * 3;
      DIRS[idx] = -Math.cos(phi) * st;
      DIRS[idx + 1] = y;
      DIRS[idx + 2] = Math.sin(phi) * st;
    }
  }
})();

export function dirDesdeUv(u, v) {
  const theta = (1 - v) * Math.PI;
  const st = Math.sin(theta);
  const phi = u * Math.PI * 2;
  return [-Math.cos(phi) * st, Math.cos(theta), Math.sin(phi) * st];
}

export function uvDesdeDir(d) {
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  const y = clamp(d[1] / l, -1, 1);
  const theta = Math.acos(y);
  let u = Math.atan2(d[2] / l, -d[0] / l) / (Math.PI * 2);
  if (u < 0) u += 1;
  return { u, v: 1 - theta / Math.PI };
}

function recorrerCasquete(dir, radio, cb) {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const dx = dir[0] / l, dy = dir[1] / l, dz = dir[2] / l;
  const cosR = Math.cos(clamp(radio, 0.004, Math.PI));
  const thetaC = Math.acos(clamp(dy, -1, 1));
  const vC = 1 - thetaC / Math.PI;
  const dTheta = radio / Math.PI;
  const j0 = Math.max(0, Math.floor((vC - dTheta) * GRID_H - 1));
  const j1 = Math.min(GRID_H - 1, Math.ceil((vC + dTheta) * GRID_H + 1));
  let uC = Math.atan2(dz, -dx) / (Math.PI * 2);
  if (uC < 0) uC += 1;
  const iC = Math.floor(uC * GRID_W);
  for (let j = j0; j <= j1; j++) {
    const v = (j + 0.5) / GRID_H;
    const theta = (1 - v) * Math.PI;
    const st = Math.sin(theta);
    const halfW = st < 1e-4 ? GRID_W : Math.min(GRID_W, Math.ceil((GRID_W * radio) / (Math.PI * 2 * st)) + 1);
    for (let ii = -halfW; ii <= halfW; ii++) {
      const i = ((iC + ii) % GRID_W + GRID_W) % GRID_W;
      const idx = j * GRID_W + i;
      const p = idx * 3;
      const dot = DIRS[p] * dx + DIRS[p + 1] * dy + DIRS[p + 2] * dz;
      if (dot > cosR) cb(idx, i, j);
    }
  }
}

/**
 * Aplica un trazo circular sobre la máscara (0 = limpio, 255 = sucio).
 * modo: 'limpiar' resta, 'sucio' suma, 'fijar' deja la zona limpia.
 * Devuelve el porcentaje de superficie modificado (puntos porcentuales 0-100).
 */
export function aplicarTrazo(mask, dir, radio, cantidad, modo = 'limpiar') {
  let puntos = 0;
  recorrerCasquete(dir, radio, (idx) => {
    const old = mask[idx];
    if (modo === 'limpiar') {
      if (old <= 0) return;
      const dec = cantidad;
      const real = Math.min(old, dec);
      mask[idx] = old - real;
      puntos += real;
    } else if (modo === 'sucio') {
      if (old >= 255) return;
      const real = Math.min(255 - old, cantidad);
      mask[idx] = old + real;
      puntos += real;
    } else {
      mask[idx] = 0;
      puntos += old;
    }
  });
  return (puntos / 255 / GRID_N) * 100;
}

export function porcentajeLimpio(mask) {
  let sum = 0;
  for (let i = 0; i < GRID_N; i++) sum += mask[i];
  return 100 - (sum / 255 / GRID_N) * 100;
}

/** Genera una máscara de suciedad determinista con aspecto de manchas orgánicas. */
export function generarMascara(semilla, suciedadPct, tapasExtra = []) {
  const rng = mulberry32(semilla);
  const w = new Float32Array(GRID_N);
  const dirAleatorio = () => {
    const z = rng() * 2 - 1;
    const phi = rng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    return [r * Math.cos(phi), z, r * Math.sin(phi)];
  };
  const sumar = (d, sigma, amp) => {
    const cosR = Math.cos(Math.min(Math.PI * 0.98, sigma * 2.25));
    const r2 = sigma * sigma;
    for (let idx = 0; idx < GRID_N; idx++) {
      const p = idx * 3;
      const dot = DIRS[p] * d[0] + DIRS[p + 1] * d[1] + DIRS[p + 2] * d[2];
      if (dot > cosR) {
        const ang = Math.acos(Math.min(1, dot));
        w[idx] += amp * Math.exp(-(ang * ang) / r2);
      }
    }
  };
  // Grandes mares de polvo
  for (let k = 0; k < 46; k++) sumar(dirAleatorio(), 0.24 + rng() * 0.24, 0.45 + rng() * 0.45);
  // Manchas medianas
  for (let k = 0; k < 190; k++) sumar(dirAleatorio(), 0.055 + Math.pow(rng(), 1.4) * 0.11, 0.5 + rng() * 0.9);
  // Un poco de textura de baja frecuencia
  for (let idx = 0; idx < GRID_N; idx++) {
    const p = idx * 3;
    const x = DIRS[p], y = DIRS[p + 1], z = DIRS[p + 2];
    w[idx] += 0.11 * Math.sin(x * 5.1 + y * 3.7 + 1.3 * semilla) * Math.sin(z * 4.6 - y * 2.2);
  }
  const orden = Float32Array.from(w).sort();
  const k = Math.floor(GRID_N * (1 - clamp(suciedadPct, 0, 100) / 100));
  const umbral = orden[clamp(k - 1, 0, GRID_N - 1)];
  const mask = new Uint8Array(GRID_N);
  for (let i = 0; i < GRID_N; i++) mask[i] = w[i] > umbral ? 255 : 0;
  for (const cap of tapasExtra) {
    aplicarTrazo(mask, cap.dir, cap.radio, 255, 'fijar');
    aplicarTrazo(mask, cap.dir, cap.radio, 255, 'sucio');
  }
  return mask;
}

export function codificarMascara(mask) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < mask.length; i += chunk) {
    bin += String.fromCharCode.apply(null, mask.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function decodificarMascara(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------
// Texturas de la Luna
// ---------------------------------------------------------------------------
function pintarCráterColor(ctx, cx, cy, r, rng, W, H) {
  const wrapX = [cx];
  if (cx < r * 2.2) wrapX.push(cx + W);
  if (cx > W - r * 2.2) wrapX.push(cx - W);
  for (const x of wrapX) {
    // Eyecta difusa
    let g = ctx.createRadialGradient(x, cy, r * 0.75, x, cy, r * 1.9);
    g.addColorStop(0, 'rgba(238,236,228,0.16)');
    g.addColorStop(0.5, 'rgba(232,230,222,0.07)');
    g.addColorStop(1, 'rgba(232,230,222,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, r * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Fondo del cráter con sombra interior
    g = ctx.createRadialGradient(x - r * 0.28, cy - r * 0.3, r * 0.08, x + r * 0.1, cy + r * 0.12, r);
    g.addColorStop(0, 'rgba(246,244,238,0.24)');
    g.addColorStop(0.55, 'rgba(138,134,140,0.22)');
    g.addColorStop(1, 'rgba(55,52,64,0.42)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, r * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // Borde iluminado
    ctx.lineWidth = Math.max(0.8, r * 0.13);
    ctx.strokeStyle = 'rgba(248,246,240,0.42)';
    ctx.beginPath();
    ctx.arc(x, cy, r, Math.PI * 0.92, Math.PI * 2.02);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(62,58,74,0.4)';
    ctx.beginPath();
    ctx.arc(x, cy, r * 1.01, 0.04, Math.PI * 0.92);
    ctx.stroke();

    // Pico central en cráteres grandes
    if (r > 24) {
      const pg = ctx.createRadialGradient(x - r * 0.05, cy - r * 0.05, 0, x, cy, r * 0.2);
      pg.addColorStop(0, 'rgba(240,238,230,0.5)');
      pg.addColorStop(1, 'rgba(240,238,230,0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(x, cy, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function pintarCráterAltura(ctx, cx, cy, r, W, H) {
  const wrapX = [cx];
  if (cx < r * 2.2) wrapX.push(cx + W);
  if (cx > W - r * 2.2) wrapX.push(cx - W);
  for (const x of wrapX) {
    // Eyecta elevada
    let g = ctx.createRadialGradient(x, cy, r * 0.85, x, cy, r * 1.7);
    g.addColorStop(0, 'rgba(190,190,190,0.34)');
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, r * 1.7, 0, Math.PI * 2);
    ctx.fill();
    // Borde elevado
    ctx.fillStyle = '#e2e2e2';
    ctx.beginPath();
    ctx.arc(x, cy, r * 1.03, 0, Math.PI * 2);
    ctx.fill();
    // Cuenca
    g = ctx.createRadialGradient(x, cy, r * 0.05, x, cy, r);
    g.addColorStop(0, '#666666');
    g.addColorStop(0.62, '#7e7e7e');
    g.addColorStop(0.94, '#b8b8b8');
    g.addColorStop(1, '#d8d8d8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, cy, r * 0.94, 0, Math.PI * 2);
    ctx.fill();
    if (r > 14) {
      g = ctx.createRadialGradient(x, cy, 0, x, cy, r * 0.26);
      g.addColorStop(0, '#e8e8e8');
      g.addColorStop(1, 'rgba(120,120,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, cy, r * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function crearTexturasLuna(maxAniso = 8) {
  const W = 2048, H = 1024;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rng = mulberry32(20260412);

  // Base de regolito
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#c6c4bd');
  g.addColorStop(0.5, '#d3d1c9');
  g.addColorStop(1, '#bdbbb5');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Variaciones suaves de albedo
  for (let k = 0; k < 90; k++) {
    const x = rng() * W, y = rng() * H, rx = 90 + rng() * 330, ry = 60 + rng() * 190;
    const claro = rng() > 0.48;
    for (const ox of [0, -W, W]) {
      ctx.save();
      ctx.translate(x + ox, y);
      ctx.scale(rx, ry);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, claro ? 'rgba(238,236,230,0.24)' : 'rgba(112,114,126,0.18)');
      rg.addColorStop(1, 'rgba(200,200,200,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Mares lunares (manchas oscuras basálticas)
  const mares = [
    [-0.02, 0.3, 0.17, 0.1], [0.15, 0.27, 0.11, 0.08], [0.33, 0.36, 0.12, 0.09],
    [-0.2, 0.42, 0.14, 0.09], [-0.36, 0.34, 0.09, 0.07], [0.48, 0.28, 0.07, 0.05],
    [0.05, 0.56, 0.1, 0.06], [0.63, 0.62, 0.16, 0.11], [-0.48, 0.66, 0.13, 0.08],
  ];
  for (let k = 0; k < 46; k++) {
    let x, y, rx, ry;
    if (k < mares.length) {
      const m = mares[k];
      x = (m[0] * 0.5 + 0.5) * W; y = m[1] * H; rx = m[2] * W; ry = m[3] * H;
    } else {
      x = rng() * W; y = (0.16 + rng() * 0.68) * H; rx = 45 + rng() * 130; ry = 30 + rng() * 80;
    }
    const tint = rng() > 0.5 ? [105, 111, 128] : [120, 123, 136];
    for (const ox of [0, -W, W]) {
      ctx.save();
      ctx.translate(x + ox, y);
      ctx.rotate((rng() - 0.5) * 0.7 + k * 0.3);
      ctx.scale(rx, ry);
      const rg = ctx.createRadialGradient(0.08, 0.05, 0.08, 0, 0, 1);
      rg.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},0.56)`);
      rg.addColorStop(0.55, `rgba(${tint[0]},${tint[1]},${tint[2]},0.36)`);
      rg.addColorStop(1, `rgba(${tint[0]},${tint[1]},${tint[2]},0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // Grano fino
  for (let k = 0; k < 18000; k++) {
    const x = rng() * W, y = rng() * H, s = 0.6 + rng() * 1.8;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,255,250,${0.03 + rng() * 0.08})` : `rgba(40,38,52,${0.03 + rng() * 0.07})`;
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cráteres (color y altura)
  const HW = 1024, HH = 512;
  const hc = document.createElement('canvas');
  hc.width = HW; hc.height = HH;
  const hctx = hc.getContext('2d');
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, HW, HH);
  for (let k = 0; k < 40; k++) {
    const x = rng() * HW, y = rng() * HH, rx = 40 + rng() * 150, ry = 25 + rng() * 80;
    for (const ox of [0, -HW, HW]) {
      hctx.save();
      hctx.translate(x + ox, y);
      hctx.scale(rx, ry);
      const rg = hctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      rg.addColorStop(0, 'rgba(96,96,96,0.35)');
      rg.addColorStop(1, 'rgba(128,128,128,0)');
      hctx.fillStyle = rg;
      hctx.beginPath();
      hctx.arc(0, 0, 1, 0, Math.PI * 2);
      hctx.fill();
      hctx.restore();
    }
  }
  for (let k = 0; k < 230; k++) {
    const x = rng() * W, y = rng() * H;
    const r = 3 + Math.pow(rng(), 2.8) * 78;
    pintarCráterColor(ctx, x, y, r, rng, W, H);
    pintarCráterAltura(hctx, x / 2, y / 2, r / 2, HW, HH);
  }
  // Microcráteres
  for (let k = 0; k < 1500; k++) {
    const x = rng() * W, y = rng() * H, r = 0.7 + rng() * 2.4;
    ctx.fillStyle = rng() > 0.45 ? `rgba(250,248,240,${0.1 + rng() * 0.16})` : `rgba(55,52,66,${0.1 + rng() * 0.16})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    hctx.fillStyle = rng() > 0.5 ? 'rgba(215,215,215,0.5)' : 'rgba(70,70,70,0.5)';
    hctx.beginPath();
    hctx.arc(x / 2, y / 2, Math.max(0.5, r / 2), 0, Math.PI * 2);
    hctx.fill();
  }

  // Mapa de normales a partir del mapa de altura (Sobel)
  const src = hctx.getImageData(0, 0, HW, HH).data;
  const h = new Float32Array(HW * HH);
  for (let i = 0; i < HW * HH; i++) h[i] = src[i * 4] / 255;
  const nc = document.createElement('canvas');
  nc.width = HW; nc.height = HH;
  const nctx = nc.getContext('2d');
  const nimg = nctx.createImageData(HW, HH);
  const fuerza = 3.4;
  for (let y = 0; y < HH; y++) {
    const ym = Math.max(0, y - 1), yp = Math.min(HH - 1, y + 1);
    for (let x = 0; x < HW; x++) {
      const xm = (x - 1 + HW) % HW, xp = (x + 1) % HW;
      const tl = h[ym * HW + xm], tc = h[ym * HW + x], tr = h[ym * HW + xp];
      const ml = h[y * HW + xm], mr = h[y * HW + xp];
      const bl = h[yp * HW + xm], bc = h[yp * HW + x], br = h[yp * HW + xp];
      const dx = (tr + 2 * mr + br - tl - 2 * ml - bl) / 8;
      const dy = (bl + 2 * bc + br - tl - 2 * tc - tr) / 8;
      let nx = -dx * fuerza, ny = dy * fuerza, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * HW + x) * 4;
      nimg.data[o] = Math.round((nx * 0.5 + 0.5) * 255);
      nimg.data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nimg.data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nimg.data[o + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;
  map.needsUpdate = true;
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.anisotropy = maxAniso;
  normalMap.needsUpdate = true;
  return { map, normalMap };
}

export function crearTexturaTierra(maxAniso = 8) {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const rng = mulberry32(88231);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123f82');
  g.addColorStop(0.35, '#0c4f9c');
  g.addColorStop(0.65, '#0a3f86');
  g.addColorStop(1, '#0d2f66');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Remolinos oceánicos
  for (let k = 0; k < 26; k++) {
    const x = rng() * W, y = 60 + rng() * (H - 120), rx = 60 + rng() * 160, ry = 20 + rng() * 60;
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    rg.addColorStop(0, 'rgba(60,150,225,0.22)');
    rg.addColorStop(1, 'rgba(20,80,160,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  // Continentes
  const continentes = [
    [0.2, 0.34, 1.0, 0.55], [0.24, 0.62, 0.62, 0.5], [0.5, 0.3, 1.25, 0.68],
    [0.53, 0.62, 0.55, 0.42], [0.8, 0.36, 1.2, 0.58], [0.84, 0.7, 0.5, 0.34],
  ];
  for (const [cx, cy, sx, sy] of continentes) {
    for (let k = 0; k < 46; k++) {
      const a = rng() * Math.PI * 2, rr = Math.pow(rng(), 0.65);
      const x = (cx + Math.cos(a) * rr * 0.085 * sx) * W;
      const y = (cy + Math.sin(a) * rr * 0.17 * sy) * H;
      const r = 14 + rng() * 38;
      const verde = rng();
      for (const ox of [0, -W, W]) {
        ctx.save();
        ctx.translate(x + ox, y);
        ctx.rotate(rng() * Math.PI);
        ctx.scale(1.5 + rng(), 0.7 + rng() * 0.5);
        const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        const col = verde > 0.72 ? '196,166,104' : verde > 0.35 ? '62,132,82' : '40,108,74';
        rg.addColorStop(0, `rgba(${col},0.95)`);
        rg.addColorStop(0.7, `rgba(${col},0.78)`);
        rg.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
  }
  // Casquetes polares
  for (const [y0, y1] of [[0, 55], [H, H - 48]]) {
    const pg = ctx.createLinearGradient(0, y0, 0, y1);
    pg.addColorStop(0, 'rgba(244,249,255,0.96)');
    pg.addColorStop(1, 'rgba(244,249,255,0)');
    ctx.fillStyle = pg;
    ctx.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0));
  }
  // Nubes
  for (let k = 0; k < 150; k++) {
    const x = rng() * W, y = 40 + rng() * (H - 80), rx = 22 + rng() * 95, ry = 5 + rng() * 13;
    for (const ox of [0, -W, W]) {
      ctx.save(); ctx.translate(x + ox, y); ctx.rotate((rng() - 0.5) * 0.3); ctx.scale(rx, ry);
      const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      cg.addColorStop(0, `rgba(255,255,255,${0.18 + rng() * 0.4})`);
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function crearTexturaResplandor() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function crearTexturaEtiqueta(nombre, colorCss, esLocal = false) {
  const W = 640, H = 160;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const texto = (esLocal ? 'TÚ · ' : '') + nombre.toUpperCase();
  ctx.font = '800 46px Outfit, "Trebuchet MS", sans-serif';
  const ancho = Math.min(W - 40, ctx.measureText(texto).width + 70);
  const x = (W - ancho) / 2, y = 26, h = 82, r = 41;
  ctx.beginPath();
  ctx.roundRect(x, y, ancho, h, r);
  ctx.fillStyle = 'rgba(7,11,24,0.82)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = colorCss;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, W / 2, y + h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Minimapa equirectangular
// ---------------------------------------------------------------------------
export function dibujarMinimapa(canvas, mask, opciones) {
  const { colorSucio = '#7c4dff', jugadores = [], jefe = null, baseDir = null, radioBase = 0.06 } = opciones || {};
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const img = ctx.createImageData(W, H);
  const [dr, dg, db] = hexRgb(colorSucio);
  // Oscurece el color de la suciedad para que el mapa tenga contraste sin neón.
  const mr = Math.round(dr * 0.58 + 10 * 0.42);
  const mg = Math.round(dg * 0.58 + 14 * 0.42);
  const mb = Math.round(db * 0.58 + 30 * 0.42);
  const sx = GRID_W / W, sy = GRID_H / H;
  for (let y = 0; y < H; y++) {
    const j = Math.min(GRID_H - 1, Math.floor(y * sy));
    for (let x = 0; x < W; x++) {
      const i = Math.min(GRID_W - 1, Math.floor(x * sx));
      const m = mask[j * GRID_W + i] / 255;
      const o = (y * W + x) * 4;
      // limpio: gris lunar claro; sucio: color del sector
      img.data[o] = Math.round(212 * (1 - m) + mr * m);
      img.data[o + 1] = Math.round(214 * (1 - m) + mg * m);
      img.data[o + 2] = Math.round(224 * (1 - m) + mb * m);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Retícula
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  for (let k = 1; k < 4; k++) {
    ctx.beginPath(); ctx.moveTo((W * k) / 4, 0); ctx.lineTo((W * k) / 4, H); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();

  const pintarPunto = (dir, color, radio, borde = '#08101f') => {
    const { u, v } = uvDesdeDir(dir);
    const x = u * W, y = (1 - v) * H;
    ctx.beginPath();
    ctx.arc(x, y, radio, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = borde;
    ctx.stroke();
  };
  if (baseDir) {
    ctx.beginPath();
    const { u, v } = uvDesdeDir(baseDir);
    ctx.arc(u * W, (1 - v) * H, Math.max(3, radioBase * W), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  if (jefe) pintarPunto(jefe, '#ff4d6d', 4.5, '#2a0614');
  for (const j of jugadores) {
    if (j.dir) pintarPunto(j.dir, j.colorCss || '#ffffff', j.local ? 4.2 : 3.4);
  }
}
