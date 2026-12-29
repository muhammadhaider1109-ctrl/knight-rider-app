import * as THREE from 'three';
import type { PlayerActionKind } from './types';

export interface SportsCarRig {
  root: THREE.Group;
  skiPivot: THREE.Group; // pivots cleanly around right-side tire contact patch for authentic Ski Mode!
  bodyGroup: THREE.Group; // suspension pitch, roll & heave pivot
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.SpotLight[];
  headlightCones: THREE.Mesh[];
  turboFlames: THREE.Mesh[];
  scannerLight: THREE.PointLight | null;
  setLights: (headlightsOn: boolean, braking: boolean) => void;
  setLaserBeam: (active: boolean, length?: number) => void;
  updateKittEffects: (time: number, turboActive: boolean, spmMode?: boolean, scanMode?: boolean) => void;
}

export interface TrafficCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  poolMesh: THREE.Mesh;
  width: number;
  length: number;
  displayName: string;
  setBraking: (braking: boolean) => void;
  setLights: (headlightsOn: boolean, braking: boolean) => void;
  applyDamageVisual: (damage: number, sideSign: number, hitFront: boolean) => void;
  setHazardBlink: (on: boolean) => void;
}

export interface PlayerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  head: THREE.Group;
  animate: (time: number, speed: number, isGrounded: boolean, action: PlayerActionKind, actionProgress: number) => void;
}

// ---------- Cached Procedural Automotive Micro-Textures ----------

let _sharedCarTextures: {
  tireMap: THREE.CanvasTexture;
  tireBump: THREE.CanvasTexture;
  headlightLens: THREE.CanvasTexture;
  taillightLens: THREE.CanvasTexture;
  kittTailPanel: THREE.CanvasTexture;
  kittDash: THREE.CanvasTexture;
  knightPlate: THREE.CanvasTexture;
  trafficPlates: THREE.CanvasTexture[];
  carPool: THREE.CanvasTexture;
} | null = null;

function makePlateTexture(text: string, bg: string, fg: string, border: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 128);

  // Subtle brushed metal plate gradient
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.12)');
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = border;
  ctx.lineWidth = 7;
  ctx.strokeRect(7, 7, 242, 114);

  // Mounting bolts
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.arc(38, 22, 4.5, 0, Math.PI * 2);
  ctx.arc(218, 22, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = fg;
  ctx.font = '700 21px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CALIFORNIA', 128, 36);
  ctx.font = '800 50px sans-serif';
  ctx.fillText(text, 128, 94);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function getSharedCarTextures() {
  if (_sharedCarTextures) return _sharedCarTextures;

  // 1. Realistic vulcanized rubber tire tread & sidewall ribs
  const tc = document.createElement('canvas');
  tc.width = 256;
  tc.height = 256;
  const tctx = tc.getContext('2d')!;
  tctx.fillStyle = '#141518';
  tctx.fillRect(0, 0, 256, 256);

  // Tread channels across the center contact patch (v from 0.25 to 0.75)
  const tb = document.createElement('canvas');
  tb.width = 256;
  tb.height = 256;
  const bctx = tb.getContext('2d')!;
  bctx.fillStyle = '#707070';
  bctx.fillRect(0, 0, 256, 256);

  // Circumferential rain grooves
  for (const gx of [86, 112, 144, 170]) {
    tctx.fillStyle = '#07080a';
    tctx.fillRect(gx - 3, 0, 6, 256);
    bctx.fillStyle = '#1a1a1a';
    bctx.fillRect(gx - 3, 0, 6, 256);
  }
  // Angled shoulder sipes
  tctx.strokeStyle = '#0a0b0d';
  tctx.lineWidth = 4;
  bctx.strokeStyle = '#242424';
  bctx.lineWidth = 4;
  for (let y = 0; y < 256; y += 18) {
    tctx.beginPath();
    tctx.moveTo(52, y);
    tctx.lineTo(86, y + 9);
    tctx.moveTo(204, y);
    tctx.lineTo(170, y + 9);
    tctx.stroke();

    bctx.beginPath();
    bctx.moveTo(52, y);
    bctx.lineTo(86, y + 9);
    bctx.moveTo(204, y);
    bctx.lineTo(170, y + 9);
    bctx.stroke();
  }
  const tireMap = new THREE.CanvasTexture(tc);
  tireMap.colorSpace = THREE.SRGBColorSpace;
  tireMap.wrapS = THREE.RepeatWrapping;
  tireMap.wrapT = THREE.RepeatWrapping;

  const tireBump = new THREE.CanvasTexture(tb);
  tireBump.wrapS = THREE.RepeatWrapping;
  tireBump.wrapT = THREE.RepeatWrapping;

  // 2. Multi-element projector headlight lens
  const hc = document.createElement('canvas');
  hc.width = 256;
  hc.height = 96;
  const hctx = hc.getContext('2d')!;
  hctx.fillStyle = '#1b1d22';
  hctx.fillRect(0, 0, 256, 96);
  // Chrome reflector bowl
  const hg = hctx.createRadialGradient(90, 48, 8, 90, 48, 56);
  hg.addColorStop(0, '#ffffff');
  hg.addColorStop(0.55, '#fff0d4');
  hg.addColorStop(1, '#30343c');
  hctx.fillStyle = hg;
  hctx.fillRect(18, 12, 130, 72);
  // High-beam projector ring
  const hg2 = hctx.createRadialGradient(188, 48, 6, 188, 48, 40);
  hg2.addColorStop(0, '#ffffff');
  hg2.addColorStop(0.6, '#e6f0ff');
  hg2.addColorStop(1, '#252930');
  hctx.fillStyle = hg2;
  hctx.fillRect(150, 18, 82, 60);
  // Glass fluting
  hctx.strokeStyle = 'rgba(255,255,255,0.22)';
  hctx.lineWidth = 2;
  for (let x = 8; x < 256; x += 10) {
    hctx.beginPath();
    hctx.moveTo(x, 6);
    hctx.lineTo(x, 90);
    hctx.stroke();
  }
  const headlightLens = new THREE.CanvasTexture(hc);
  headlightLens.colorSpace = THREE.SRGBColorSpace;

  // 3. Modern multi-bar LED taillight lens
  const tlc = document.createElement('canvas');
  tlc.width = 256;
  tlc.height = 96;
  const tlctx = tlc.getContext('2d')!;
  tlctx.fillStyle = '#240507';
  tlctx.fillRect(0, 0, 256, 96);
  tlctx.fillStyle = '#ff2a22';
  tlctx.fillRect(10, 16, 236, 16);
  tlctx.fillRect(10, 44, 180, 16);
  // Subtle amber turn strip + white reverse lens
  tlctx.fillStyle = '#ff8c1a';
  tlctx.fillRect(198, 44, 48, 16);
  tlctx.fillStyle = '#d4d8dc';
  tlctx.fillRect(150, 68, 64, 12);
  tlctx.strokeStyle = 'rgba(0,0,0,0.35)';
  tlctx.lineWidth = 2;
  for (let x = 10; x < 248; x += 12) {
    tlctx.beginPath();
    tlctx.moveTo(x, 12);
    tlctx.lineTo(x, 86);
    tlctx.stroke();
  }
  const taillightLens = new THREE.CanvasTexture(tlc);
  taillightLens.colorSpace = THREE.SRGBColorSpace;

  // 4. Iconic smoked K.I.T.T. blackout rear tail panel with glowing crimson louver segments
  const ktc = document.createElement('canvas');
  ktc.width = 512;
  ktc.height = 128;
  const ktctx = ktc.getContext('2d')!;
  ktctx.fillStyle = '#070709';
  ktctx.fillRect(0, 0, 512, 128);
  // Left & right recessed ruby-crimson lens housings behind smoked plexiglass
  for (const xStart of [18, 326]) {
    const gr = ktctx.createLinearGradient(xStart, 18, xStart, 110);
    gr.addColorStop(0, '#4d060a');
    gr.addColorStop(0.35, '#ff1820');
    gr.addColorStop(0.65, '#d10d14');
    gr.addColorStop(1, '#3b0407');
    ktctx.fillStyle = gr;
    ktctx.fillRect(xStart, 22, 168, 84);
    // Subtle amber outer turn bar
    ktctx.fillStyle = 'rgba(255, 112, 20, 0.72)';
    ktctx.fillRect(xStart === 18 ? 22 : 458, 70, 32, 32);
    // Smoked vertical louvers across lamps
    ktctx.fillStyle = 'rgba(6, 6, 8, 0.72)';
    for (let x = xStart; x < xStart + 168; x += 16) {
      ktctx.fillRect(x, 18, 5, 92);
    }
    // Horizontal divider rib
    ktctx.fillRect(xStart, 60, 168, 7);
  }
  const kittTailPanel = new THREE.CanvasTexture(ktc);
  kittTailPanel.colorSpace = THREE.SRGBColorSpace;

  // 5. K.I.T.T. glowing futuristic dashboard cockpit texture
  const dc = document.createElement('canvas');
  dc.width = 512;
  dc.height = 128;
  const dctx = dc.getContext('2d')!;
  dctx.fillStyle = '#0b0c10';
  dctx.fillRect(0, 0, 512, 128);
  // Left telemetry bars (green/amber)
  dctx.fillStyle = '#22c55e';
  for (let i = 0; i < 6; i++) dctx.fillRect(42 + i * 16, 44 + (i % 2) * 8, 10, 42 - (i % 2) * 8);
  dctx.fillStyle = '#f59e0b';
  dctx.fillRect(156, 36, 48, 34);
  // Center iconic glowing red K.I.T.T. Voice Box!
  dctx.fillStyle = '#ef4444';
  for (let r = 0; r < 5; r++) {
    const w = r === 2 ? 22 : r === 1 || r === 3 ? 14 : 8;
    dctx.fillRect(256 - w * 0.5, 34 + r * 12, w, 7);
  }
  // Right CRT monitors
  dctx.fillStyle = '#14532d';
  dctx.fillRect(306, 30, 68, 52);
  dctx.fillStyle = '#4ade80';
  dctx.fillRect(314, 42, 48, 4);
  dctx.fillRect(314, 54, 34, 4);
  dctx.fillRect(314, 66, 52, 4);
  dctx.fillStyle = '#fbbf24';
  dctx.fillRect(398, 40, 28, 38);
  dctx.fillStyle = '#ef4444';
  dctx.fillRect(436, 48, 28, 30);
  const kittDash = new THREE.CanvasTexture(dc);
  kittDash.colorSpace = THREE.SRGBColorSpace;

  // 6. Soft wet headlight ground pool texture
  const pc = document.createElement('canvas');
  pc.width = 128;
  pc.height = 256;
  const pctx = pc.getContext('2d')!;
  const pg = pctx.createRadialGradient(64, 210, 6, 64, 140, 128);
  pg.addColorStop(0, 'rgba(255, 232, 185, 0.45)');
  pg.addColorStop(0.5, 'rgba(255, 210, 145, 0.14)');
  pg.addColorStop(1, 'rgba(255, 195, 120, 0)');
  pctx.fillStyle = pg;
  pctx.fillRect(0, 0, 128, 256);
  const carPool = new THREE.CanvasTexture(pc);
  carPool.colorSpace = THREE.SRGBColorSpace;

  const knightPlate = makePlateTexture('KNIGHT', '#16355b', '#e8c44d', '#d9b44a');
  const trafficPlates = [
    makePlateTexture('7XKW412', '#d7dce2', '#1b2c4e', '#a4aec0'),
    makePlateTexture('8BTR209', '#d7dce2', '#1b2c4e', '#a4aec0'),
    makePlateTexture('6MNP934', '#d7dce2', '#1b2c4e', '#a4aec0'),
    makePlateTexture('9ZLA118', '#d7dce2', '#1b2c4e', '#a4aec0'),
  ];

  _sharedCarTextures = {
    tireMap,
    tireBump,
    headlightLens,
    taillightLens,
    kittTailPanel,
    kittDash,
    knightPlate,
    trafficPlates,
    carPool,
  };
  return _sharedCarTextures;
}

