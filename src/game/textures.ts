import * as THREE from 'three';

export interface BuildingTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  metersPerTileX: number;
  metersPerTileY: number;
}

export interface CityTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  sidewalkRoughness: THREE.CanvasTexture;
  plazaMap: THREE.CanvasTexture;
  plazaNormal: THREE.CanvasTexture;
  plazaRoughness: THREE.CanvasTexture;
  rooftopMap: THREE.CanvasTexture;
  rooftopNormal: THREE.CanvasTexture;
  noiseMap: THREE.CanvasTexture;
  palmFrondMap: THREE.CanvasTexture;
  palmBarkMap: THREE.CanvasTexture;
  palmBarkNormal: THREE.CanvasTexture;
  leafClusterMap: THREE.CanvasTexture;
  skyscrapers: BuildingTextureSet[];
  bricks: BuildingTextureSet[];
  storefrontMap: THREE.CanvasTexture;
  storefrontEmissive: THREE.CanvasTexture;
  roadDashMap: THREE.CanvasTexture;
  crosswalkMap: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  smokePuff: THREE.CanvasTexture;
  flareMain: THREE.CanvasTexture;
  flareGhost: THREE.CanvasTexture;
  grilleMap: THREE.CanvasTexture;
  dispose: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

// Convert a grayscale height canvas into a true tangent-space normal map via Sobel gradient
function heightCanvasToNormalCanvas(heightCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hCtx = heightCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const [out, oCtx] = makeCanvas(w, h);
  const dst = oCtx.createImageData(w, h);
  const d = dst.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * w + x) * 4;
      d[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  oCtx.putImageData(dst, 0, 0);
  return out;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(maxAniso, 16);
  tex.needsUpdate = true;
  return tex;
}