// ---------- Parametric Smooth Multi-Station Lofted Automotive Surface Builder ----------

interface BodyStation {
  z: number;
  yBot: number;    // underbody center height
  yRocker: number; // outer lower sill height
  yMid: number;    // widest body flank bulge / crease
  yBelt: number;   // shoulder / beltline height
  yTop: number;    // hood/trunk/roof center peak
  wBot: number;    // bottom rocker half-width
  wMid: number;    // widest mid-body half-width (fender swell!)
  wBelt: number;   // upper beltline half-width
  wTop: number;    // outer edge of hood/trunk/roof crown
}

function lerpStation(a: BodyStation, b: BodyStation, t: number): BodyStation {
  return {
    z: a.z + (b.z - a.z) * t,
    yBot: a.yBot + (b.yBot - a.yBot) * t,
    yRocker: a.yRocker + (b.yRocker - a.yRocker) * t,
    yMid: a.yMid + (b.yMid - a.yMid) * t,
    yBelt: a.yBelt + (b.yBelt - a.yBelt) * t,
    yTop: a.yTop + (b.yTop - a.yTop) * t,
    wBot: a.wBot + (b.wBot - a.wBot) * t,
    wMid: a.wMid + (b.wMid - a.wMid) * t,
    wBelt: a.wBelt + (b.wBelt - a.wBelt) * t,
    wTop: a.wTop + (b.wTop - a.wTop) * t,
  };
}

// Build smooth closed automotive loft with verified outward winding & crisp end-caps
function createLoftedCarGeometry(controlStations: BodyStation[], subdivisionsPerSpan = 2): THREE.BufferGeometry {
  // Smooth subdivision using Catmull-Rom curve for every numeric channel!
  const keys: Array<keyof BodyStation> = [
    'z', 'yBot', 'yRocker', 'yMid', 'yBelt', 'yTop', 'wBot', 'wMid', 'wBelt', 'wTop',
  ];
  const stations: BodyStation[] = [];
  if (subdivisionsPerSpan <= 1 || controlStations.length < 3) {
    for (let i = 0; i < controlStations.length - 1; i++) {
      stations.push(controlStations[i]);
      for (let s = 1; s < subdivisionsPerSpan; s++) {
        stations.push(lerpStation(controlStations[i], controlStations[i + 1], s / subdivisionsPerSpan));
      }
    }
    stations.push(controlStations[controlStations.length - 1]);
  } else {
    const crSample = (p0: number, p1: number, p2: number, p3: number, t: number) => {
      const t2 = t * t;
      const t3 = t2 * t;
      return 0.5 * (
        (2 * p1) +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3
      );
    };
    const n = controlStations.length;
    for (let i = 0; i < n - 1; i++) {
      const s0 = controlStations[Math.max(0, i - 1)];
      const s1 = controlStations[i];
      const s2 = controlStations[i + 1];
      const s3 = controlStations[Math.min(n - 1, i + 2)];
      const steps = i === n - 2 ? subdivisionsPerSpan : subdivisionsPerSpan;
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const st = {} as BodyStation;
        for (const key of keys) {
          st[key] = crSample(s0[key], s1[key], s2[key], s3[key], t);
        }
        // Keep exact longitudinal monotonicity
        st.z = s1.z + (s2.z - s1.z) * t;
        stations.push(st);
      }
    }
    stations.push(controlStations[n - 1]);
  }

  // Construct 14-point smooth cross-section ring around each station (+X up, then -X down)
  const buildRing = (s: BodyStation): Array<[number, number, number]> => {
    const shoulderX = s.wBelt * 0.88 + s.wTop * 0.12;
    const shoulderY = s.yBelt * 0.52 + s.yTop * 0.48;
    const upperMidX = s.wMid * 0.52 + s.wBelt * 0.48;
    const upperMidY = s.yMid * 0.48 + s.yBelt * 0.52;
    const lowerMidX = s.wBot * 0.35 + s.wMid * 0.65;
    const lowerMidY = s.yRocker * 0.45 + s.yMid * 0.55;
    const crownX = s.wTop * 0.52;
    const crownY = s.yTop * 0.996 + s.yBelt * 0.004;

    return [
      [0, s.yBot, s.z],               // 0: bottom center
      [s.wBot, s.yRocker, s.z],       // 1: +X lower rocker
      [lowerMidX, lowerMidY, s.z],    // 2: +X lower door curve
      [s.wMid, s.yMid, s.z],          // 3: +X widest fender/door bulge
      [upperMidX, upperMidY, s.z],    // 4: +X upper shoulder flank
      [s.wBelt, s.yBelt, s.z],        // 5: +X beltline crease
      [shoulderX, shoulderY, s.z],    // 6: +X rounded hood/roof edge
      [s.wTop, s.yTop - 0.015, s.z],  // 7: +X top outer edge
      [crownX, crownY, s.z],          // 8: +X subtle crown
      [0, s.yTop, s.z],               // 9: top center peak
      [-crownX, crownY, s.z],         // 10: -X subtle crown
      [-s.wTop, s.yTop - 0.015, s.z], // 11: -X top outer edge
      [-shoulderX, shoulderY, s.z],   // 12: -X rounded edge
      [-s.wBelt, s.yBelt, s.z],       // 13: -X beltline
      [-upperMidX, upperMidY, s.z],   // 14: -X upper flank
      [-s.wMid, s.yMid, s.z],         // 15: -X widest bulge
      [-lowerMidX, lowerMidY, s.z],   // 16: -X lower door curve
      [-s.wBot, s.yRocker, s.z],      // 17: -X lower rocker
    ];
  };

  const ringCount = stations.length;
  const ringPts = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const ring = buildRing(stations[i]);
    const vCoord = i / (ringCount - 1);
    for (let j = 0; j < ringPts; j++) {
      positions.push(ring[j][0], ring[j][1], ring[j][2]);
      uvs.push(j / ringPts, vCoord);
    }
  }

  // Side quads — mathematically verified outward winding: (a, c, b) & (b, c, d)
  for (let i = 0; i < ringCount - 1; i++) {
    const rowA = i * ringPts;
    const rowB = (i + 1) * ringPts;
    for (let j = 0; j < ringPts; j++) {
      const nextJ = (j + 1) % ringPts;
      const a = rowA + j;
      const b = rowB + j;
      const c = rowA + nextJ;
      const d = rowB + nextJ;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Separate crisp front (+Z) and rear (-Z) end-cap vertices so bumper reflections stay razor-sharp!
  const addEndCap = (station: BodyStation, isFront: boolean) => {
    const ring = buildRing(station);
    const cy = (station.yBot + station.yTop) * 0.5;
    const cz = station.z + (isFront ? 0.032 : -0.032); // subtle convex aerodynamic nose/tail curvature!
    const centerIdx = positions.length / 3;
    positions.push(0, cy, cz);
    uvs.push(0.5, 0.5);

    const startIdx = positions.length / 3;
    for (let j = 0; j < ringPts; j++) {
      positions.push(ring[j][0], ring[j][1], ring[j][2]);
      uvs.push(ring[j][0] * 0.4 + 0.5, (ring[j][1] - station.yBot) * 0.7);
    }
    for (let j = 0; j < ringPts; j++) {
      const curr = startIdx + j;
      const next = startIdx + ((j + 1) % ringPts);
      if (isFront) {
        indices.push(centerIdx, curr, next);
      } else {
        indices.push(centerIdx, next, curr);
      }
    }
  };

  addEndCap(stations[0], false);
  addEndCap(stations[ringCount - 1], true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Sculpted fender flare arch lip wrapping over each tire opening
function createWheelArchFlare(
  radius: number,
  tube: number,
  mat: THREE.Material,
  sideSign: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const arcGeo = new THREE.TorusGeometry(radius, tube, 8, 22, Math.PI * 1.02);
  arcGeo.rotateY(Math.PI / 2);
  arcGeo.rotateX(-0.01 * Math.PI);
  const mesh = new THREE.Mesh(arcGeo, mat);
  mesh.position.set(x, y, z);
  mesh.scale.set(0.68, 1.0, 1.04);
  void sideSign;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------- Realistic Wheels with Tires, Disc Brakes, Calipers & OEM Rims ----------

function createRealisticWheel(
  radius: number,
  width: number,
  rimStyle: 'kitt' | 'twin5' | 'luxury10' | 'suv6',
  rimColor: number,
  caliperColor: number,
): THREE.Group {
  const g = new THREE.Group();
  const tex = getSharedCarTextures();

  const tireMat = new THREE.MeshStandardMaterial({
    map: tex.tireMap,
    bumpMap: tex.tireBump,
    bumpScale: 0.012,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.06,
  });

  const halfW = width * 0.5;
  const rInner = radius * (rimStyle === 'kitt' ? 0.60 : rimStyle === 'suv6' ? 0.62 : 0.68);

  // Realistic rounded-shoulder radial tire profile
  const tirePts = [
    new THREE.Vector2(rInner, -halfW * 0.86),
    new THREE.Vector2(radius * 0.80, -halfW * 0.99),
    new THREE.Vector2(radius * 0.92, -halfW),
    new THREE.Vector2(radius * 0.985, -halfW * 0.88),
    new THREE.Vector2(radius, -halfW * 0.62),
    new THREE.Vector2(radius, halfW * 0.62),
    new THREE.Vector2(radius * 0.985, halfW * 0.88),
    new THREE.Vector2(radius * 0.92, halfW),
    new THREE.Vector2(radius * 0.80, halfW * 0.99),
    new THREE.Vector2(rInner, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 28);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  g.add(tire);

  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: 0.16,
    metalness: 0.95,
    envMapIntensity: 1.8,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x15171c,
    roughness: 0.42,
    metalness: 0.8,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0x8b9098,
    roughness: 0.36,
    metalness: 0.88,
  });

  // Outer machined alloy barrel lip
  const lipGeo = new THREE.TorusGeometry(rInner * 0.985, radius * 0.036, 10, 32);
  for (const side of [-1, 1]) {
    const lip = new THREE.Mesh(lipGeo, rimMat);
    lip.rotation.y = Math.PI / 2;
    lip.position.x = side * halfW * 0.82;
    g.add(lip);
  }

  // Dark inner rim barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 0.97, rInner * 0.97, width * 0.88, 24), darkMetalMat);
  barrel.rotation.z = Math.PI / 2;
  g.add(barrel);

  // Authentic 1982 Pontiac Firebird Trans Am "bowling ball" black aero turbofan wheel cover!
  if (rimStyle === 'kitt') {
    const capMat = new THREE.MeshPhysicalMaterial({
      color: 0x06070a,
      metalness: 0.82,
      roughness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.025,
      envMapIntensity: 2.3,
    });
    const capPts = [
      new THREE.Vector2(0.0, halfW * 0.93),
      new THREE.Vector2(rInner * 0.34, halfW * 0.91),
      new THREE.Vector2(rInner * 0.72, halfW * 0.84),
      new THREE.Vector2(rInner * 0.95, halfW * 0.70),
    ];
    const capGeo = new THREE.LatheGeometry(capPts, 28);
    capGeo.rotateZ(-Math.PI / 2);

    const outCap = new THREE.Mesh(capGeo, capMat);
    g.add(outCap);
    const inCap = outCap.clone();
    inCap.rotation.y = Math.PI;
    g.add(inCap);

    // Recessed cooling turbine slot ring + subtle silver inner lip ring
    const trimRing = new THREE.Mesh(new THREE.TorusGeometry(rInner * 0.78, radius * 0.014, 8, 30), rimMat);
    for (const side of [-1, 1]) {
      const tr = trimRing.clone();
      tr.rotation.y = Math.PI / 2;
      tr.position.x = side * halfW * 0.81;
      g.add(tr);

      const centerBadge = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.095, radius * 0.095, 0.018, 16),
        rimMat,
      );
      centerBadge.rotation.z = Math.PI / 2;
      centerBadge.position.x = side * halfW * 0.92;
      g.add(centerBadge);
    }

    // 10 recessed dark aero fins around the outer ring
    const finGeo = new THREE.BoxGeometry(0.018, radius * 0.11, radius * 0.028);
    const finMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.35, metalness: 0.7 });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const fin = new THREE.Mesh(finGeo, finMat);
        fin.rotation.x = ang;
        fin.position.set(side * halfW * 0.84, Math.cos(ang) * rInner * 0.65, Math.sin(ang) * rInner * 0.65);
        g.add(fin);
      }
    }
    return g;
  }

  // Real cross-drilled brake rotor & painted brake caliper behind alloy spokes
  const rotor = new THREE.Mesh(new THREE.CylinderGeometry(rInner * 0.72, rInner * 0.72, 0.04, 20), rotorMat);
  rotor.rotation.z = Math.PI / 2;
  g.add(rotor);

  const caliperMat = new THREE.MeshStandardMaterial({ color: caliperColor, roughness: 0.35, metalness: 0.55 });
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.075, rInner * 0.34, rInner * 0.24), caliperMat);
  caliper.position.set(0, rInner * 0.32, rInner * 0.50);
  g.add(caliper);

  // Center hub & lug nut ring
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.15, radius * 0.18, width * 0.86, 14), rimMat);
  hub.rotation.z = Math.PI / 2;
  g.add(hub);

  // Style-specific authentic OEM alloy spokes
  const addSpokes = (count: number, spokeW: number, pairOffset = 0) => {
    const spokeGeo = new THREE.BoxGeometry(width * 0.09, rInner * 0.88, spokeW);
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        for (const off of pairOffset > 0 ? [-pairOffset, pairOffset] : [0]) {
          const sp = new THREE.Mesh(spokeGeo, rimMat);
          sp.rotation.x = ang + off;
          sp.position.set(
            side * halfW * 0.73,
            Math.cos(ang + off) * rInner * 0.49,
            Math.sin(ang + off) * rInner * 0.49,
          );
          g.add(sp);
        }
      }
    }
  };

  if (rimStyle === 'twin5') {
    addSpokes(5, radius * 0.042, 0.11);
  } else if (rimStyle === 'luxury10') {
    addSpokes(10, radius * 0.036, 0);
  } else {
    addSpokes(6, radius * 0.078, 0);
  }

  return g;
}

function createContactShadowPlane(texture: THREE.Texture, width: number, length: number, opacity = 0.76): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width, length);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.024;
  return mesh;
}

function createAeroMirror(side: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.055), mat);
  stalk.position.set(side * 0.04, -0.015, 0);
  stalk.rotation.z = side * 0.25;
  g.add(stalk);

  const housing = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 8), mat);
  housing.scale.set(1.25, 0.62, 0.85);
  housing.position.set(side * 0.12, 0.015, -0.02);
  housing.castShadow = true;
  g.add(housing);
  return g;
}

// ---------- AUTHENTIC 1982 KNIGHT RIDER K.I.T.T. (Pontiac Firebird Trans Am) ----------

export function createSportsCar(
  contactShadowTex: THREE.Texture,
  grilleMap: THREE.Texture,
  isSoftwareGl: boolean,
): SportsCarRig {
  const tex = getSharedCarTextures();
  const root = new THREE.Group();
  root.add(createContactShadowPlane(contactShadowTex, 2.8, 5.7, 0.84));

  // Ski Mode pivot directly beneath right-side tires (x = -0.90, y = 0) so tilting keeps right wheels grounded!
  const skiPivot = new THREE.Group();
  skiPivot.position.set(-0.90, 0, 0);
  root.add(skiPivot);

  const carLocal = new THREE.Group();
  carLocal.position.set(0.90, 0, 0);
  skiPivot.add(carLocal);

  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = 0.34;
  carLocal.add(bodyGroup);

  // Mirror-gloss Molecular Bonded Black Shell
  const kittBlackMat = new THREE.MeshPhysicalMaterial({
    color: 0x050608,
    metalness: 0.88,
    roughness: 0.09,
    clearcoat: 1.0,
    clearcoatRoughness: 0.018,
    envMapIntensity: 2.5,
  });

  const satinTrimMat = new THREE.MeshStandardMaterial({
    color: 0x101216,
    metalness: 0.35,
    roughness: 0.52,
  });

  const wheelWellMat = new THREE.MeshStandardMaterial({
    color: 0x040406,
    roughness: 0.96,
    metalness: 0.04,
  });

  const smokedGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x060a10,
    metalness: 0.25,
    roughness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.015,
    transparent: true,
    opacity: 0.72,
    envMapIntensity: 2.45,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd0d6e0,
    metalness: 0.97,
    roughness: 0.12,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    map: tex.headlightLens,
    color: 0xfff8eb,
    emissive: 0xffeacc,
    emissiveIntensity: 3.2,
    roughness: 0.08,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    map: tex.kittTailPanel,
    color: 0xffffff,
    emissive: 0xff1820,
    emissiveMap: tex.kittTailPanel,
    emissiveIntensity: 1.45,
    roughness: 0.12,
    metalness: 0.35,
  });

  // 1. Sculpted Multi-Station Lofted 1982 Pontiac Firebird Trans Am Lower Body!
  // Real dimensions scaled cleanly: length 4.86m, width 1.86m (haunches 0.94m half-width), wedge nose taper!
  const kittStations: BodyStation[] = [
    // Sharp tapered rear bumper edge
    { z: -2.42, yBot: -0.10, yRocker: -0.05, yMid: 0.22, yBelt: 0.44, yTop: 0.46, wBot: 0.74, wMid: 0.86, wBelt: 0.82, wTop: 0.76 },
    // Rear blackout panel & decklid lip
    { z: -2.26, yBot: -0.14, yRocker: -0.11, yMid: 0.20, yBelt: 0.49, yTop: 0.52, wBot: 0.81, wMid: 0.92, wBelt: 0.87, wTop: 0.80 },
    // Rear quarter deck / tail overhang
    { z: -1.86, yBot: -0.16, yRocker: -0.15, yMid: 0.21, yBelt: 0.52, yTop: 0.54, wBot: 0.84, wMid: 0.94, wBelt: 0.89, wTop: 0.79 },
    // Muscular rear axle haunch swell (z = -1.26)
    { z: -1.26, yBot: -0.17, yRocker: -0.16, yMid: 0.22, yBelt: 0.53, yTop: 0.54, wBot: 0.85, wMid: 0.96, wBelt: 0.90, wTop: 0.78 },
    // Subtle Coke-bottle waist at doors
    { z: -0.35, yBot: -0.17, yRocker: -0.16, yMid: 0.20, yBelt: 0.50, yTop: 0.51, wBot: 0.84, wMid: 0.91, wBelt: 0.87, wTop: 0.78 },
    // Windshield cowl / A-pillar base
    { z: 0.68, yBot: -0.17, yRocker: -0.16, yMid: 0.19, yBelt: 0.47, yTop: 0.49, wBot: 0.84, wMid: 0.93, wBelt: 0.89, wTop: 0.79 },
    // Front fender flare over front axle (z = +1.42)
    { z: 1.42, yBot: -0.17, yRocker: -0.15, yMid: 0.19, yBelt: 0.43, yTop: 0.46, wBot: 0.83, wMid: 0.95, wBelt: 0.88, wTop: 0.77 },
    // Sloping Trans Am wedge hood taper
    { z: 1.98, yBot: -0.15, yRocker: -0.12, yMid: 0.16, yBelt: 0.35, yTop: 0.39, wBot: 0.78, wMid: 0.90, wBelt: 0.84, wTop: 0.72 },
    // Recessed nosecone chin tuck / scanner brow
    { z: 2.34, yBot: -0.12, yRocker: -0.07, yMid: 0.14, yBelt: 0.29, yTop: 0.31, wBot: 0.68, wMid: 0.82, wBelt: 0.75, wTop: 0.64 },
    // Iconic pointed Firebird nosecone tip (tapered inward in plan view!)
    { z: 2.50, yBot: -0.02, yRocker: 0.04, yMid: 0.15, yBelt: 0.22, yTop: 0.23, wBot: 0.44, wMid: 0.62, wBelt: 0.56, wTop: 0.46 },
  ];

  const lowerGeo = createLoftedCarGeometry(kittStations, 3);
  const lowerBody = new THREE.Mesh(lowerGeo, kittBlackMat);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  bodyGroup.add(lowerBody);

  // Subtle sculpted hood power-bulge rising along center of long Firebird hood
  const bulgeStations: BodyStation[] = [
    { z: 0.62, yBot: 0.43, yRocker: 0.44, yMid: 0.48, yBelt: 0.51, yTop: 0.525, wBot: 0.46, wMid: 0.44, wBelt: 0.38, wTop: 0.28 },
    { z: 1.25, yBot: 0.41, yRocker: 0.42, yMid: 0.46, yBelt: 0.50, yTop: 0.515, wBot: 0.42, wMid: 0.40, wBelt: 0.34, wTop: 0.24 },
    { z: 1.90, yBot: 0.34, yRocker: 0.35, yMid: 0.38, yBelt: 0.41, yTop: 0.42, wBot: 0.30, wMid: 0.28, wBelt: 0.22, wTop: 0.14 },
  ];
  bodyGroup.add(new THREE.Mesh(createLoftedCarGeometry(bulgeStations, 2), kittBlackMat));

  // 2. Smooth Lofted Fastback Glass Greenhouse (real tumblehome + translucent cockpit view!)
  const kittGlassStations: BodyStation[] = [
    { z: -1.94, yBot: 0.49, yRocker: 0.50, yMid: 0.51, yBelt: 0.52, yTop: 0.53, wBot: 0.72, wMid: 0.70, wBelt: 0.67, wTop: 0.56 },
    { z: -1.25, yBot: 0.50, yRocker: 0.51, yMid: 0.61, yBelt: 0.69, yTop: 0.73, wBot: 0.77, wMid: 0.74, wBelt: 0.68, wTop: 0.54 },
    { z: -0.68, yBot: 0.49, yRocker: 0.50, yMid: 0.68, yBelt: 0.85, yTop: 0.90, wBot: 0.79, wMid: 0.74, wBelt: 0.64, wTop: 0.52 },
    { z: 0.04, yBot: 0.47, yRocker: 0.48, yMid: 0.67, yBelt: 0.84, yTop: 0.895, wBot: 0.79, wMid: 0.74, wBelt: 0.63, wTop: 0.51 },
    { z: 0.74, yBot: 0.44, yRocker: 0.45, yMid: 0.47, yBelt: 0.49, yTop: 0.505, wBot: 0.77, wMid: 0.76, wBelt: 0.72, wTop: 0.60 },
  ];
  const glassMesh = new THREE.Mesh(createLoftedCarGeometry(kittGlassStations, 3), smokedGlassMat);
  glassMesh.castShadow = true;
  bodyGroup.add(glassMesh);

  // Body-color T-Top Roof Frame (perimeter rails + narrow center T-bar + rear roof hoop)
  const tBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.82), kittBlackMat);
  tBar.position.set(0, 0.905, -0.32);
  bodyGroup.add(tBar);

  const roofHoop = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.048, 0.16), kittBlackMat);
  roofHoop.position.set(0, 0.902, -0.68);
  bodyGroup.add(roofHoop);

  const windshieldHeader = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.042, 0.11), kittBlackMat);
  windshieldHeader.position.set(0, 0.895, 0.04);
  bodyGroup.add(windshieldHeader);

  // Real slim body-color A-pillars & B-pillars framing the glass!
  for (const s of [-1, 1]) {
    const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.045, 0.84), kittBlackMat);
    aPillar.position.set(s * 0.64, 0.695, 0.40);
    aPillar.rotation.order = 'YXZ';
    aPillar.rotation.y = -s * 0.16;
    aPillar.rotation.x = 0.52;
    bodyGroup.add(aPillar);

    const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.042, 0.78), kittBlackMat);
    sideRail.position.set(s * 0.57, 0.89, -0.32);
    bodyGroup.add(sideRail);

    const cSail = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.05, 1.38), kittBlackMat);
    cSail.position.set(s * 0.66, 0.72, -1.28);
    cSail.rotation.order = 'YXZ';
    cSail.rotation.y = s * 0.11;
    cSail.rotation.x = -0.29;
    bodyGroup.add(cSail);
  }

  // 3. Visible Authentic K.I.T.T. Interior (Tan/Saddle Seats + Glowing Dashboard + Gullwing Yoke!)
  const tanSeatMat = new THREE.MeshStandardMaterial({ color: 0x9b7a52, roughness: 0.82 });
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.68 });
  const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 1.15), dashMat);
  consoleBox.position.set(0, 0.46, -0.18);
  bodyGroup.add(consoleBox);

  for (const sx of [-0.34, 0.34]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.46), tanSeatMat);
    cushion.position.set(sx, 0.38, -0.22);
    bodyGroup.add(cushion);
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.46, 0.10), tanSeatMat);
    backrest.position.set(sx, 0.58, -0.45);
    backrest.rotation.x = -0.22;
    bodyGroup.add(backrest);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.09), tanSeatMat);
    headrest.position.set(sx, 0.82, -0.52);
    bodyGroup.add(headrest);
  }

  // Futuristic glowing K.I.T.T. dashboard pod + gullwing steering yoke
  const dashPod = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.20, 0.26), dashMat);
  dashPod.position.set(0, 0.56, 0.28);
  bodyGroup.add(dashPod);

  const dashScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.02, 0.16),
    new THREE.MeshBasicMaterial({ map: tex.kittDash }),
  );
  dashScreen.position.set(0, 0.58, 0.145);
  dashScreen.rotation.y = Math.PI;
  bodyGroup.add(dashScreen);

  // Gullwing yoke steering wheel (left-hand drive!)
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.045), satinTrimMat);
  yoke.position.set(0.32, 0.60, 0.08);
  bodyGroup.add(yoke);
  for (const s of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.12, 0.036), satinTrimMat);
    grip.position.set(0.32 + s * 0.13, 0.64, 0.08);
    bodyGroup.add(grip);
  }

  // 4. Iconic Contoured Aluminum Fastback Rear Louvers (7 slim blades following exact hatch curve)
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const widthT = 1.12 + t * 0.20;
    const louver = new THREE.Mesh(new THREE.BoxGeometry(widthT, 0.018, 0.09), satinTrimMat);
    louver.position.set(0, 0.85 - t * 0.30, -0.82 - t * 0.94);
    louver.rotation.x = 0.24;
    bodyGroup.add(louver);
  }

  // Wrap-around Trans Am rear decklid aero spoiler
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.068, 0.24), kittBlackMat);
  spoiler.position.set(0, 0.545, -2.22);
  spoiler.rotation.x = -0.15;
  spoiler.castShadow = true;
  bodyGroup.add(spoiler);
  for (const s of [-1, 1]) {
    const endPlate = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.42), kittBlackMat);
    endPlate.position.set(s * 0.86, 0.54, -2.14);
    bodyGroup.add(endPlate);
  }

  // 5. GTA 5 Mod Style Smoked Scanner Visor Cavity + 8 Hot-Core Red Halogen Segments!
  const scannerHousing = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.095, 0.14), wheelWellMat);
  scannerHousing.position.set(0, 0.21, 2.46);
  bodyGroup.add(scannerHousing);

  // Subtle smoked glass visor lens spanning the recessed scanner nose slot
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x160304,
    roughness: 0.04,
    metalness: 0.2,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.42,
  });
  const visor = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.072, 0.024), visorMat);
  visor.position.set(0, 0.21, 2.548);
  bodyGroup.add(visor);

  const scannerMats: THREE.MeshStandardMaterial[] = [];
  const segCount = 8;
  const segW = 0.104;
  const segSpacing = 0.118;
  const segGeo = new THREE.BoxGeometry(segW, 0.046, 0.048);
  for (let i = 0; i < segCount; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x450506,
      emissive: 0xff161a,
      emissiveIntensity: 0.2,
      roughness: 0.1,
    });
    const seg = new THREE.Mesh(segGeo, mat);
    const normX = (i - (segCount - 1) * 0.5) / ((segCount - 1) * 0.5);
    seg.position.set(
      (i - (segCount - 1) * 0.5) * segSpacing,
      0.21,
      2.522 - normX * normX * 0.055,
    );
    seg.rotation.y = -normX * 0.22;
    bodyGroup.add(seg);
    scannerMats.push(mat);
  }

  // Dynamic red glow sweeping onto wet asphalt puddles & nose bumper!
  let scannerLight: THREE.PointLight | null = null;
  if (!isSoftwareGl) {
    scannerLight = new THREE.PointLight(0xff1c1c, 7.8, 12.0, 1.6);
    scannerLight.position.set(0, 0.24, 2.98);
    bodyGroup.add(scannerLight);
  }

  // Soft additive red floor bounce decal right ahead of K.I.T.T.'s nose (even on software WebGL!)
  const redBounceGeo = new THREE.PlaneGeometry(1.7, 2.8);
  redBounceGeo.rotateX(-Math.PI / 2);
  const redBounceMat = new THREE.MeshBasicMaterial({
    map: tex.carPool,
    color: 0xff1c22,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const redBounce = new THREE.Mesh(redBounceGeo, redBounceMat);
  redBounce.position.set(0, -0.31, 3.6);
  bodyGroup.add(redBounce);

  // Front lower valance grille intake + recessed twin bumper driving/fog lamps + iconic amber corner strips
  const lowerIntake = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.12, 0.10),
    new THREE.MeshStandardMaterial({ map: grilleMap, color: 0x16181c, roughness: 0.55, metalness: 0.4 }),
  );
  lowerIntake.position.set(0, 0.04, 2.38);
  bodyGroup.add(lowerIntake);

  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xff9214,
    emissive: 0xff7b00,
    emissiveIntensity: 1.55,
    roughness: 0.18,
  });

  // Real animated pop-up headlight pods (tilt open when headlights ON, fold flush when OFF!)
  const popupPivots: THREE.Group[] = [];

  for (const s of [-1, 1]) {
    // Deep recessed knight bumper fog lamp pocket
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.12), wheelWellMat);
    pocket.position.set(s * 0.56, 0.06, 2.36);
    pocket.rotation.y = s * 0.18;
    bodyGroup.add(pocket);

    const fogLamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.062, 0.06), headlightMat);
    fogLamp.position.set(s * 0.56, 0.06, 2.41);
    fogLamp.rotation.y = s * 0.18;
    bodyGroup.add(fogLamp);

    // Classic Knight Rider amber bumper turn-signal strips outboard of fog lamps
    const amber = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.055), amberMat);
    amber.position.set(s * 0.76, 0.09, 2.27);
    amber.rotation.y = s * 0.36;
    bodyGroup.add(amber);

    // Functional 1982 Trans Am Pop-Up Headlight Pod!
    const popupPivot = new THREE.Group();
    popupPivot.position.set(s * 0.54, 0.355, 1.96);
    popupPivot.rotation.y = s * 0.12;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.25), kittBlackMat);
    lid.position.set(0, 0.015, 0.12);
    popupPivot.add(lid);
    const podBody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.18), wheelWellMat);
    podBody.position.set(0, -0.05, 0.10);
    popupPivot.add(podBody);
    const lampLens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.082, 0.03), headlightMat);
    lampLens.position.set(0, -0.048, 0.195);
    popupPivot.add(lampLens);
    bodyGroup.add(popupPivot);
    popupPivots.push(popupPivot);

    // Subtle gloss-black GTA side-skirt aero lip
    const aeroSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 2.24), kittBlackMat);
    aeroSkirt.position.set(s * 0.915, -0.155, 0.06);
    bodyGroup.add(aeroSkirt);

    // Authentic 1982 Trans Am side-fender heat extractor gill vents!
    const gillPanel = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.18, 0.32), satinTrimMat);
    gillPanel.position.set(s * 0.935, 0.23, 0.88);
    bodyGroup.add(gillPanel);

    // Wheel arch flares + dark inner liners
    for (const wz of [1.42, -1.26]) {
      const well = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.34, 20), wheelWellMat);
      well.rotation.z = Math.PI / 2;
      well.position.set(s * 0.82, 0.015, wz);
      bodyGroup.add(well);
      bodyGroup.add(createWheelArchFlare(0.395, 0.042, kittBlackMat, s, s * 0.93, 0.015, wz));
    }

    // Flush aero door handles & sculpted side-view aero mirrors on stalks
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.032, 0.15), satinTrimMat);
    handle.position.set(s * 0.905, 0.42, -0.34);
    bodyGroup.add(handle);
    bodyGroup.add(createAeroMirror(s, kittBlackMat, s * 0.87, 0.51, 0.48));
  }

  // Windshield wiper blades tucked at cowl
  for (const wx of [-0.24, 0.24]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.024), satinTrimMat);
    wiper.position.set(wx, 0.505, 0.67);
    wiper.rotation.z = -0.05;
    bodyGroup.add(wiper);
  }

  // 6. Full-width Iconic Smoked Blackout Tail-Light Panel + California KNIGHT Plate
  const tailPanel = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.24, 0.08), brakeLightMat);
  tailPanel.position.set(0, 0.28, -2.415);
  bodyGroup.add(tailPanel);

  // Rear license plate recess & chrome bezel
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.22, 0.045), chromeMat);
  plateFrame.position.set(0, 0.28, -2.432);
  bodyGroup.add(plateFrame);
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.39, 0.18),
    new THREE.MeshStandardMaterial({ map: tex.knightPlate, roughness: 0.3, metalness: 0.15 }),
  );
  plate.rotation.y = Math.PI;
  plate.position.set(0, 0.28, -2.456);
  bodyGroup.add(plate);

  // 7. Twin Chrome Exhausts + Additive Turbo Boost Jet Flames
  const exGeo = new THREE.CylinderGeometry(0.058, 0.062, 0.24, 16);
  exGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.18, 2.5, 14, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -1.25);
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const turboFlames: THREE.Mesh[] = [];

  for (const exX of [-0.54, 0.54]) {
    const tip = new THREE.Mesh(exGeo, chromeMat);
    tip.position.set(exX, -0.05, -2.38);
    bodyGroup.add(tip);

    const outerFlame = new THREE.Mesh(flameGeo, flameMat);
    outerFlame.position.set(exX, -0.05, -2.46);
    outerFlame.visible = false;
    bodyGroup.add(outerFlame);

    const innerFlame = new THREE.Mesh(flameGeo, innerFlameMat);
    innerFlame.scale.set(0.6, 0.6, 0.68);
    innerFlame.position.set(exX, -0.05, -2.46);
    innerFlame.visible = false;
    bodyGroup.add(innerFlame);

    turboFlames.push(outerFlame, innerFlame);
  }

  // Twin high-energy red/white K.I.T.T. nose pulse Laser beams!
  const laserGroup = new THREE.Group();
  laserGroup.visible = false;
  const laserOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff1e18,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const laserCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfff3e0,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const laserBeamOuterGeo = new THREE.CylinderGeometry(0.065, 0.045, 1, 8, 1, true);
  laserBeamOuterGeo.rotateX(Math.PI / 2);
  laserBeamOuterGeo.translate(0, 0, 0.5);
  const laserBeamCoreGeo = new THREE.CylinderGeometry(0.024, 0.018, 1, 8, 1, true);
  laserBeamCoreGeo.rotateX(Math.PI / 2);
  laserBeamCoreGeo.translate(0, 0, 0.5);
  const laserScalers: THREE.Mesh[] = [];
  for (const side of [-0.54, 0.54]) {
    const outer = new THREE.Mesh(laserBeamOuterGeo, laserOuterMat);
    outer.position.set(side, 0.24, 2.38);
    const core = new THREE.Mesh(laserBeamCoreGeo, laserCoreMat);
    core.position.set(side, 0.24, 2.38);
    laserGroup.add(outer, core);
    laserScalers.push(outer, core);
  }
  const laserMuzzleLight = isSoftwareGl ? null : new THREE.PointLight(0xff2818, 0, 14, 1.8);
  if (laserMuzzleLight) {
    laserMuzzleLight.position.set(0, 0.26, 2.9);
    laserGroup.add(laserMuzzleLight);
  }
  bodyGroup.add(laserGroup);

  // Volumetric 3D red ground radar scan wave projecting forward when K.I.T.T. Scanning Mode is active
  const scanArcGeo = new THREE.RingGeometry(0.85, 1.0, 32, 1, Math.PI * 0.22, Math.PI * 0.56);
  scanArcGeo.rotateX(-Math.PI / 2);
  scanArcGeo.rotateZ(Math.PI);
  const scanArcMat = new THREE.MeshBasicMaterial({
    color: 0xff2818,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const scanArcA = new THREE.Mesh(scanArcGeo, scanArcMat);
  scanArcA.position.set(0, -0.26, 2.2);
  scanArcA.visible = false;
  const scanArcB = new THREE.Mesh(scanArcGeo, scanArcMat.clone());
  scanArcB.position.set(0, -0.26, 2.2);
  scanArcB.visible = false;
  bodyGroup.add(scanArcA, scanArcB);

  const setLaserBeam = (active: boolean, length = 38) => {
    laserGroup.visible = active;
    if (active) {
      const clamped = Math.max(2, length);
      for (let i = 0; i < laserScalers.length; i++) {
        laserScalers[i].scale.set(1, 1, clamped);
      }
      if (laserMuzzleLight) laserMuzzleLight.intensity = 18;
    } else if (laserMuzzleLight) {
      laserMuzzleLight.intensity = 0;
    }
  };

  // Headlight SpotLights + subtle volumetric cones + wet-asphalt bounce pool
  const headlightBeams: THREE.SpotLight[] = [];
  const headlightCones: THREE.Mesh[] = [];
  const coneGeo = new THREE.ConeGeometry(1.45, 9.2, 16, 1, true);
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.translate(0, 0, 4.6);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xffebd0,
    transparent: true,
    opacity: 0.042,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (const s of [-1, 1]) {
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(s * 0.56, 0.08, 2.42);
    cone.rotation.x = 0.09;
    bodyGroup.add(cone);
    headlightCones.push(cone);

    if (!isSoftwareGl) {
      const spot = new THREE.SpotLight(0xffecd0, 28, 56, Math.PI / 5.4, 0.65, 1.35);
      spot.position.set(s * 0.56, 0.14, 2.48);
      spot.target.position.set(s * 0.45, -0.35, 20);
      bodyGroup.add(spot);
      bodyGroup.add(spot.target);
      headlightBeams.push(spot);
    }
  }

  // Real 1982 Trans Am 15" "bowling ball" black aero wheels (grounded cleanly at y = 0!)
  const wheelRadius = 0.345;
  const wheelWidth = 0.27;
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const coords: Array<[number, number, boolean]> = [
    [0.88, 1.42, true],
    [-0.88, 1.42, true],
    [0.90, -1.26, false],
    [-0.90, -1.26, false],
  ];

  for (const [wx, wz, isFront] of coords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wheelRadius, wz);
    const wheel = createRealisticWheel(wheelRadius, wheelWidth, 'kitt', 0xcad2dc, 0xb91c1c);
    pivot.add(wheel);
    carLocal.add(pivot);
    wheels.push(wheel);
    if (isFront) frontSteerPivots.push(pivot);
  }

  let popupOpenFactor = 1;
  let targetLightsOn = true;

  const setLights = (headlightsOn: boolean, braking: boolean) => {
    targetLightsOn = headlightsOn;
    headlightMat.emissiveIntensity = headlightsOn ? 3.2 : 0.15;
    amberMat.emissiveIntensity = headlightsOn ? 1.65 : 0.18;
    headlightCones.forEach((c) => {
      c.visible = headlightsOn;
    });
    headlightBeams.forEach((sp) => {
      sp.intensity = headlightsOn ? 28 : 0;
    });
    brakeLightMat.emissiveIntensity = braking ? 5.6 : headlightsOn ? 1.55 : 0.22;
  };

  const updateKittEffects = (time: number, turboActive: boolean, spmMode = false, scanMode = false) => {
    const scanSpeed = turboActive ? 7.0 : scanMode ? 5.6 : spmMode ? 4.8 : 2.35;
    const sweepPos = (Math.sin(time * scanSpeed) * 0.5 + 0.5) * (segCount - 1);

    for (let i = 0; i < segCount; i++) {
      const dist = Math.abs(i - sweepPos);
      const peak = scanMode ? 14.0 : turboActive ? 12.2 : spmMode ? 11.4 : 10.2;
      const intensity = Math.max(0.16, Math.pow(Math.max(0, 1 - dist / 2.2), 2.1) * peak);
      scannerMats[i].emissiveIntensity = intensity;
    }

    const normSweep = (sweepPos / (segCount - 1)) - 0.5;
    if (scannerLight) {
      scannerLight.position.x = normSweep * 0.88;
      scannerLight.intensity = scanMode ? 18.0 : turboActive ? 13.5 : spmMode ? 10.5 : 7.6;
      scannerLight.distance = scanMode ? 18 : 10;
    }
    redBounce.position.x = normSweep * 0.9;
    redBounceMat.opacity = scanMode ? 0.72 : turboActive ? 0.58 : spmMode ? 0.45 : 0.34;

    // Animate dual expanding forward red radar scan waves
    const arcs: Array<[THREE.Mesh, number]> = [
      [scanArcA, (time * 0.85) % 1],
      [scanArcB, (time * 0.85 + 0.5) % 1],
    ];
    for (const [arc, phase] of arcs) {
      arc.visible = scanMode;
      if (scanMode) {
        const radius = 2.0 + phase * 38.0;
        arc.scale.set(radius * 0.65, 1, radius);
        (arc.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.62;
      }
    }

    // Smoothly tilt pop-up headlight pods open or shut!
    const targetPop = targetLightsOn ? 1 : 0;
    popupOpenFactor += (targetPop - popupOpenFactor) * 0.16;
    const popAngle = THREE.MathUtils.lerp(0.20, -0.52, popupOpenFactor);
    for (let i = 0; i < popupPivots.length; i++) {
      popupPivots[i].rotation.x = popAngle;
    }

    const showFlames = turboActive || spmMode;
    for (let i = 0; i < turboFlames.length; i++) {
      const f = turboFlames[i];
      f.visible = showFlames;
      if (showFlames) {
        const flicker = 0.85 + Math.sin(time * 52 + i * 2.1) * 0.28;
        const baseScale = i % 2 === 0 ? (turboActive ? 1.0 : 0.68) : (turboActive ? 0.62 : 0.42);
        const lenMul = turboActive ? 1.25 : 0.72;
        f.scale.set(
          baseScale * (0.9 + flicker * 0.15),
          baseScale * (0.9 + flicker * 0.15),
          baseScale * flicker * lenMul,
        );
      }
    }
  };

  return {
    root,
    skiPivot,
    bodyGroup,
    wheels,
    frontSteerPivots,
    headlightMat,
    brakeLightMat,
    headlightBeams,
    headlightCones,
    turboFlames,
    scannerLight,
    setLights,
    setLaserBeam,
    updateKittEffects,
  };
}

// ---------- REALISTIC LOFTED TRAFFIC VEHICLES (Sedan, SUV, Coupe, Pickup!) ----------

export function createTrafficCar(
  variant: 'sedan' | 'suv' | 'coupe' | 'pickup',
  colorHex: number,
  contactShadowTex: THREE.Texture,
  grilleMap: THREE.Texture,
): TrafficCarRig {
  const tex = getSharedCarTextures();
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const wr = variant === 'suv' || variant === 'pickup' ? 0.38 : 0.34;
  const width = variant === 'suv' ? 1.92 : variant === 'pickup' ? 1.96 : variant === 'coupe' ? 1.84 : 1.82;
  const length = variant === 'pickup' ? 5.15 : variant === 'suv' ? 4.65 : variant === 'coupe' ? 4.46 : 4.68;

  root.add(createContactShadowPlane(contactShadowTex, width + 0.68, length + 0.72, 0.68));

  // Soft wet-road headlight wash ahead of every traffic vehicle!
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex.carPool,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const poolMesh = new THREE.Mesh(new THREE.PlaneGeometry(width * 1.55, 6.5), poolMat);
  poolMesh.rotation.x = -Math.PI / 2;
  poolMesh.position.set(0, 0.03, length * 0.5 + 2.9);
  root.add(poolMesh);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 0.68,
    roughness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a0f18,
    roughness: 0.04,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.1,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.62, metalness: 0.28 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd2dc, roughness: 0.16, metalness: 0.94 });
  const grilleMat = new THREE.MeshStandardMaterial({ map: grilleMap, color: 0x1e2026, roughness: 0.42, metalness: 0.55 });
  const headlightMat = new THREE.MeshStandardMaterial({
    map: tex.headlightLens,
    color: 0xfff5e2,
    emissive: 0xffe6c2,
    emissiveIntensity: 2.35,
    roughness: 0.12,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    map: tex.taillightLens,
    color: 0xffffff,
    emissive: 0xff1e24,
    emissiveMap: tex.taillightLens,
    emissiveIntensity: 0.95,
    roughness: 0.18,
  });

  let bodyStations: BodyStation[];
  let glassStations: BodyStation[];
  let roofZ: [number, number];
  let roofY: number;
  let roofW: number;
  let axleF: number;
  let axleR: number;
  let wheelStyle: 'twin5' | 'luxury10' | 'suv6';
  let lampY: number;
  let tailY: number;

  if (variant === 'suv') {
    // Realistic modern luxury SUV (Range Rover / Porsche Cayenne proportions)
    bodyStations = [
      { z: -2.30, yBot: 0.24, yRocker: 0.28, yMid: 0.64, yBelt: 1.02, yTop: 1.06, wBot: 0.80, wMid: 0.92, wBelt: 0.88, wTop: 0.80 },
      { z: -1.96, yBot: 0.22, yRocker: 0.25, yMid: 0.66, yBelt: 1.07, yTop: 1.11, wBot: 0.86, wMid: 0.97, wBelt: 0.92, wTop: 0.84 },
      { z: -1.42, yBot: 0.22, yRocker: 0.24, yMid: 0.68, yBelt: 1.08, yTop: 1.11, wBot: 0.88, wMid: 0.99, wBelt: 0.93, wTop: 0.84 },
      { z: 0.60, yBot: 0.22, yRocker: 0.24, yMid: 0.66, yBelt: 1.05, yTop: 1.09, wBot: 0.88, wMid: 0.98, wBelt: 0.92, wTop: 0.84 },
      { z: 1.45, yBot: 0.22, yRocker: 0.25, yMid: 0.65, yBelt: 1.02, yTop: 1.05, wBot: 0.86, wMid: 0.99, wBelt: 0.91, wTop: 0.82 },
      { z: 2.10, yBot: 0.25, yRocker: 0.29, yMid: 0.64, yBelt: 0.94, yTop: 0.97, wBot: 0.80, wMid: 0.93, wBelt: 0.86, wTop: 0.76 },
      { z: 2.34, yBot: 0.30, yRocker: 0.34, yMid: 0.64, yBelt: 0.88, yTop: 0.90, wBot: 0.66, wMid: 0.78, wBelt: 0.72, wTop: 0.62 },
    ];
    glassStations = [
      { z: -2.06, yBot: 1.04, yRocker: 1.05, yMid: 1.28, yBelt: 1.54, yTop: 1.58, wBot: 0.82, wMid: 0.78, wBelt: 0.72, wTop: 0.64 },
      { z: -1.68, yBot: 1.06, yRocker: 1.07, yMid: 1.38, yBelt: 1.66, yTop: 1.72, wBot: 0.85, wMid: 0.81, wBelt: 0.73, wTop: 0.64 },
      { z: 0.28, yBot: 1.05, yRocker: 1.06, yMid: 1.38, yBelt: 1.67, yTop: 1.73, wBot: 0.85, wMid: 0.81, wBelt: 0.73, wTop: 0.64 },
      { z: 1.02, yBot: 1.02, yRocker: 1.03, yMid: 1.07, yBelt: 1.11, yTop: 1.13, wBot: 0.82, wMid: 0.80, wBelt: 0.76, wTop: 0.66 },
    ];
    roofZ = [-1.68, 0.28];
    roofY = 1.735;
    roofW = 1.40;
    axleF = 1.44;
    axleR = -1.42;
    wheelStyle = 'suv6';
    lampY = 0.80;
    tailY = 0.90;
  } else if (variant === 'coupe') {
    // Sleek modern sports coupe (Porsche 911 / BMW M4 fastback proportions)
    bodyStations = [
      { z: -2.22, yBot: 0.20, yRocker: 0.24, yMid: 0.56, yBelt: 0.80, yTop: 0.82, wBot: 0.76, wMid: 0.88, wBelt: 0.82, wTop: 0.74 },
      { z: -1.80, yBot: 0.17, yRocker: 0.19, yMid: 0.58, yBelt: 0.86, yTop: 0.89, wBot: 0.84, wMid: 0.96, wBelt: 0.89, wTop: 0.78 },
      { z: -1.24, yBot: 0.17, yRocker: 0.18, yMid: 0.58, yBelt: 0.87, yTop: 0.90, wBot: 0.86, wMid: 0.98, wBelt: 0.90, wTop: 0.78 },
      { z: -0.25, yBot: 0.17, yRocker: 0.18, yMid: 0.55, yBelt: 0.84, yTop: 0.86, wBot: 0.84, wMid: 0.93, wBelt: 0.87, wTop: 0.76 },
      { z: 0.68, yBot: 0.17, yRocker: 0.18, yMid: 0.54, yBelt: 0.81, yTop: 0.84, wBot: 0.83, wMid: 0.93, wBelt: 0.87, wTop: 0.77 },
      { z: 1.38, yBot: 0.17, yRocker: 0.19, yMid: 0.52, yBelt: 0.77, yTop: 0.80, wBot: 0.82, wMid: 0.95, wBelt: 0.86, wTop: 0.75 },
      { z: 2.02, yBot: 0.19, yRocker: 0.22, yMid: 0.48, yBelt: 0.68, yTop: 0.71, wBot: 0.74, wMid: 0.86, wBelt: 0.79, wTop: 0.68 },
      { z: 2.26, yBot: 0.24, yRocker: 0.28, yMid: 0.46, yBelt: 0.60, yTop: 0.62, wBot: 0.60, wMid: 0.72, wBelt: 0.64, wTop: 0.54 },
    ];
    glassStations = [
      { z: -1.78, yBot: 0.84, yRocker: 0.85, yMid: 0.88, yBelt: 0.90, yTop: 0.92, wBot: 0.72, wMid: 0.70, wBelt: 0.66, wTop: 0.56 },
      { z: -1.04, yBot: 0.85, yRocker: 0.86, yMid: 1.05, yBelt: 1.21, yTop: 1.26, wBot: 0.78, wMid: 0.74, wBelt: 0.64, wTop: 0.54 },
      { z: -0.05, yBot: 0.82, yRocker: 0.83, yMid: 1.08, yBelt: 1.28, yTop: 1.33, wBot: 0.79, wMid: 0.74, wBelt: 0.63, wTop: 0.52 },
      { z: 0.78, yBot: 0.80, yRocker: 0.81, yMid: 0.83, yBelt: 0.85, yTop: 0.87, wBot: 0.77, wMid: 0.75, wBelt: 0.70, wTop: 0.60 },
    ];
    roofZ = [-0.92, -0.05];
    roofY = 1.335;
    roofW = 1.18;
    axleF = 1.38;
    axleR = -1.24;
    wheelStyle = 'twin5';
    lampY = 0.59;
    tailY = 0.70;
  } else if (variant === 'pickup') {
    // Classic Los Angeles crew-cab pickup truck
    bodyStations = [
      { z: -2.56, yBot: 0.28, yRocker: 0.34, yMid: 0.74, yBelt: 1.12, yTop: 1.14, wBot: 0.84, wMid: 0.96, wBelt: 0.92, wTop: 0.88 },
      { z: -1.52, yBot: 0.26, yRocker: 0.29, yMid: 0.76, yBelt: 1.14, yTop: 1.16, wBot: 0.88, wMid: 1.00, wBelt: 0.94, wTop: 0.88 },
      { z: -0.58, yBot: 0.26, yRocker: 0.29, yMid: 0.76, yBelt: 1.14, yTop: 1.16, wBot: 0.88, wMid: 0.98, wBelt: 0.94, wTop: 0.88 },
      { z: 0.88, yBot: 0.26, yRocker: 0.29, yMid: 0.74, yBelt: 1.12, yTop: 1.16, wBot: 0.88, wMid: 0.98, wBelt: 0.94, wTop: 0.88 },
      { z: 1.72, yBot: 0.26, yRocker: 0.30, yMid: 0.74, yBelt: 1.10, yTop: 1.13, wBot: 0.87, wMid: 1.01, wBelt: 0.93, wTop: 0.85 },
      { z: 2.38, yBot: 0.30, yRocker: 0.35, yMid: 0.72, yBelt: 1.04, yTop: 1.07, wBot: 0.82, wMid: 0.94, wBelt: 0.88, wTop: 0.78 },
      { z: 2.58, yBot: 0.34, yRocker: 0.38, yMid: 0.72, yBelt: 0.98, yTop: 1.00, wBot: 0.74, wMid: 0.86, wBelt: 0.80, wTop: 0.72 },
    ];
    glassStations = [
      { z: -0.55, yBot: 1.12, yRocker: 1.13, yMid: 1.46, yBelt: 1.76, yTop: 1.82, wBot: 0.88, wMid: 0.84, wBelt: 0.78, wTop: 0.70 },
      { z: 0.65, yBot: 1.12, yRocker: 1.13, yMid: 1.46, yBelt: 1.76, yTop: 1.82, wBot: 0.88, wMid: 0.84, wBelt: 0.78, wTop: 0.70 },
      { z: 1.24, yBot: 1.10, yRocker: 1.11, yMid: 1.14, yBelt: 1.17, yTop: 1.19, wBot: 0.86, wMid: 0.84, wBelt: 0.80, wTop: 0.70 },
    ];
    roofZ = [-0.52, 0.62];
    roofY = 1.825;
    roofW = 1.48;
    axleF = 1.66;
    axleR = -1.52;
    wheelStyle = 'suv6';
    lampY = 0.84;
    tailY = 0.88;
  } else {
    // Modern Executive Sedan (BMW 5 / Audi A6 proportions)
    bodyStations = [
      { z: -2.32, yBot: 0.21, yRocker: 0.26, yMid: 0.58, yBelt: 0.88, yTop: 0.92, wBot: 0.76, wMid: 0.88, wBelt: 0.83, wTop: 0.76 },
      { z: -1.90, yBot: 0.18, yRocker: 0.21, yMid: 0.60, yBelt: 0.93, yTop: 0.96, wBot: 0.83, wMid: 0.94, wBelt: 0.88, wTop: 0.80 },
      { z: -1.36, yBot: 0.18, yRocker: 0.20, yMid: 0.60, yBelt: 0.94, yTop: 0.97, wBot: 0.84, wMid: 0.96, wBelt: 0.89, wTop: 0.80 },
      { z: 0.66, yBot: 0.18, yRocker: 0.20, yMid: 0.58, yBelt: 0.90, yTop: 0.93, wBot: 0.84, wMid: 0.95, wBelt: 0.88, wTop: 0.79 },
      { z: 1.44, yBot: 0.18, yRocker: 0.21, yMid: 0.57, yBelt: 0.87, yTop: 0.90, wBot: 0.83, wMid: 0.96, wBelt: 0.88, wTop: 0.78 },
      { z: 2.08, yBot: 0.20, yRocker: 0.24, yMid: 0.54, yBelt: 0.78, yTop: 0.81, wBot: 0.76, wMid: 0.88, wBelt: 0.81, wTop: 0.70 },
      { z: 2.34, yBot: 0.25, yRocker: 0.29, yMid: 0.52, yBelt: 0.70, yTop: 0.72, wBot: 0.64, wMid: 0.76, wBelt: 0.68, wTop: 0.58 },
    ];
    glassStations = [
      { z: -1.68, yBot: 0.91, yRocker: 0.92, yMid: 0.95, yBelt: 0.97, yTop: 0.99, wBot: 0.78, wMid: 0.76, wBelt: 0.70, wTop: 0.60 },
      { z: -1.04, yBot: 0.92, yRocker: 0.93, yMid: 1.18, yBelt: 1.38, yTop: 1.43, wBot: 0.81, wMid: 0.76, wBelt: 0.66, wTop: 0.56 },
      { z: 0.20, yBot: 0.90, yRocker: 0.91, yMid: 1.18, yBelt: 1.39, yTop: 1.44, wBot: 0.81, wMid: 0.76, wBelt: 0.66, wTop: 0.56 },
      { z: 0.96, yBot: 0.87, yRocker: 0.88, yMid: 0.91, yBelt: 0.93, yTop: 0.95, wBot: 0.78, wMid: 0.76, wBelt: 0.72, wTop: 0.62 },
    ];
    roofZ = [-1.02, 0.20];
    roofY = 1.445;
    roofW = 1.24;
    axleF = 1.44;
    axleR = -1.36;
    wheelStyle = 'luxury10';
    lampY = 0.65;
    tailY = 0.78;
  }

  // Smooth lofted painted body + glass greenhouse
  const bodyMesh = new THREE.Mesh(createLoftedCarGeometry(bodyStations, 3), paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  const glassMesh = new THREE.Mesh(createLoftedCarGeometry(glassStations, 2), glassMat);
  glassMesh.castShadow = true;
  bodyGroup.add(glassMesh);

  // Real body-color painted roof panel + subtle shark-fin antenna + dark B-pillar mullions
  const roofLen = roofZ[1] - roofZ[0];
  const roofCenterZ = (roofZ[0] + roofZ[1]) * 0.5;
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(roofW, 0.045, roofLen), paintMat);
  roofCap.position.set(0, roofY, roofCenterZ);
  bodyGroup.add(roofCap);

  const sharkFin = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 4), paintMat);
  sharkFin.scale.set(0.55, 1, 1.8);
  sharkFin.position.set(0, roofY + 0.06, roofZ[0] + 0.22);
  bodyGroup.add(sharkFin);

  // Pickup truck dark cargo bed liner
  if (variant === 'pickup') {
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.08, 1.82), trimMat);
    bed.position.set(0, 1.13, -1.56);
    bodyGroup.add(bed);
  }

  // Side mirrors, door handles, wheel wells & sculpted fender flares
  const wheelWellMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 0.96 });
  for (const s of [-1, 1]) {
    bodyGroup.add(createAeroMirror(s, paintMat, s * (width * 0.46), variant === 'suv' || variant === 'pickup' ? 1.12 : 0.90, variant === 'pickup' ? 0.78 : 0.62));

    // Door handles
    const handleY = variant === 'suv' || variant === 'pickup' ? 0.94 : 0.76;
    const hF = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.034, 0.16), chromeMat);
    hF.position.set(s * (width * 0.49), handleY, -0.02);
    bodyGroup.add(hF);

    if (variant !== 'coupe') {
      const hR = hF.clone();
      hR.position.z = -0.92;
      bodyGroup.add(hR);
    }

    // Center B-pillar divider bar on side glass
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.085), trimMat);
    bPillar.position.set(s * (width * 0.39), roofY - 0.24, roofCenterZ + 0.06);
    bPillar.rotation.z = s * 0.28;
    bodyGroup.add(bPillar);

    for (const wz of [axleF, axleR]) {
      const well = new THREE.Mesh(new THREE.CylinderGeometry(wr + 0.04, wr + 0.04, 0.32, 18), wheelWellMat);
      well.rotation.z = Math.PI / 2;
      well.position.set(s * (width * 0.44), wr + 0.01, wz);
      bodyGroup.add(well);
      bodyGroup.add(createWheelArchFlare(wr + 0.048, 0.042, variant === 'suv' || variant === 'pickup' ? trimMat : paintMat, s, s * (width * 0.51), wr + 0.01, wz));
    }
  }

  // Sculpted Front Grille (with chrome surround frame) & Lower Air Dam
  const gW = variant === 'pickup' ? 1.18 : width * 0.52;
  const gH = variant === 'suv' || variant === 'pickup' ? 0.30 : 0.21;
  const gY = variant === 'suv' || variant === 'pickup' ? 0.72 : 0.53;
  const gZ = length * 0.5 - 0.02;

  const grilleFrame = new THREE.Mesh(new THREE.BoxGeometry(gW + 0.05, gH + 0.04, 0.07), chromeMat);
  grilleFrame.position.set(0, gY, gZ);
  bodyGroup.add(grilleFrame);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(gW, gH, 0.08), grilleMat);
  grille.position.set(0, gY, gZ + 0.01);
  bodyGroup.add(grille);

  const lowerDam = new THREE.Mesh(new THREE.BoxGeometry(width * 0.80, 0.12, 0.10), trimMat);
  lowerDam.position.set(0, variant === 'suv' || variant === 'pickup' ? 0.38 : 0.30, gZ - 0.02);
  bodyGroup.add(lowerDam);

  // Real Multi-Element Projector Headlights & LED Taillights
  const hlGeo = new THREE.BoxGeometry(0.36, variant === 'suv' || variant === 'pickup' ? 0.14 : 0.105, 0.08);
  const tlGeo = new THREE.BoxGeometry(0.42, variant === 'suv' ? 0.14 : 0.115, 0.08);
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(s * (width * 0.33), lampY, gZ - 0.03);
    hl.rotation.y = s * 0.18;
    bodyGroup.add(hl);

    const tl = new THREE.Mesh(tlGeo, brakeLightMat);
    tl.position.set(s * (width * 0.32), tailY, -length * 0.5 + 0.03);
    tl.rotation.y = -s * 0.14;
    bodyGroup.add(tl);

    // Chrome exhaust tip
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.048, 0.18, 10), chromeMat);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(s * 0.48, variant === 'suv' || variant === 'pickup' ? 0.28 : 0.23, -length * 0.5 + 0.04);
    bodyGroup.add(ex);
  }

  // Random Realistic California License Plate on front & rear!
  const pTex = tex.trafficPlates[Math.floor(Math.abs(colorHex) % tex.trafficPlates.length)];
  const pMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.35, metalness: 0.12 });
  const rPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.17), pMat);
  rPlate.rotation.y = Math.PI;
  rPlate.position.set(0, tailY - 0.06, -length * 0.5 - 0.025);
  bodyGroup.add(rPlate);

  // Realistic Alloy Wheels with front steering pivots so stolen traffic cars steer naturally!
  const wheels: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const wx = width * 0.475;
  for (const [x, z, isFront] of [
    [wx, axleF, true],
    [-wx, axleF, true],
    [wx, axleR, false],
    [-wx, axleR, false],
  ] as Array<[number, number, boolean]>) {
    const pivot = new THREE.Group();
    pivot.position.set(x, wr, z);
    const w = createRealisticWheel(wr, 0.25, wheelStyle, 0xb8c0ca, 0x3b3f46);
    pivot.add(w);
    root.add(pivot);
    wheels.push(w);
    if (isFront) frontSteerPivots.push(pivot);
  }

  const displayName =
    variant === 'suv'
      ? 'Luxury SUV'
      : variant === 'coupe'
        ? 'Sports Coupe'
        : variant === 'pickup'
          ? 'Crew Pickup'
          : 'Executive Sedan';

  const basePaintColor = new THREE.Color(colorHex);
  const scorchColor = new THREE.Color(0x16110f);
  const tmpPaintColor = new THREE.Color();

  const applyDamageVisual = (damage: number, sideSign: number, hitFront: boolean) => {
    const d = THREE.MathUtils.clamp(damage, 0, 1);
    // Darken & scuff body paint progressively into charred metal
    tmpPaintColor.copy(basePaintColor).lerp(scorchColor, d * 0.78);
    paintMat.color.copy(tmpPaintColor);
    paintMat.roughness = THREE.MathUtils.lerp(0.18, 0.86, d);
    paintMat.clearcoat = THREE.MathUtils.lerp(1.0, 0.12, d);
    paintMat.envMapIntensity = THREE.MathUtils.lerp(1.75, 0.45, d);

    // Visibly crumple / tilt chassis askew from collision impact!
    bodyGroup.scale.set(1 + d * 0.02, 1 - d * 0.045, 1 - d * 0.085);
    bodyGroup.rotation.z = sideSign * d * 0.095;
    bodyGroup.rotation.x = (hitFront ? 1 : -1) * d * 0.075;
    bodyGroup.position.y = -d * 0.045;

    // Dim/flicker damaged headlights
    if (d > 0.65) {
      headlightMat.emissiveIntensity = d > 0.88 ? 0.08 : 0.9;
      poolMesh.visible = d <= 0.88;
    }
  };

  const setHazardBlink = (on: boolean) => {
    brakeLightMat.emissiveIntensity = on ? 4.6 : 0.12;
    headlightMat.emissiveIntensity = on ? 1.8 : 0.08;
  };

  const setLights = (headlightsOn: boolean, braking: boolean) => {
    headlightMat.emissiveIntensity = headlightsOn ? 2.85 : 0.12;
    poolMesh.visible = headlightsOn;
    brakeLightMat.emissiveIntensity = braking ? 4.8 : headlightsOn ? 0.95 : 0.15;
  };

  return {
    root,
    bodyGroup,
    wheels,
    frontSteerPivots,
    headlightMat,
    brakeLightMat,
    poolMesh,
    width,
    length,
    displayName,
    setBraking: (braking: boolean) => {
      brakeLightMat.emissiveIntensity = braking ? 4.4 : 0.9;
    },
    setLights,
    applyDamageVisual,
    setHazardBlink,
  };
}