function createPhotorealWetAsphalt(maxAniso: number) {
  const size = 1024;
  const rand = mulberry32(1042);

  const [cMap, ctxM] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);
  const [cHeight, ctxH] = makeCanvas(size, size);

  // Realistic weathered charcoal asphalt (not flat blue-grey!)
  ctxM.fillStyle = '#202124';
  ctxM.fillRect(0, 0, size, size);

  // Base damp asphalt roughness (~0.64 dry-damp; puddles drop to ~0.04 mirror)
  ctxR.fillStyle = 'rgb(162,162,162)';
  ctxR.fillRect(0, 0, size, size);

  ctxH.fillStyle = 'rgb(128,128,128)';
  ctxH.fillRect(0, 0, size, size);

  // Subtle macro tonal variation / patching
  for (let i = 0; i < 42; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 60 + rand() * 140;
    const dark = rand() < 0.5;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const g = ctxM.createRadialGradient(x + ox, y + oy, r * 0.1, x + ox, y + oy, r);
        g.addColorStop(0, dark ? 'rgba(18,19,22,0.22)' : 'rgba(56,55,54,0.16)');
        g.addColorStop(1, 'rgba(32,33,36,0)');
        ctxM.fillStyle = g;
        ctxM.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);

        const gr = ctxR.createRadialGradient(x + ox, y + oy, r * 0.1, x + ox, y + oy, r);
        gr.addColorStop(0, dark ? 'rgba(105,105,105,0.35)' : 'rgba(195,195,195,0.25)');
        gr.addColorStop(1, 'rgba(162,162,162,0)');
        ctxR.fillStyle = gr;
        ctxR.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
      }
    }
  }

  // Dense mineral aggregate grit
  for (let i = 0; i < 80000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 22 + Math.floor(rand() * 44);
    const warm = Math.floor(rand() * 4);
    const s = rand() < 0.8 ? 1.5 : 2.5;
    ctxM.fillStyle = `rgba(${v + warm},${v + Math.floor(warm * 0.5)},${v},0.48)`;
    ctxM.fillRect(x, y, s, s);

    const hv = 85 + Math.floor(rand() * 92);
    ctxH.fillStyle = `rgba(${hv},${hv},${hv},0.48)`;
    ctxH.fillRect(x, y, s, s);
  }

  // Realistic thin tar-sealed asphalt cracks
  ctxM.strokeStyle = 'rgba(12,12,14,0.75)';
  ctxR.strokeStyle = 'rgba(58,58,58,0.65)';
  ctxH.strokeStyle = 'rgba(40,40,40,0.8)';
  for (let c = 0; c < 14; c++) {
    let cx = rand() * size;
    let cy = rand() * size;
    let angle = rand() * Math.PI * 2;
    const segs = 12 + Math.floor(rand() * 18);
    ctxM.lineWidth = 1.2 + rand() * 1.4;
    ctxR.lineWidth = 2.6;
    ctxH.lineWidth = 2.0;

    ctxM.beginPath();
    ctxR.beginPath();
    ctxH.beginPath();
    ctxM.moveTo(cx, cy);
    ctxR.moveTo(cx, cy);
    ctxH.moveTo(cx, cy);
    for (let s = 0; s < segs; s++) {
      angle += (rand() - 0.5) * 0.7;
      cx += Math.cos(angle) * (12 + rand() * 18);
      cy += Math.sin(angle) * (12 + rand() * 18);
      ctxM.lineTo(cx, cy);
      ctxR.lineTo(cx, cy);
      ctxH.lineTo(cx, cy);
    }
    ctxM.stroke();
    ctxR.stroke();
    ctxH.stroke();
  }

  // Subtle wet tire-track polish lanes
  for (const tx of [210, 315, 709, 814]) {
    const gr = ctxR.createLinearGradient(tx - 46, 0, tx + 46, 0);
    gr.addColorStop(0, 'rgba(72,72,72,0)');
    gr.addColorStop(0.5, 'rgba(54,54,54,0.58)');
    gr.addColorStop(1, 'rgba(72,72,72,0)');
    ctxR.fillStyle = gr;
    ctxR.fillRect(tx - 46, 0, 92, size);
  }

  // Glossy irregular rain puddles (organic layered blobs, ultra-low roughness = true mirror reflections)
  for (let p = 0; p < 18; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const clusters = 3 + Math.floor(rand() * 3);
    for (let k = 0; k < clusters; k++) {
      const lx = px + (rand() - 0.5) * 90;
      const ly = py + (rand() - 0.5) * 80;
      const rx = 55 + rand() * 110;
      const ry = 42 + rand() * 90;

      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const cx = lx + ox;
          const cy = ly + oy;
          if (cx + rx < 0 || cx - rx > size || cy + ry < 0 || cy - ry > size) continue;

          ctxR.save();
          ctxR.translate(cx, cy);
          ctxR.scale(1, ry / rx);
          const gr = ctxR.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
          gr.addColorStop(0, 'rgba(10,10,10,0.96)');
          gr.addColorStop(0.55, 'rgba(18,18,18,0.86)');
          gr.addColorStop(0.85, 'rgba(52,52,52,0.4)');
          gr.addColorStop(1, 'rgba(162,162,162,0)');
          ctxR.fillStyle = gr;
          ctxR.beginPath();
          ctxR.arc(0, 0, rx, 0, Math.PI * 2);
          ctxR.fill();
          ctxR.restore();

          // Slight wet darkening in puddles
          ctxM.save();
          ctxM.translate(cx, cy);
          ctxM.scale(1, ry / rx);
          const gm = ctxM.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
          gm.addColorStop(0, 'rgba(10,11,14,0.46)');
          gm.addColorStop(0.75, 'rgba(12,13,16,0.22)');
          gm.addColorStop(1, 'rgba(12,13,16,0)');
          ctxM.fillStyle = gm;
          ctxM.beginPath();
          ctxM.arc(0, 0, rx, 0, Math.PI * 2);
          ctxM.fill();
          ctxM.restore();

          // Smooth flat mirror surface inside puddle normal map
          ctxH.save();
          ctxH.translate(cx, cy);
          ctxH.scale(1, ry / rx);
          const gh = ctxH.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
          gh.addColorStop(0, 'rgba(128,128,128,0.97)');
          gh.addColorStop(0.8, 'rgba(128,128,128,0.65)');
          gh.addColorStop(1, 'rgba(128,128,128,0)');
          ctxH.fillStyle = gh;
          ctxH.beginPath();
          ctxH.arc(0, 0, rx, 0, Math.PI * 2);
          ctxH.fill();
          ctxH.restore();
        }
      }
    }
  }

  // Subtle iridescent oil-slick film pools along damp tire lanes
  for (let o = 0; o < 7; o++) {
    const ox = rand() * size;
    const oy = rand() * size;
    const r = 24 + rand() * 38;
    const og = ctxM.createRadialGradient(ox, oy, 2, ox, oy, r);
    og.addColorStop(0, 'rgba(38,52,66,0.22)');
    og.addColorStop(0.5, 'rgba(56,38,58,0.16)');
    og.addColorStop(1, 'rgba(32,33,36,0)');
    ctxM.fillStyle = og;
    ctxM.beginPath();
    ctxM.arc(ox, oy, r, 0, Math.PI * 2);
    ctxM.fill();
  }

  // Sharp dual-pass normal map for crisp grazing aggregate sparkle
  const normalCanvas = heightCanvasToNormalCanvas(cHeight, 2.75);

  return {
    map: finalizeTexture(cMap, true, maxAniso, 15, 15),
    roughnessMap: finalizeTexture(cRough, false, maxAniso, 15, 15),
    normalMap: finalizeTexture(normalCanvas, false, maxAniso, 15, 15),
  };
}