// ---------- Michael Knight Third-Person Hero with Wristwatch Comlink ----------

export function createPlayerCharacter(contactShadowTex: THREE.Texture): PlayerRig {
  const root = new THREE.Group();
  root.add(createContactShadowPlane(contactShadowTex, 0.94, 0.94, 0.58));

  const body = new THREE.Group();
  root.add(body);

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.40, metalness: 0.22 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x9b2226, roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x243449, roughness: 0.86 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 0.46, metalness: 0.14 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc08c68, roughness: 0.56 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x241914, roughness: 0.78 });
  const glassesMat = new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 0.06, metalness: 0.92 });
  const watchMat = new THREE.MeshStandardMaterial({
    color: 0xd4a44a,
    emissive: 0xff3b30,
    emissiveIntensity: 0.9,
    metalness: 0.88,
    roughness: 0.18,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.185, 0.28, 6, 14), jacketMat);
  torso.scale.set(1.18, 1.0, 0.72);
  torso.position.y = 1.18;
  torso.castShadow = true;
  body.add(torso);

  // Jacket collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.025, 6, 16, Math.PI * 1.45), jacketMat);
  collar.rotation.x = Math.PI / 2;
  collar.rotation.z = -0.22 * Math.PI;
  collar.position.set(0, 1.43, -0.02);
  body.add(collar);

  const tee = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.36, 10), shirtMat);
  tee.scale.set(1.0, 1.0, 0.7);
  tee.position.set(0, 1.24, 0.08);
  body.add(tee);

  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.18, 12), pantsMat);
  waist.scale.set(1.15, 1, 0.76);
  waist.position.y = 0.88;
  body.add(waist);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.04, 12), bootMat);
  belt.scale.set(1.15, 1, 0.77);
  belt.position.y = 0.95;
  body.add(belt);

  const head = new THREE.Group();
  head.position.set(0, 1.50, 0);
  body.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.070, 0.11, 10), skinMat);
  neck.position.y = 0.02;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), skinMat);
  skull.scale.set(0.92, 1.12, 0.98);
  skull.position.y = 0.17;
  skull.castShadow = true;
  head.add(skull);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.138, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hair.scale.set(0.96, 1.06, 1.08);
  hair.position.set(0, 0.19, -0.018);
  head.add(hair);

  const shades = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.042, 0.045), glassesMat);
  shades.position.set(0, 0.18, 0.112);
  head.add(shades);

  const makeArm = (x: number, withComlink: boolean): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, 1.38, 0);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.42, 5, 10), jacketMat);
    arm.position.y = -0.24;
    arm.castShadow = true;
    g.add(arm);
    if (withComlink) {
      const watch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.048, 0.12), watchMat);
      watch.position.y = -0.42;
      g.add(watch);
    }
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), skinMat);
    hand.position.y = -0.50;
    g.add(hand);
    return g;
  };
  const leftArm = makeArm(0.26, true);
  const rightArm = makeArm(-0.26, false);
  body.add(leftArm, rightArm);

  const makeLeg = (x: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, 0.84, 0);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.58, 5, 10), pantsMat);
    leg.position.y = -0.36;
    leg.castShadow = true;
    g.add(leg);
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.12, 4, 8), bootMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.76, 0.05);
    boot.castShadow = true;
    g.add(boot);
    return g;
  };
  const leftLeg = makeLeg(0.11);
  const rightLeg = makeLeg(-0.11);
  body.add(leftLeg, rightLeg);

  const animate = (
    time: number,
    speed: number,
    isGrounded: boolean,
    action: PlayerActionKind,
    actionProgress: number,
  ) => {
    if (action === 'roll') {
      body.rotation.x = actionProgress * Math.PI * 2;
      body.position.y = Math.sin(actionProgress * Math.PI) * 0.45 - 0.18;
      leftLeg.rotation.x = 1.1;
      rightLeg.rotation.x = 1.1;
      leftArm.rotation.x = -1.2;
      rightArm.rotation.x = -1.2;
      return;
    }

    if (action === 'kick') {
      const k = Math.sin(actionProgress * Math.PI);
      body.rotation.x = -0.18 * k;
      body.position.y = 0.08 * k;
      rightLeg.rotation.x = -1.55 * k;
      leftLeg.rotation.x = 0.25 * k;
      leftArm.rotation.x = -0.65 * k;
      rightArm.rotation.x = 0.55 * k;
      return;
    }

    if (action === 'comlink') {
      const lift = Math.sin(Math.min(1, actionProgress * 2.5) * Math.PI * 0.5);
      leftArm.rotation.x = -1.42 * lift;
      leftArm.rotation.z = -0.45 * lift;
      rightArm.rotation.x = 0.05;
      rightArm.rotation.z = 0;
      head.rotation.x = 0.24 * lift;
      head.rotation.y = 0.22 * lift;
      body.rotation.x *= 0.85;
      body.position.y = 0;
      return;
    }

    if (action === 'knockdown') {
      // Dramatic GTA-style fall backwards onto asphalt & lie flat
      const fall = Math.min(1, actionProgress * 2.8);
      const ease = 1 - (1 - fall) * (1 - fall);
      body.rotation.x = -1.48 * ease;
      body.position.y = THREE.MathUtils.lerp(0, 0.22, ease);
      leftLeg.rotation.x = 0.22 * ease;
      rightLeg.rotation.x = -0.18 * ease;
      leftArm.rotation.x = -0.8 * ease;
      leftArm.rotation.z = 0.65 * ease;
      rightArm.rotation.x = -0.55 * ease;
      rightArm.rotation.z = -0.58 * ease;
      head.rotation.x = 0.22 * ease;
      return;
    }

    if (action === 'getup') {
      const stand = Math.min(1, actionProgress);
      const ease = stand * stand * (3 - 2 * stand);
      body.rotation.x = -1.48 * (1 - ease);
      body.position.y = THREE.MathUtils.lerp(0.22, 0, ease);
      leftLeg.rotation.x = 0.35 * (1 - ease);
      rightLeg.rotation.x = -0.22 * (1 - ease);
      leftArm.rotation.x = -0.6 * (1 - ease);
      leftArm.rotation.z = 0.4 * (1 - ease);
      rightArm.rotation.x = -0.45 * (1 - ease);
      rightArm.rotation.z = -0.4 * (1 - ease);
      head.rotation.x = 0.1 * (1 - ease);
      return;
    }

    if (action === 'wave') {
      const w = Math.sin(actionProgress * Math.PI);
      rightArm.rotation.x = -2.45 * w;
      rightArm.rotation.z = Math.sin(time * 16) * 0.35 * w;
      leftArm.rotation.x = 0;
      leftArm.rotation.z = 0;
      head.rotation.x = 0;
      head.rotation.y = 0;
      body.rotation.x = 0;
      body.position.y = 0;
      return;
    }

    leftArm.rotation.z = 0;
    rightArm.rotation.z = 0;
    head.rotation.x = 0;
    head.rotation.y = 0;

    if (!isGrounded) {
      leftLeg.rotation.x = 0.28;
      rightLeg.rotation.x = -0.32;
      leftArm.rotation.x = -0.52;
      rightArm.rotation.x = 0.34;
      body.position.y = 0;
      body.rotation.x = 0.08;
      return;
    }

    if (speed > 0.35) {
      const freq = speed > 6.2 ? 13.5 : 8.5;
      const amp = Math.min(0.82, speed * 0.092);
      const s = Math.sin(time * freq);
      leftLeg.rotation.x = s * amp;
      rightLeg.rotation.x = -s * amp;
      leftArm.rotation.x = -s * amp * 0.78;
      rightArm.rotation.x = s * amp * 0.78;
      body.position.y = Math.abs(Math.sin(time * freq)) * (speed > 6.2 ? 0.075 : 0.036);
      body.rotation.x = speed > 6.2 ? 0.14 : 0.05;
    } else {
      leftLeg.rotation.x *= 0.82;
      rightLeg.rotation.x *= 0.82;
      leftArm.rotation.x = Math.sin(time * 1.8) * 0.028;
      rightArm.rotation.x = -Math.sin(time * 1.8) * 0.028;
      body.position.y = Math.sin(time * 2.1) * 0.014;
      body.rotation.x *= 0.85;
    }
  };

  return { root, body, leftLeg, rightLeg, leftArm, rightArm, head, animate };
}

export function createMissionBeacon(): { group: THREE.Group; update: (t: number) => void } {
  const group = new THREE.Group();

  const ringGeo = new THREE.RingGeometry(2.75, 3.25, 64);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.05;
  group.add(ring);

  const innerGeo = new THREE.CircleGeometry(2.75, 48);
  innerGeo.rotateX(-Math.PI / 2);
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const inner = new THREE.Mesh(innerGeo, innerMat);
  inner.position.y = 0.04;
  group.add(inner);

  const pillarGeo = new THREE.CylinderGeometry(2.9, 3.15, 22, 32, 1, true);
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.065,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pillar = new THREE.Mesh(pillarGeo, pillarMat);
  pillar.position.y = 11.0;
  group.add(pillar);

  const update = (t: number) => {
    const s = 1 + Math.sin(t * 2.6) * 0.045;
    ring.scale.set(s, s, 1);
    ringMat.opacity = 0.58 + Math.sin(t * 2.6) * 0.18;
    pillarMat.opacity = 0.052 + Math.sin(t * 2.1) * 0.022;
  };

  return { group, update };
}