function createRealisticSidewalk(maxAniso: number) {
  const size = 512;
  const rand = mulberry32(2026);
  const [cMap, ctxM] = makeCanvas(size, size);
  const [cRough, ctxR] = makeCanvas(size, size);
  const [cHeight, ctxH] = makeCanvas(size, size);

  ctxM.fillStyle = '#75716b';
  ctxM.fillRect(0, 0, size, size);
  ctxR.fillStyle = 'rgb(205,205,205)';
  ctxR.fillRect(0, 0, size, size);
  ctxH.fillStyle = 'rgb(152,152,152)';
  ctxH.fillRect(0, 0, size, size);

  const tiles = 4;
  const ts = size / tiles;
  for (let gx = 0; gx < tiles; gx++) {
    for (let gy = 0; gy < tiles; gy++) {
      const shade = 104 + Math.floor(rand() * 24);
      ctxM.fillStyle = `rgb(${shade + 4},${shade + 1},${shade - 3})`;
      ctxM.fillRect(gx * ts + 2, gy * ts + 2, ts - 4, ts - 4);

      const rs = 170 + Math.floor(rand() * 48);
      ctxR.fillStyle = `rgb(${rs},${rs},${rs})`;
      ctxR.fillRect(gx * ts + 2, gy * ts + 2, ts - 4, ts - 4);

      // Subtle grime stain toward slab edge
      const stain = ctxM.createLinearGradient(gx * ts, gy * ts, gx * ts + ts, gy * ts + ts);
      stain.addColorStop(0, 'rgba(32,30,28,0.12)');
      stain.addColorStop(0.5, 'rgba(255,248,236,0.03)');
      stain.addColorStop(1, 'rgba(32,30,28,0.14)');
      ctxM.fillStyle = stain;
      ctxM.fillRect(gx * ts + 2, gy * ts + 2, ts - 4, ts - 4);
    }
  }

  for (let i = 0; i < 24000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const a = rand() * 0.14;
    ctxM.fillStyle = rand() > 0.5 ? `rgba(240,234,225,${a})` : `rgba(38,36,34,${a})`;
    ctxM.fillRect(x, y, 1.8, 1.8);
    const hv = 115 + Math.floor(rand() * 72);
    ctxH.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
    ctxH.fillRect(x, y, 1.8, 1.8);
  }

  // Deep recessed concrete expansion joints
  ctxM.strokeStyle = 'rgba(36,34,31,0.78)';
  ctxM.lineWidth = 3;
  ctxH.strokeStyle = 'rgb(28,28,28)';
  ctxH.lineWidth = 4;
  for (let k = 0; k <= tiles; k++) {
    const p = k * ts;
    ctxM.beginPath();
    ctxM.moveTo(p, 0);
    ctxM.lineTo(p, size);
    ctxM.moveTo(0, p);
    ctxM.lineTo(size, p);
    ctxM.stroke();

    ctxH.beginPath();
    ctxH.moveTo(p, 0);
    ctxH.lineTo(p, size);
    ctxH.moveTo(0, p);
    ctxH.lineTo(size, p);
    ctxH.stroke();
  }

  // Subtle damp rain patches
  for (let i = 0; i < 6; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 45 + rand() * 65;
    const gr = ctxR.createRadialGradient(px, py, 6, px, py, r);
    gr.addColorStop(0, 'rgba(38,38,38,0.85)');
    gr.addColorStop(1, 'rgba(205,205,205,0)');
    ctxR.fillStyle = gr;
    ctxR.beginPath();
    ctxR.arc(px, py, r, 0, Math.PI * 2);
    ctxR.fill();
  }

  const normalCanvas = heightCanvasToNormalCanvas(cHeight, 2.0);
  return {
    map: finalizeTexture(cMap, true, maxAniso, 6, 6),
    roughnessMap: finalizeTexture(cRough, false, maxAniso, 6, 6),
    normalMap: finalizeTexture(normalCanvas, false, maxAniso, 6, 6),
  };
}

function createPlazaStone(maxAniso: number) {
  const size = 512;
  const rand = mulberry32(9911);
  const [cM, ctxM] = makeCanvas(size, size);
  const [cH, ctxH] = makeCanvas(size, size);
  const [cR, ctxR] = makeCanvas(size, size);
  ctxM.fillStyle = '#8b8276';
  ctxM.fillRect(0, 0, size, size);
  ctxH.fillStyle = 'rgb(148,148,148)';
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = 'rgb(168,168,168)';
  ctxR.fillRect(0, 0, size, size);

  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x / step) + (y / step)) % 2 === 0;
      const base = alt ? 132 : 114;
      const v = base + Math.floor((rand() - 0.5) * 14);
      ctxM.fillStyle = `rgb(${v + 8},${v + 2},${v - 8})`;
      ctxM.fillRect(x + 2, y + 2, step - 4, step - 4);
      const rv = alt ? 110 + Math.floor(rand() * 35) : 152 + Math.floor(rand() * 35);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctxH.fillStyle = 'rgb(188,188,188)';
      ctxH.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctxH.strokeStyle = 'rgb(42,42,42)';
      ctxH.lineWidth = 3;
      ctxH.strokeRect(x + 1, y + 1, step - 2, step - 2);
      ctxR.strokeStyle = 'rgb(235,235,235)';
      ctxR.lineWidth = 3;
      ctxR.strokeRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  for (let i = 0; i < 16000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctxM.fillStyle = rand() > 0.5 ? 'rgba(255,248,236,0.08)' : 'rgba(35,32,28,0.1)';
    ctxM.fillRect(x, y, 2, 2);
  }
  // Damp reflective granite rain patches
  for (let i = 0; i < 8; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 40 + rand() * 80;
    const gr = ctxR.createRadialGradient(px, py, 8, px, py, r);
    gr.addColorStop(0, 'rgba(26,26,26,0.9)');
    gr.addColorStop(1, 'rgba(168,168,168,0)');
    ctxR.fillStyle = gr;
    ctxR.beginPath();
    ctxR.arc(px, py, r, 0, Math.PI * 2);
    ctxR.fill();
  }
  const nC = heightCanvasToNormalCanvas(cH, 2.2);
  return {
    map: finalizeTexture(cM, true, maxAniso, 6, 6),
    normalMap: finalizeTexture(nC, false, maxAniso, 6, 6),
    roughnessMap: finalizeTexture(cR, false, maxAniso, 6, 6),
  };
}

// Tar-and-gravel rooftop membrane PBR texture
function createRooftopTextures(maxAniso: number) {
  const size = 256;
  const rand = mulberry32(5521);
  const [cM, ctxM] = makeCanvas(size, size);
  const [cH, ctxH] = makeCanvas(size, size);
  ctxM.fillStyle = '#2d2b2a';
  ctxM.fillRect(0, 0, size, size);
  ctxH.fillStyle = 'rgb(128,128,128)';
  ctxH.fillRect(0, 0, size, size);

  // Tar roll seams
  for (let y = 0; y < size; y += 64) {
    ctxM.fillStyle = 'rgba(14,13,13,0.65)';
    ctxM.fillRect(0, y, size, 4);
    ctxH.fillStyle = 'rgb(64,64,64)';
    ctxH.fillRect(0, y, size, 4);
  }
  // Fine ballast gravel speckle
  for (let i = 0; i < 18000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = 30 + Math.floor(rand() * 44);
    ctxM.fillStyle = `rgba(${v + 2},${v},${v - 2},0.55)`;
    ctxM.fillRect(x, y, 2, 2);
    const hv = 85 + Math.floor(rand() * 98);
    ctxH.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    ctxH.fillRect(x, y, 2, 2);
  }
  return {
    map: finalizeTexture(cM, true, maxAniso, 3, 3),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(cH, 2.4), false, maxAniso, 3, 3),
  };
}

// Soft tileable FBM cloud/mist noise texture for volumetric sun shafts & puddle breeze ripples
function createTileableNoiseTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = mulberry32(8123);
  const [c, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let pass = 0; pass < 3; pass++) {
    const count = pass === 0 ? 45 : pass === 1 ? 95 : 180;
    const maxR = pass === 0 ? 74 : pass === 1 ? 36 : 16;
    const alpha = pass === 0 ? 0.24 : pass === 1 ? 0.16 : 0.1;
    for (let i = 0; i < count; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = maxR * (0.45 + rand() * 0.55);
      const bright = rand() > 0.5;
      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
          const g = ctx.createRadialGradient(x + ox, y + oy, 1, x + ox, y + oy, r);
          g.addColorStop(0, bright ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`);
          g.addColorStop(1, bright ? 'rgba(255,255,255,0)' : 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  return finalizeTexture(c, false, maxAniso, 1, 1);
}

// High-detail real-scale skyscraper curtain wall with interior room parallax depth, blinds, desks & warm evening lighting
function createSkyscraperFacade(
  seed: number,
  frameHex: string,
  spandrelHex: string,
  glassTop: string,
  glassBot: string,
  cols: number,
  rows: number,
  metersPerTileX: number,
  metersPerTileY: number,
  litChance: number,
  maxAniso: number,
): BuildingTextureSet {
  const w = 512;
  const h = 512;
  const rand = mulberry32(seed);

  const [cMap, ctxM] = makeCanvas(w, h);
  const [cRough, ctxR] = makeCanvas(w, h);
  const [cMetal, ctxMt] = makeCanvas(w, h);
  const [cEm, ctxE] = makeCanvas(w, h);
  const [cHeight, ctxH] = makeCanvas(w, h);

  ctxM.fillStyle = frameHex;
  ctxM.fillRect(0, 0, w, h);
  ctxR.fillStyle = 'rgb(134,134,134)'; // anodized aluminum frame
  ctxR.fillRect(0, 0, w, h);
  ctxMt.fillStyle = 'rgb(190,190,190)'; // brushed metallic mullions
  ctxMt.fillRect(0, 0, w, h);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);
  ctxH.fillStyle = 'rgb(228,228,228)';
  ctxH.fillRect(0, 0, w, h);

  const cw = w / cols;
  const ch = h / rows;

  for (let r = 0; r < rows; r++) {
    const floorY = r * ch;
    const isMechFloor = rows >= 8 && r === 3 && rand() < 0.35;
    const floorLitProb = isMechFloor ? 0.02 : rand() < 0.32 ? litChance * 1.9 : litChance * 0.65;

    // Horizontal architectural spandrel panel (slab edge)
    const spH = ch * 0.27;
    ctxM.fillStyle = spandrelHex;
    ctxM.fillRect(0, floorY, w, spH);
    ctxR.fillStyle = 'rgb(108,108,108)';
    ctxR.fillRect(0, floorY, w, spH);
    ctxMt.fillStyle = 'rgb(145,145,145)';
    ctxMt.fillRect(0, floorY, w, spH);
    ctxH.fillStyle = 'rgb(198,198,198)';
    ctxH.fillRect(0, floorY, w, spH);

    // Subtle concrete/shadow lip under slab
    ctxM.fillStyle = 'rgba(0,0,0,0.34)';
    ctxM.fillRect(0, floorY + spH - 3, w, 4);

    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 3;
      const wy = floorY + spH + 1;
      const ww = cw - 6;
      const wh = ch - spH - 4;

      if (isMechFloor) {
        // Louvered mechanical ventilation floor
        ctxM.fillStyle = '#202226';
        ctxM.fillRect(wx, wy, ww, wh);
        ctxM.fillStyle = '#121316';
        for (let ly = wy + 3; ly < wy + wh - 2; ly += 5) {
          ctxM.fillRect(wx + 1, ly, ww - 2, 2.2);
        }
        ctxR.fillStyle = 'rgb(195,195,195)';
        ctxR.fillRect(wx, wy, ww, wh);
        continue;
      }

      // Deep realistic tinted architectural glass
      const gg = ctxM.createLinearGradient(wx, wy, wx, wy + wh);
      gg.addColorStop(0, glassTop);
      gg.addColorStop(0.55, glassBot);
      gg.addColorStop(1, '#10141b');
      ctxM.fillStyle = gg;
      ctxM.fillRect(wx, wy, ww, wh);

      // Glossy low-roughness highly reflective window glass
      ctxR.fillStyle = 'rgb(12,12,12)';
      ctxR.fillRect(wx, wy, ww, wh);
      ctxMt.fillStyle = 'rgb(235,235,235)';
      ctxMt.fillRect(wx, wy, ww, wh);
      // Recessed window plane for normal map edge highlights!
      ctxH.fillStyle = 'rgb(60,60,60)';
      ctxH.fillRect(wx, wy, ww, wh);

      // Faux interior ceiling / blinds / curtains variation
      const blindDrop = rand();
      if (blindDrop < 0.55) {
        ctxM.fillStyle = 'rgba(180,175,168,0.12)';
        ctxM.fillRect(wx, wy, ww, wh * (0.2 + rand() * 0.45));
      }

      // Subtle vertical secondary mullion bar
      if (cw > 36) {
        ctxM.fillStyle = frameHex;
        ctxM.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
        ctxH.fillStyle = 'rgb(212,212,212)';
        ctxH.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
      }

      // Warm believable office interior lights (ceiling strip + dimmed desk silhouette)
      if (rand() < floorLitProb) {
        const temp = rand();
        const rCol = temp < 0.65 ? 255 : temp < 0.88 ? 255 : 210;
        const gCol = temp < 0.65 ? 202 : temp < 0.88 ? 174 : 226;
        const bCol = temp < 0.65 ? 132 : temp < 0.88 ? 108 : 255;
        const intensity = 0.38 + rand() * 0.48;

        const eg = ctxE.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, `rgba(${rCol},${gCol},${bCol},${intensity})`);
        eg.addColorStop(0.55, `rgba(${Math.floor(rCol * 0.72)},${Math.floor(gCol * 0.68)},${Math.floor(bCol * 0.62)},${intensity * 0.75})`);
        eg.addColorStop(1, `rgba(28,22,18,${intensity * 0.55})`);
        ctxE.fillStyle = eg;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Interior dark furniture / cubicle silhouette at bottom
        if (rand() < 0.65) {
          ctxE.fillStyle = 'rgba(10,8,8,0.58)';
          ctxE.fillRect(wx + 2, wy + wh * (0.64 + rand() * 0.16), ww * (0.35 + rand() * 0.55), wh * 0.32);
        }
        if (cw > 36) {
          ctxE.fillStyle = 'rgba(0,0,0,0.45)';
          ctxE.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
        }
      }
    }
  }

  const normalCanvas = heightCanvasToNormalCanvas(cHeight, 2.75);
  return {
    map: finalizeTexture(cMap, true, maxAniso, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, maxAniso, 1, 1),
    metalnessMap: finalizeTexture(ctxMt.canvas, false, maxAniso, 1, 1),
    emissiveMap: finalizeTexture(cEm, true, maxAniso, 1, 1),
    normalMap: finalizeTexture(normalCanvas, false, maxAniso, 1, 1),
    metersPerTileX,
    metersPerTileY,
  };
}

// Weathered brick / limestone mid-rise facade with stone sills, cornices, curtains & fire-escape shadow lines
function createBrickFacade(
  seed: number,
  brickRgb: [number, number, number],
  trimHex: string,
  mortarHex: string,
  maxAniso: number,
): BuildingTextureSet {
  const w = 512;
  const h = 512;
  const rand = mulberry32(seed);

  const [cMap, ctxM] = makeCanvas(w, h);
  const [cRough, ctxR] = makeCanvas(w, h);
  const [cMetal, ctxMt] = makeCanvas(w, h);
  const [cEm, ctxE] = makeCanvas(w, h);
  const [cHeight, ctxH] = makeCanvas(w, h);

  ctxM.fillStyle = mortarHex;
  ctxM.fillRect(0, 0, w, h);
  ctxR.fillStyle = 'rgb(225,225,225)';
  ctxR.fillRect(0, 0, w, h);
  ctxMt.fillStyle = 'rgb(12,12,12)'; // matte masonry
  ctxMt.fillRect(0, 0, w, h);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);
  ctxH.fillStyle = 'rgb(96,96,96)';
  ctxH.fillRect(0, 0, w, h);

  // Fine running-bond brickwork
  const bH = 8;
  const bW = 22;
  for (let row = 0; row < Math.ceil(h / bH); row++) {
    const off = (row % 2) * (bW / 2);
    for (let col = -1; col <= Math.ceil(w / bW) + 1; col++) {
      const jit = Math.floor((rand() - 0.5) * 32);
      const r = Math.min(255, Math.max(0, brickRgb[0] + jit));
      const g = Math.min(255, Math.max(0, brickRgb[1] + Math.floor(jit * 0.85)));
      const b = Math.min(255, Math.max(0, brickRgb[2] + Math.floor(jit * 0.72)));
      ctxM.fillStyle = `rgb(${r},${g},${b})`;
      ctxM.fillRect(col * bW + off + 1, row * bH + 1, bW - 2, bH - 2);

      const hv = 152 + Math.floor((rand() - 0.5) * 36);
      ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
      ctxH.fillRect(col * bW + off + 1, row * bH + 1, bW - 2, bH - 2);
    }
  }

  // Subtle vertical rain-streak weathering under sills
  for (let s = 0; s < 55; s++) {
    const sx = rand() * w;
    const sy = rand() * h;
    const sl = 40 + rand() * 140;
    const sg = ctxM.createLinearGradient(sx, sy, sx, sy + sl);
    sg.addColorStop(0, 'rgba(18,14,12,0.22)');
    sg.addColorStop(1, 'rgba(18,14,12,0)');
    ctxM.fillStyle = sg;
    ctxM.fillRect(sx, sy, 4 + rand() * 12, sl);
  }

  const cols = 6;
  const rows = 5;
  const cw = w / cols;
  const ch = h / rows;
  for (let r = 0; r < rows; r++) {
    // Stone belt course
    ctxM.fillStyle = trimHex;
    ctxM.fillRect(0, r * ch, w, 9);
    ctxM.fillStyle = 'rgba(0,0,0,0.28)';
    ctxM.fillRect(0, r * ch + 9, w, 4);
    ctxH.fillStyle = 'rgb(245,245,245)';
    ctxH.fillRect(0, r * ch, w, 9);

    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 17;
      const wy = r * ch + 24;
      const ww = cw - 34;
      const wh = ch - 40;

      // Stone lintel & sill
      ctxM.fillStyle = trimHex;
      ctxM.fillRect(wx - 4, wy - 7, ww + 8, 8);
      ctxM.fillRect(wx - 5, wy + wh, ww + 10, 7);
      ctxH.fillStyle = 'rgb(250,250,250)';
      ctxH.fillRect(wx - 4, wy - 7, ww + 8, 8);
      ctxH.fillRect(wx - 5, wy + wh, ww + 10, 7);

      // Recessed dark window glass
      ctxM.fillStyle = '#181e26';
      ctxM.fillRect(wx, wy, ww, wh);
      ctxR.fillStyle = 'rgb(14,14,14)';
      ctxR.fillRect(wx, wy, ww, wh);
      ctxMt.fillStyle = 'rgb(220,220,220)'; // reflective glass inside matte brick wall!
      ctxMt.fillRect(wx, wy, ww, wh);
      ctxH.fillStyle = 'rgb(40,40,40)';
      ctxH.fillRect(wx, wy, ww, wh);

      // Sash frames
      ctxM.fillStyle = '#332f2b';
      ctxM.fillRect(wx, wy + wh * 0.48, ww, 3);
      ctxM.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);

      if (rand() < 0.34) {
        const g = ctxE.createLinearGradient(wx, wy, wx, wy + wh);
        g.addColorStop(0, `rgba(255,190,115,${0.48 + rand() * 0.38})`);
        g.addColorStop(1, `rgba(120,76,42,${0.32 + rand() * 0.25})`);
        ctxE.fillStyle = g;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        ctxE.fillStyle = 'rgba(0,0,0,0.5)';
        ctxE.fillRect(wx, wy + wh * 0.48, ww, 3);
        ctxE.fillRect(wx + ww * 0.5 - 1.5, wy, 3, wh);
      }
    }
  }

  const normalCanvas = heightCanvasToNormalCanvas(cHeight, 3.0);
  return {
    map: finalizeTexture(cMap, true, maxAniso, 1, 1),
    roughnessMap: finalizeTexture(cRough, false, maxAniso, 1, 1),
    metalnessMap: finalizeTexture(cMetal, false, maxAniso, 1, 1),
    emissiveMap: finalizeTexture(cEm, true, maxAniso, 1, 1),
    normalMap: finalizeTexture(normalCanvas, false, maxAniso, 1, 1),
    metersPerTileX: 19,
    metersPerTileY: 16.5,
  };
}

// Realistic ground-floor commercial storefronts with warm café/retail interiors & signage bands
function createStorefrontTextures(maxAniso: number) {
  const w = 512;
  const h = 128;
  const rand = mulberry32(4411);
  const [cM, ctxM] = makeCanvas(w, h);
  const [cE, ctxE] = makeCanvas(w, h);

  ctxM.fillStyle = '#201e1c';
  ctxM.fillRect(0, 0, w, h);
  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, w, h);

  const bays = 4;
  const bw = w / bays;
  const labels = ['CAFE SOL', 'ATELIER', 'MARKET', 'BISTRO 9'];
  const signColors = ['#c9944d', '#d8d2c6', '#c26d48', '#b8965c'];

  for (let i = 0; i < bays; i++) {
    const x = i * bw;
    // Upper dark architectural signage fascia
    ctxM.fillStyle = '#181716';
    ctxM.fillRect(x + 4, 8, bw - 8, 28);
    ctxM.fillStyle = signColors[i];
    ctxM.font = '600 13px Plus Jakarta Sans, sans-serif';
    ctxM.textAlign = 'center';
    ctxM.fillText(labels[i], x + bw * 0.5, 26);

    if (rand() < 0.78) {
      ctxE.fillStyle = signColors[i];
      ctxE.font = '600 13px Plus Jakarta Sans, sans-serif';
      ctxE.textAlign = 'center';
      ctxE.fillText(labels[i], x + bw * 0.5, 26);
    }

    // Large plate-glass retail window
    const gx = x + 10;
    const gy = 44;
    const gw = bw - 20;
    const gh = 72;
    const ig = ctxM.createLinearGradient(gx, gy, gx, gy + gh);
    ig.addColorStop(0, '#4f3b26');
    ig.addColorStop(1, '#1c1510');
    ctxM.fillStyle = ig;
    ctxM.fillRect(gx, gy, gw, gh);

    // Subtle interior warm glow
    const eg = ctxE.createLinearGradient(gx, gy, gx, gy + gh);
    eg.addColorStop(0, 'rgba(255,196,120,0.55)');
    eg.addColorStop(1, 'rgba(120,70,32,0.28)');
    ctxE.fillStyle = eg;
    ctxE.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);

    // Window frame mullions
    ctxM.strokeStyle = '#161618';
    ctxM.lineWidth = 4;
    ctxM.strokeRect(gx, gy, gw, gh);
    ctxM.fillStyle = '#161618';
    ctxM.fillRect(gx + gw * 0.5 - 2, gy, 4, gh);
    ctxE.fillStyle = '#000000';
    ctxE.fillRect(gx + gw * 0.5 - 2, gy, 4, gh);
  }

  return {
    map: finalizeTexture(cM, true, maxAniso, 1, 1),
    emissiveMap: finalizeTexture(cE, true, maxAniso, 1, 1),
  };
}

// Graceful alpha-cutout California fan palm frond (for real GTA Los Santos sunset avenue silhouette!)
function createPalmFrondTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  // Central stem
  ctx.strokeStyle = '#3b4a26';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w / 2, h);
  ctx.quadraticCurveTo(w / 2 + 4, h * 0.45, w / 2, 16);
  ctx.stroke();

  // Individual slender feathered leaflets
  const leaflets = 34;
  for (let i = 0; i < leaflets; i++) {
    const t = i / (leaflets - 1);
    const y = h - 38 - t * (h - 68);
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const len = 18 + env * 102;
    const droop = 18 + (1 - t) * 26;

    for (const side of [-1, 1]) {
      const g = ctx.createLinearGradient(w / 2, y, w / 2 + side * len, y - droop);
      g.addColorStop(0, '#2a3b1c');
      g.addColorStop(0.65, '#3b5126');
      g.addColorStop(1, '#556834');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w / 2, y + 3);
      ctx.quadraticCurveTo(w / 2 + side * len * 0.55, y - droop * 0.7, w / 2 + side * len, y - droop);
      ctx.quadraticCurveTo(w / 2 + side * len * 0.45, y - droop * 0.15, w / 2, y - 4);
      ctx.closePath();
      ctx.fill();
    }
  }

  return finalizeTexture(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
}

function createPalmBarkTextures(maxAniso: number) {
  const w = 128;
  const h = 256;
  const rand = mulberry32(773);
  const [cM, ctxM] = makeCanvas(w, h);
  const [cH, ctxH] = makeCanvas(w, h);

  ctxM.fillStyle = '#4e4135';
  ctxM.fillRect(0, 0, w, h);
  ctxH.fillStyle = 'rgb(120,120,120)';
  ctxH.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 9) {
    const shade = 64 + Math.floor(rand() * 28);
    ctxM.fillStyle = `rgb(${shade + 12},${shade + 2},${shade - 10})`;
    ctxM.fillRect(0, y, w, 6);
    ctxM.fillStyle = 'rgba(22,16,12,0.55)';
    ctxM.fillRect(0, y + 6, w, 3);

    ctxH.fillStyle = 'rgb(205,205,205)';
    ctxH.fillRect(0, y, w, 5);
    ctxH.fillStyle = 'rgb(45,45,45)';
    ctxH.fillRect(0, y + 6, w, 3);
  }
  return {
    map: finalizeTexture(cM, true, maxAniso, 1, 3),
    normalMap: finalizeTexture(heightCanvasToNormalCanvas(cH, 2.2), false, maxAniso, 1, 3),
  };
}

// Organic layered leafy card for realistic urban shade trees
function createLeafClusterTexture(maxAniso: number): THREE.CanvasTexture {
  const s = 256;
  const rand = mulberry32(319);
  const [c, ctx] = makeCanvas(s, s);
  ctx.clearRect(0, 0, s, s);
  for (let i = 0; i < 65; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 88;
    const lx = s / 2 + Math.cos(a) * r;
    const ly = s / 2 + Math.sin(a) * r;
    const rx = 14 + rand() * 14;
    const ry = 8 + rand() * 9;
    const shade = 0.8 + rand() * 0.4;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = `rgb(${Math.round(52 * shade)},${Math.round(74 * shade)},${Math.round(36 * shade)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return finalizeTexture(c, true, maxAniso, 1, 1, THREE.ClampToEdgeWrapping);
}

// Weathered painted road marking texture (no flat sterile cartoon stripes!)
function createWornPaintMap(maxAniso: number, baseHex: string): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const rand = mulberry32(601);
  const [c, ctx] = makeCanvas(w, h);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 480; i++) {
    const x = rand() * w;
    const y = rand() * h;
    ctx.fillStyle = `rgba(34,35,38,${rand() * 0.48})`;
    ctx.fillRect(x, y, 2 + rand() * 6, 1 + rand() * 4);
  }
  return finalizeTexture(c, true, maxAniso, 1, 1);
}

function createCarGrilleMap(maxAniso: number): THREE.CanvasTexture {
  const s = 128;
  const [c, ctx] = makeCanvas(s, s);
  ctx.fillStyle = '#0a0b0e';
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = '#2a2f36';
  ctx.lineWidth = 3;
  for (let y = -s; y < s * 2; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(s, y + s * 0.65);
    ctx.moveTo(s, y);
    ctx.lineTo(0, y + s * 0.65);
    ctx.stroke();
  }
  return finalizeTexture(c, true, maxAniso, 3, 1);
}

function createContactShadow(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.58, 'rgba(0,0,0,0.44)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSmokePuff(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  g.addColorStop(0, 'rgba(235,222,210,0.82)');
  g.addColorStop(0.5, 'rgba(195,180,168,0.38)');
  g.addColorStop(1, 'rgba(170,155,146,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFlareMain(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);
  ctx.save();
  ctx.translate(256, 128);
  const g = ctx.createRadialGradient(0, 0, 3, 0, 0, 122);
  g.addColorStop(0, 'rgba(255,252,240,1)');
  g.addColorStop(0.14, 'rgba(255,202,130,0.82)');
  g.addColorStop(0.45, 'rgba(255,118,52,0.22)');
  g.addColorStop(1, 'rgba(255,80,30,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-128, -128, 256, 256);

  // Crisp cinema anamorphic horizontal streak
  const streak = ctx.createLinearGradient(-256, 0, 256, 0);
  streak.addColorStop(0, 'rgba(255,170,95,0)');
  streak.addColorStop(0.32, 'rgba(255,198,125,0.24)');
  streak.addColorStop(0.5, 'rgba(255,235,195,0.68)');
  streak.addColorStop(0.68, 'rgba(255,198,125,0.24)');
  streak.addColorStop(1, 'rgba(255,170,95,0)');
  ctx.fillStyle = streak;
  ctx.fillRect(-256, -7, 512, 14);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFlareGhost(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.save();
  ctx.translate(64, 64);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * 44;
    const y = Math.sin(a) * 44;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 48);
  g.addColorStop(0, 'rgba(255,212,155,0.22)');
  g.addColorStop(0.8, 'rgba(255,165,92,0.15)');
  g.addColorStop(1, 'rgba(255,140,80,0)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCityTextures(renderer: THREE.WebGLRenderer): CityTextures {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const asphalt = createPhotorealWetAsphalt(maxAniso);
  const sidewalk = createRealisticSidewalk(maxAniso);
  const plaza = createPlazaStone(maxAniso);
  const rooftop = createRooftopTextures(maxAniso);
  const noiseMap = createTileableNoiseTexture(maxAniso);
  const palmBark = createPalmBarkTextures(maxAniso);
  const palmFrondMap = createPalmFrondTexture(maxAniso);
  const leafClusterMap = createLeafClusterTexture(maxAniso);
  const storefront = createStorefrontTextures(maxAniso);
  const roadDashMap = createWornPaintMap(maxAniso, '#c89535');
  const crosswalkMap = createWornPaintMap(maxAniso, '#bdb8af');
  const grilleMap = createCarGrilleMap(maxAniso);

  const skyscrapers: BuildingTextureSet[] = [
    // 1. Sleek steel-blue Los Santos corporate tower
    createSkyscraperFacade(301, '#20262e', '#1a2028', '#334d66', '#162330', 8, 9, 18, 28, 0.27, maxAniso),
    // 2. Warm bronze mirrored office high-rise
    createSkyscraperFacade(402, '#2d2621', '#261f1b', '#5d4a3c', '#261d17', 7, 10, 17, 30, 0.30, maxAniso),
    // 3. Modern dark obsidian glass residential
    createSkyscraperFacade(503, '#171a20', '#23272f', '#2f3d4d', '#141920', 6, 8, 16, 26, 0.29, maxAniso),
  ];

  const bricks: BuildingTextureSet[] = [
    createBrickFacade(604, [118, 66, 52], '#9b9182', '#524b46', maxAniso),
    createBrickFacade(705, [136, 124, 108], '#aba293', '#665f57', maxAniso),
  ];

  const contactShadow = createContactShadow();
  const smokePuff = createSmokePuff();
  const flareMain = createFlareMain();
  const flareGhost = createFlareGhost();

  const all: THREE.Texture[] = [
    asphalt.map,
    asphalt.normalMap,
    asphalt.roughnessMap,
    sidewalk.map,
    sidewalk.normalMap,
    sidewalk.roughnessMap,
    plaza.map,
    plaza.normalMap,
    plaza.roughnessMap,
    rooftop.map,
    rooftop.normalMap,
    noiseMap,
    palmFrondMap,
    palmBark.map,
    palmBark.normalMap,
    leafClusterMap,
    storefront.map,
    storefront.emissiveMap,
    roadDashMap,
    crosswalkMap,
    grilleMap,
    contactShadow,
    smokePuff,
    flareMain,
    flareGhost,
    ...skyscrapers.flatMap((s) => [s.map, s.normalMap, s.roughnessMap, s.metalnessMap, s.emissiveMap]),
    ...bricks.flatMap((b) => [b.map, b.normalMap, b.roughnessMap, b.metalnessMap, b.emissiveMap]),
  ];

  return {
    asphaltMap: asphalt.map,
    asphaltNormal: asphalt.normalMap,
    asphaltRoughness: asphalt.roughnessMap,
    sidewalkMap: sidewalk.map,
    sidewalkNormal: sidewalk.normalMap,
    sidewalkRoughness: sidewalk.roughnessMap,
    plazaMap: plaza.map,
    plazaNormal: plaza.normalMap,
    plazaRoughness: plaza.roughnessMap,
    rooftopMap: rooftop.map,
    rooftopNormal: rooftop.normalMap,
    noiseMap,
    palmFrondMap,
    palmBarkMap: palmBark.map,
    palmBarkNormal: palmBark.normalMap,
    leafClusterMap,
    skyscrapers,
    bricks,
    storefrontMap: storefront.map,
    storefrontEmissive: storefront.emissiveMap,
    roadDashMap,
    crosswalkMap,
    contactShadow,
    smokePuff,
    flareMain,
    flareGhost,
    grilleMap,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
