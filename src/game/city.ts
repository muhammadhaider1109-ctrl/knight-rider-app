import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  BLOCK_CENTERS,
  BLOCK_SIZE,
  CITY_HALF_EXTENT,
  ROAD_CENTERS,
  ROAD_WIDTH,
  SIDEWALK_HEIGHT,
  SIGNAL_CYCLE,
} from './constants';
import type { BuildingTextureSet, CityTextures } from './textures';
import type { AABB, TrafficPhase, TrafficSignal } from './types';

export interface CityWorld {
  group: THREE.Group;
  buildingColliders: AABB[];
  sidewalkAABBs: AABB[];
  signals: TrafficSignal[];
  sunDirection: THREE.Vector3;
  update: (time: number, dt: number, focusX?: number, focusZ?: number) => void;
  getGroundHeight: (x: number, z: number) => number;
  getSignalAt: (ix: number, iz: number) => TrafficSignal | undefined;
  setReflectionQuality: (stride: number, enablePool: boolean) => void;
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

// True HDR Rayleigh/Mie golden-hour sunset sky dome (drives both visible sky & HDR PMREM cubemap reflections!)
export function createSunsetSkyDome(sunDir: THREE.Vector3, radius = 920): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(radius, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      // Henyey-Greenstein Mie forward-scattering phase function for authentic HDR sun aureole
      float hgPhase(float cosTheta, float g) {
        float g2 = g * g;
        return (1.0 - g2) / max(4.0 * 3.14159265 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5), 0.001);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        vec3 sDir = normalize(uSunDir);
        float h = dir.y;
        float hPos = max(h, 0.0);
        float cosTheta = dot(dir, sDir);
        float sunAmt = max(cosTheta, 0.0);
        float antiSun = max(dot(dir, -sDir), 0.0);

        // 1. Physical HDR Rayleigh sky gradient (deep twilight royal indigo zenith -> violet belt -> fiery molten horizon)
        vec3 zenith = vec3(0.045, 0.085, 0.22);
        vec3 upperTwilight = vec3(0.16, 0.16, 0.34);
        vec3 midRose = vec3(0.54, 0.28, 0.30);
        vec3 horizonGlow = vec3(1.42, 0.62, 0.28);
        vec3 horizonCool = vec3(0.32, 0.26, 0.42);
        vec3 groundBounce = vec3(0.08, 0.055, 0.05);

        vec3 horizonCol = mix(horizonCool, horizonGlow, smoothstep(-0.35, 0.85, cosTheta));
        vec3 col = mix(horizonCol, midRose, smoothstep(0.0, 0.16, hPos));
        col = mix(col, upperTwilight, smoothstep(0.12, 0.38, hPos));
        col = mix(col, zenith, smoothstep(0.30, 0.82, hPos));

        // Fiery thin low-atmosphere sunset belt right along the horizon line
        float belt = exp(-abs(h - 0.015) * 18.0);
        col += vec3(1.25, 0.46, 0.16) * belt * (0.28 + 0.92 * pow(sunAmt, 1.8));

        // Anti-sun cool lavender-blue "Belt of Venus" twilight glow
        col += vec3(0.28, 0.18, 0.32) * antiSun * exp(-abs(h - 0.09) * 11.0) * 0.55;

        // 2. Physical HDR Mie forward scattering around the low sun
        float mieWide = hgPhase(cosTheta, 0.72);
        float mieTight = hgPhase(cosTheta, 0.92);
        col += vec3(1.15, 0.56, 0.22) * mieWide * 0.38 * (0.35 + 0.65 * exp(-hPos * 4.5));
        col += vec3(2.2, 1.25, 0.58) * mieTight * 0.24;

        // 3. Blazing HDR Solar Disc (pushes PMREM reflections, Bloom & screen-space god-rays naturally!)
        float disc = smoothstep(0.9984, 0.99945, cosTheta);
        float corona = pow(sunAmt, 180.0);
        col += vec3(14.5, 9.8, 5.2) * disc;
        col += vec3(3.6, 2.1, 0.92) * corona * 0.85;

        // Subtle atmospheric grounding below horizon
        if (h < 0.0) {
          col = mix(horizonCol * 0.45, groundBounce, smoothstep(0.0, -0.14, h));
        }

        // 4. Subtle upper-sky twilight stars on the dark side opposite the sun
        if (h > 0.18) {
          vec2 sUv = floor(dir.xz / max(h, 0.15) * 135.0);
          float starRand = hash(sUv);
          if (starRand > 0.9965) {
            float twinkle = 0.7 + 0.3 * sin(uTime * 2.4 + starRand * 120.0);
            float starVis = smoothstep(0.18, 0.62, h) * (1.0 - smoothstep(0.2, 0.85, sunAmt));
            col += vec3(0.85, 0.92, 1.15) * starVis * twinkle * 0.9;
          }
        }

        // 5. Dual-layer HDR volumetric sunset clouds (low glowing cumulus + high wispy cirrus)
        if (h > 0.012) {
          float planeT = 1.0 / (h + 0.11);
          // High wispy golden cirrus streaks
          vec2 cirrusUv = dir.xz * planeT * 0.55 + vec2(uTime * 0.0018, 0.0);
          cirrusUv.x *= 1.85;
          float cHigh = fbm(cirrusUv * 1.4);
          float cirrusMask = smoothstep(0.56, 0.82, cHigh) * smoothstep(0.03, 0.16, h) * (1.0 - smoothstep(0.65, 0.95, h));
          vec3 cirrusCol = mix(vec3(0.45, 0.30, 0.38), vec3(2.15, 1.12, 0.58), pow(sunAmt, 1.6) * 0.85 + 0.15);
          col = mix(col, cirrusCol, cirrusMask * 0.42);

          // Low sculpted stratocumulus catching fiery golden underside rims
          vec2 lowUv = dir.xz * planeT * 1.08 + vec2(uTime * 0.0032, 0.12);
          float n = fbm(lowUv);
          float edgeLit = smoothstep(0.46, 0.64, n) - smoothstep(0.64, 0.84, n);
          float mask = smoothstep(0.47, 0.74, n) * smoothstep(0.015, 0.11, h) * (1.0 - smoothstep(0.46, 0.88, h));
          vec3 cloudShadow = vec3(0.16, 0.12, 0.22);
          vec3 cloudMid = vec3(0.82, 0.40, 0.28);
          vec3 cloudRimHDR = vec3(2.85, 1.52, 0.68);
          float lightFac = clamp(pow(sunAmt, 1.7) * 0.88 + smoothstep(0.48, 0.82, n) * 0.22, 0.0, 1.0);
          vec3 cloudCol = mix(cloudShadow, cloudMid, lightFac);
          cloudCol += cloudRimHDR * max(edgeLit, 0.0) * (0.28 + 1.15 * pow(sunAmt, 2.2));
          col = mix(col, cloudCol, mask * 0.72);
        }

        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return mesh;
}

// Scale BoxGeometry UVs to real-world meters so every floor has authentic architectural proportions!
function createRealScaleBox(w: number, h: number, d: number, metersX: number, metersY: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // Face order in BoxGeometry: +X (d×h), -X (d×h), +Y (w×d), -Y (w×d), +Z (w×h), -Z (w×h)
  const faceScales: Array<[number, number]> = [
    [d / metersX, h / metersY],
    [d / metersX, h / metersY],
    [w / metersX, d / metersX],
    [w / metersX, d / metersX],
    [w / metersX, h / metersY],
    [w / metersX, h / metersY],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faceScales[f];
    const base = f * 4;
    for (let k = 0; k < 4; k++) {
      uv.setXY(base + k, uv.getX(base + k) * su, uv.getY(base + k) * sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

// Realistic Los Santos California fan palm tree (curved ringed trunk + feathered drooping fronds!)
function createCaliforniaPalm(
  textures: CityTextures,
  height: number,
  leanX: number,
  leanZ: number,
  trunkMat: THREE.Material,
  frondMat: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(leanX * 0.28, height * 0.36, leanZ * 0.28),
    new THREE.Vector3(leanX * 0.68, height * 0.72, leanZ * 0.68),
    new THREE.Vector3(leanX, height, leanZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 12, 0.22, 7, false);
  // Subtle taper from sturdy base to slender crown
  const pos = trunkGeo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, y / height));
    curve.getPoint(t, center);
    v.fromBufferAttribute(pos, i).sub(center);
    const scale = 1.28 - t * 0.56;
    v.multiplyScalar(scale).add(center);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  g.add(trunk);

  // Crown skirt of arched drooping alpha-cutout feathered palm fronds
  const crown = new THREE.Group();
  crown.position.set(leanX, height, leanZ);
  const frondGeo = new THREE.PlaneGeometry(1.75, 4.6, 1, 5);
  frondGeo.translate(0, 2.3, 0);
  // Natural parabolic droop along frond length
  const fp = frondGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    const fy = fp.getY(i);
    const k = fy / 4.6;
    fp.setZ(i, -k * k * 1.95);
    fp.setY(i, fy - k * k * 0.9);
  }
  frondGeo.computeVertexNormals();

  const frondCount = 10;
  for (let i = 0; i < frondCount; i++) {
    const tier = i < 5 ? 0 : 1;
    const yaw = (i / (frondCount / 2)) * Math.PI * 2 + tier * 0.62;
    const fMesh = new THREE.Mesh(frondGeo, frondMat);
    fMesh.rotation.order = 'YXZ';
    fMesh.rotation.y = yaw;
    fMesh.rotation.x = tier === 0 ? 0.92 : 0.42;
    fMesh.scale.setScalar(tier === 0 ? 1.05 : 0.88);
    fMesh.castShadow = true;
    crown.add(fMesh);
  }
  void textures;
  g.add(crown);
  return g;
}

// Weathered thermoplastic painted road markings & crosswalks (subtle realism!)
function addRoadMarkings(parent: THREE.Group, textures: CityTextures): void {
  const yellowMat = new THREE.MeshStandardMaterial({
    map: textures.roadDashMap,
    color: 0xc29238,
    roughness: 0.72,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const whiteMat = new THREE.MeshStandardMaterial({
    map: textures.crosswalkMap,
    color: 0xbcb7ae,
    roughness: 0.75,
    metalness: 0.04,
    transparent: true,
    opacity: 0.82,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const y = 0.016;
  const yellowMatrices: THREE.Matrix4[] = [];
  const whiteMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const pushRect = (list: THREE.Matrix4[], x: number, z: number, w: number, l: number) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.scale.set(w, l, 1);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };

  const halfBlockSpan = BLOCK_SIZE / 2;
  for (let i = 0; i < ROAD_CENTERS.length; i++) {
    const r = ROAD_CENTERS[i];
    for (let j = 0; j < BLOCK_CENTERS.length; j++) {
      const b = BLOCK_CENTERS[j];
      // Double yellow center dividers
      pushRect(yellowMatrices, b, r - 0.16, BLOCK_SIZE - 1.6, 0.13);
      pushRect(yellowMatrices, b, r + 0.16, BLOCK_SIZE - 1.6, 0.13);
      pushRect(yellowMatrices, r - 0.16, b, 0.13, BLOCK_SIZE - 1.6);
      pushRect(yellowMatrices, r + 0.16, b, 0.13, BLOCK_SIZE - 1.6);

      // Shoulder edge lines
      for (let d = -halfBlockSpan + 4; d <= halfBlockSpan - 4; d += 7.5) {
        pushRect(whiteMatrices, b + d, r - ROAD_WIDTH / 2 + 0.72, 3.0, 0.12);
        pushRect(whiteMatrices, b + d, r + ROAD_WIDTH / 2 - 0.72, 3.0, 0.12);
        pushRect(whiteMatrices, r - ROAD_WIDTH / 2 + 0.72, b + d, 0.12, 3.0);
        pushRect(whiteMatrices, r + ROAD_WIDTH / 2 - 0.72, b + d, 0.12, 3.0);
      }
    }
  }

  // Zebra crosswalks & white stop bars
  const cwOffset = ROAD_WIDTH / 2 + 1.45;
  for (const rx of ROAD_CENTERS) {
    for (const rz of ROAD_CENTERS) {
      for (let s = -6.4; s <= 6.4; s += 1.6) {
        pushRect(whiteMatrices, rx + s, rz - cwOffset, 0.68, 2.2);
        pushRect(whiteMatrices, rx + s, rz + cwOffset, 0.68, 2.2);
        pushRect(whiteMatrices, rx - cwOffset, rz + s, 2.2, 0.68);
        pushRect(whiteMatrices, rx + cwOffset, rz + s, 2.2, 0.68);
      }
      // Stop bars
      pushRect(whiteMatrices, rx - 4.2, rz - cwOffset - 2.0, 7.2, 0.42);
      pushRect(whiteMatrices, rx + 4.2, rz + cwOffset + 2.0, 7.2, 0.42);
      pushRect(whiteMatrices, rx - cwOffset - 2.0, rz + 4.2, 0.42, 7.2);
      pushRect(whiteMatrices, rx + cwOffset + 2.0, rz - 4.2, 0.42, 7.2);
    }
  }

  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const yMesh = new THREE.InstancedMesh(unitPlane, yellowMat, yellowMatrices.length);
  yellowMatrices.forEach((m, idx) => yMesh.setMatrixAt(idx, m));
  yMesh.computeBoundingSphere();
  parent.add(yMesh);

  const wMesh = new THREE.InstancedMesh(unitPlane, whiteMat, whiteMatrices.length);
  whiteMatrices.forEach((m, idx) => wMesh.setMatrixAt(idx, m));
  wMesh.computeBoundingSphere();
  parent.add(wMesh);
}

function createTrafficSignalAt(
  ix: number,
  iz: number,
  rx: number,
  rz: number,
  offset: number,
  poleMat: THREE.Material,
): TrafficSignal {
  const group = new THREE.Group();
  const cornerDist = ROAD_WIDTH / 2 + 1.0;

  const bulbGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const redOn = new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 3.4, roughness: 0.15 });
  const yelOn = new THREE.MeshStandardMaterial({ color: 0xffbd20, emissive: 0xffad18, emissiveIntensity: 3.0, roughness: 0.15 });
  const grnOn = new THREE.MeshStandardMaterial({ color: 0x22e078, emissive: 0x1ed872, emissiveIntensity: 2.8, roughness: 0.15 });
  const offMat = new THREE.MeshStandardMaterial({ color: 0x161618, emissive: 0x000000, roughness: 0.5 });

  const nsBulbs: Array<{ r: THREE.Mesh; y: THREE.Mesh; g: THREE.Mesh }> = [];
  const ewBulbs: Array<{ r: THREE.Mesh; y: THREE.Mesh; g: THREE.Mesh }> = [];

  const makeGantry = (x: number, z: number, rotY: number, list: Array<{ r: THREE.Mesh; y: THREE.Mesh; g: THREE.Mesh }>) => {
    const g = new THREE.Group();
    g.position.set(x, SIDEWALK_HEIGHT, z);
    g.rotation.y = rotY;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.135, 6.2, 8), poleMat);
    pole.position.y = 3.1;
    pole.castShadow = true;
    g.add(pole);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, 5.2, 7), poleMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(0, 5.95, 2.55);
    g.add(arm);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.96, 0.30), poleMat);
    box.position.set(0, 5.65, 4.5);
    g.add(box);

    const rMesh = new THREE.Mesh(bulbGeo, offMat);
    rMesh.position.set(0.14, 5.92, 4.5);
    const yMesh = new THREE.Mesh(bulbGeo, offMat);
    yMesh.position.set(0.14, 5.65, 4.5);
    const gMesh = new THREE.Mesh(bulbGeo, offMat);
    gMesh.position.set(0.14, 5.38, 4.5);
    g.add(rMesh, yMesh, gMesh);

    const rBack = new THREE.Mesh(bulbGeo, offMat);
    rBack.position.set(-0.14, 5.92, 4.5);
    const yBack = new THREE.Mesh(bulbGeo, offMat);
    yBack.position.set(-0.14, 5.65, 4.5);
    const gBack = new THREE.Mesh(bulbGeo, offMat);
    gBack.position.set(-0.14, 5.38, 4.5);
    g.add(rBack, yBack, gBack);

    list.push({ r: rMesh, y: yMesh, g: gMesh }, { r: rBack, y: yBack, g: gBack });
    group.add(g);
  };

  makeGantry(rx + cornerDist, rz - cornerDist, -Math.PI / 2, ewBulbs);
  makeGantry(rx - cornerDist, rz + cornerDist, Math.PI / 2, ewBulbs);
  makeGantry(rx - cornerDist, rz - cornerDist, 0, nsBulbs);
  makeGantry(rx + cornerDist, rz + cornerDist, Math.PI, nsBulbs);

  const updateLights = (phase: TrafficPhase) => {
    const nsColor = phase === 'ns_green' ? 'g' : phase === 'ns_yellow' ? 'y' : 'r';
    const ewColor = phase === 'ew_green' ? 'g' : phase === 'ew_yellow' ? 'y' : 'r';
    for (const b of nsBulbs) {
      b.r.material = nsColor === 'r' ? redOn : offMat;
      b.y.material = nsColor === 'y' ? yelOn : offMat;
      b.g.material = nsColor === 'g' ? grnOn : offMat;
    }
    for (const b of ewBulbs) {
      b.r.material = ewColor === 'r' ? redOn : offMat;
      b.y.material = ewColor === 'y' ? yelOn : offMat;
      b.g.material = ewColor === 'g' ? grnOn : offMat;
    }
  };
  updateLights('ns_green');

  return {
    ix,
    iz,
    x: rx,
    z: rz,
    timer: offset,
    offset,
    phase: 'ns_green',
    updateLights,
    ...({ _group: group } as unknown as Record<string, never>),
  };
}

// Custom linear-HDR planar reflection shader for wet asphalt rain puddles (outputs HDR directly into EffectComposer!)
function createWetPuddleReflectorShader(textures: CityTextures) {
  return {
    name: 'WetPuddleReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tRoughness: { value: textures.asphaltRoughness },
      tNormal: { value: textures.asphaltNormal },
      tNoise: { value: textures.noiseMap },
      uTime: { value: 0 },
      uRepeat: { value: new THREE.Vector2(15, 15) },
      uFogColor: { value: new THREE.Color(0xae694e) },
      uFogDensity: { value: 0.0023 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvProj;
      varying vec2 vTileUv;
      varying vec3 vWorldPos;

      void main() {
        vUvProj = textureMatrix * vec4(position, 1.0);
        vTileUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tRoughness;
      uniform sampler2D tNormal;
      uniform sampler2D tNoise;
      uniform float uTime;
      uniform vec2 uRepeat;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec4 vUvProj;
      varying vec2 vTileUv;
      varying vec3 vWorldPos;

      void main() {
        vec2 rUv = vTileUv * uRepeat;
        float rough = texture2D(tRoughness, rUv).r;
        // Deep puddles become crisp liquid mirrors; damp tire tracks get a subtle sheen
        float puddleMask = smoothstep(0.42, 0.07, rough);
        float dampSheen = smoothstep(0.72, 0.34, rough) * 0.16;
        float mask = clamp(puddleMask + dampSheen, 0.0, 1.0);
        if (mask < 0.015) discard;

        // Animated micro rain-breeze ripple distortion blended with asphalt surface normal
        vec3 nBase = texture2D(tNormal, rUv).rgb * 2.0 - 1.0;
        vec2 nShift1 = vWorldPos.xz * 0.11 + vec2(uTime * 0.035, uTime * 0.022);
        vec2 nShift2 = vWorldPos.xz * 0.19 - vec2(uTime * 0.028, -uTime * 0.018);
        float rip1 = texture2D(tNoise, nShift1).r - 0.5;
        float rip2 = texture2D(tNoise, nShift2).r - 0.5;

        // Inside deep puddles, ripples stay sleek & mirror-flat; rough edges distort slightly more
        float distortAmp = mix(0.022, 0.0045, puddleMask) * max(vUvProj.w, 1.0);
        vec4 projUv = vUvProj;
        projUv.x += (nBase.x * 0.6 + rip1 * 0.32) * distortAmp;
        projUv.y += (nBase.y * 0.6 + rip2 * 0.32) * distortAmp;

        vec3 reflCol = texture2DProj(tDiffuse, projUv).rgb;
        // Clamp extreme single-pixel specular spikes slightly so bloom stays silky
        reflCol = min(reflCol, vec3(3.2));

        // Physical Schlick Fresnel: strong mirror reflection at low driving angles
        vec3 viewVec = cameraPosition - vWorldPos;
        float dist = length(viewVec);
        vec3 V = viewVec / max(dist, 0.001);
        float cosTheta = clamp(V.y, 0.0, 1.0);
        float fresnel = 0.08 + 0.92 * pow(1.0 - cosTheta, 3.2);

        // Soft aerial fog fade so distant puddles blend cleanly into sunset mist
        float fogFactor = exp(-pow(dist * uFogDensity, 2.0));
        float alpha = mask * mix(0.28, 0.78, fresnel) * fogFactor;

        // Output linear HDR (NO tonemapping here — handled once by OutputPass after Bloom!)
        vec3 tinted = mix(reflCol * 0.96, uFogColor, (1.0 - fogFactor) * 0.4);
        gl_FragColor = vec4(tinted * 1.05, alpha);
      }
    `,
  };
}

// Linear-HDR Fresnel reflecting pool shader for Midtown Plaza centerpiece
function createPlazaPoolReflectorShader(textures: CityTextures) {
  return {
    name: 'PlazaPoolReflectorShader',
    uniforms: {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      tNoise: { value: textures.noiseMap },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUvProj;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vUvProj = textureMatrix * vec4(position, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform sampler2D tNoise;
      uniform float uTime;
      varying vec4 vUvProj;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec2 uv1 = vUv * 2.2 + vec2(uTime * 0.04, uTime * 0.025);
        vec2 uv2 = vUv * 3.1 - vec2(uTime * 0.03, uTime * 0.04);
        float w1 = texture2D(tNoise, uv1).r - 0.5;
        float w2 = texture2D(tNoise, uv2).r - 0.5;
        vec4 proj = vUvProj;
        float amp = 0.014 * max(vUvProj.w, 1.0);
        proj.x += (w1 + w2 * 0.6) * amp;
        proj.y += (w2 - w1 * 0.6) * amp;

        vec3 refl = min(texture2DProj(tDiffuse, proj).rgb, vec3(3.0));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = 0.18 + 0.82 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
        vec3 deepWater = vec3(0.018, 0.055, 0.075);
        // Subtle sunlit ripple glint
        float caustic = smoothstep(0.28, 0.48, w1 + w2) * 0.08;
        vec3 col = mix(deepWater, refl * vec3(0.92, 0.97, 1.02), fresnel) + vec3(0.25, 0.20, 0.14) * caustic;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  };
}

// Soft Fresnel volumetric sunset light-shaft shader (never shows hard plane edges!)
function createVolumetricShaftMaterial(noiseTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      tNoise: { value: noiseTex },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0xffb46b) },
      uOpacity: { value: 0.12 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tNoise;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        // Smooth longitudinal & vertical fade
        float xFade = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
        xFade = pow(xFade, 1.35);
        float yFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        // Rays streak softly from left (west sunset) across the avenue canyon
        float streak = 0.65 + 0.35 * sin(vUv.y * 22.0 + vUv.x * 5.0 - uTime * 0.12);
        float n = texture2D(tNoise, vec2(vUv.x * 0.9 - uTime * 0.015, vUv.y * 1.4)).r;

        // Edge-on camera view fade so planes vanish smoothly when orbited sideways
        vec3 V = normalize(cameraPosition - vWorldPos);
        float viewFade = pow(abs(dot(V, normalize(vWorldNormal))), 1.45);
        float distFade = smoothstep(6.0, 26.0, length(cameraPosition - vWorldPos));

        float a = xFade * yFade * streak * (0.55 + 0.65 * n) * viewFade * distFade * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

// Soft additive volumetric haze cone beneath avenue streetlights
function createStreetLampConeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffbd6b) },
      uIntensity: { value: 0.11 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 localPos = vec4(position, 1.0);
        vec3 localNrm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNrm = mat3(instanceMatrix) * localNrm;
        #endif
        vec4 wp = modelMatrix * localPos;
        vNormalW = normalize(mat3(modelMatrix) * localNrm);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        // Vertical attenuation: brightest right under lamp fixture, melting to 0 at asphalt
        float hFade = pow(smoothstep(0.0, 1.0, vUv.y), 2.15) * smoothstep(1.0, 0.90, vUv.y);
        // Soft cylindrical edge falloff so cone reads as real suspended mist, never a solid shell
        float edge = pow(abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.85);
        float alpha = hFade * edge * uIntensity;
        gl_FragColor = vec4(uColor * alpha, alpha);
      }
    `,
  });
}

export function buildCityWorld(textures: CityTextures, isSoftwareGl: boolean): CityWorld {
  const group = new THREE.Group();
  const rand = mulberry32(8472);
  const buildingColliders: AABB[] = [];
  const sidewalkAABBs: AABB[] = [];
  const signals: TrafficSignal[] = [];
  const disposableReflectors: Reflector[] = [];
  const animMaterials: THREE.ShaderMaterial[] = [];

  // Low golden-hour sun positioned ~5 deg above horizon straight down Sunset Blvd (-X)!
  const sunDirection = new THREE.Vector3(-0.994, 0.088, 0.058).normalize();

  // --- HDR Sky Dome ---
  const skyDome = createSunsetSkyDome(sunDirection, 920);
  group.add(skyDome);

  // --- Photorealistic Wet Asphalt Road Surface (with real tangent-space Normal Map & Puddle Roughness!) ---
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: textures.asphaltRoughness,
    color: 0xc2c5cc,
    roughness: 0.88, // puddles drop to ~0.04 -> mirror-like golden sky, tower & red scanner reflections!
    metalness: 0.34,
    envMapIntensity: 2.65,
  });

  const apronSize = CITY_HALF_EXTENT * 2 + 28;
  const roadPlane = new THREE.Mesh(new THREE.PlaneGeometry(apronSize, apronSize), roadMat);
  roadPlane.rotation.x = -Math.PI / 2;
  roadPlane.position.y = 0;
  roadPlane.receiveShadow = true;
  group.add(roadPlane);

  // Real-time Planar Wet-Puddle Reflection Pass (GPU only — 512x288 HDR target with stride throttling for locked 60 FPS!)
  let roadReflector: Reflector | null = null;
  let poolReflectorRef: Reflector | null = null;
  let reflectionStride = 1; // 1 = every frame, 2 = 30Hz reflection refresh while main game stays 60 FPS
  let reflectionFrame = 0;
  let enablePoolReflection = true;

  if (!isSoftwareGl) {
    roadReflector = new Reflector(new THREE.PlaneGeometry(apronSize, apronSize), {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 288,
      color: 0xffffff,
      multisample: 0,
      shader: createWetPuddleReflectorShader(textures),
    });
    const origRoadBeforeRender = roadReflector.onBeforeRender;
    roadReflector.onBeforeRender = function (renderer, scene, camera, geometry, material, groupArg) {
      reflectionFrame++;
      if (reflectionStride > 1 && reflectionFrame % reflectionStride !== 0) return;
      origRoadBeforeRender.call(this, renderer, scene, camera, geometry, material, groupArg);
    };
    const rrMat = roadReflector.material as THREE.ShaderMaterial;
    rrMat.transparent = true;
    rrMat.depthWrite = false;
    rrMat.polygonOffset = true;
    rrMat.polygonOffsetFactor = -1;
    rrMat.polygonOffsetUnits = -1;
    roadReflector.rotation.x = -Math.PI / 2;
    roadReflector.position.y = 0.008;
    roadReflector.renderOrder = 1;
    group.add(roadReflector);
    disposableReflectors.push(roadReflector);
    animMaterials.push(rrMat);
  }

  // Reflective coastal bay water surrounding downtown
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.1,
    metalness: 0.88,
    envMapIntensity: 2.2,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), waterMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.35;
  group.add(sea);

  // Concrete waterfront seawall apron & low dark steel perimeter barrier
  const seawall = new THREE.Mesh(
    new THREE.BoxGeometry(apronSize, 0.8, apronSize),
    new THREE.MeshStandardMaterial({ color: 0x4b4844, roughness: 0.88, metalness: 0.08 }),
  );
  seawall.position.y = -0.45;
  group.add(seawall);

  const railMat = new THREE.MeshStandardMaterial({ color: 0x26292f, roughness: 0.48, metalness: 0.72 });
  const railOffset = CITY_HALF_EXTENT + 1.2;
  const railLong = CITY_HALF_EXTENT * 2 + 2.4;
  for (const [x, z, w, l] of [
    [0, -railOffset, railLong, 0.55],
    [0, railOffset, railLong, 0.55],
    [-railOffset, 0, 0.55, railLong],
    [railOffset, 0, 0.55, railLong],
  ]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.78, l), railMat);
    wall.position.set(x, 0.39, z);
    wall.receiveShadow = true;
    wall.castShadow = true;
    group.add(wall);
  }

  addRoadMarkings(group, textures);

  // --- Shared PBR Materials ---
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    normalMap: textures.sidewalkNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.sidewalkRoughness,
    roughness: 0.92,
    metalness: 0.06,
    envMapIntensity: 1.0,
  });

  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.rooftopMap,
    normalMap: textures.rooftopNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0x3b3835,
    roughness: 0.9,
    metalness: 0.1,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.4, metalness: 0.82 });
  const beaconRedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 0.18, 0.14) });

  const makeFacadeMat = (set: BuildingTextureSet, metalness: number, envIntensity: number, emIntensity: number) =>
    new THREE.MeshStandardMaterial({
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: set.roughnessMap,
      metalnessMap: set.metalnessMap,
      emissiveMap: set.emissiveMap,
      emissive: new THREE.Color(0xffd2a0),
      emissiveIntensity: emIntensity,
      roughness: 0.95, // glass areas drop to ~0.05 in roughnessMap!
      metalness,
      envMapIntensity: envIntensity,
    });

  const glassMats = textures.skyscrapers.map((s) => makeFacadeMat(s, 0.92, 2.55, 1.85));
  const brickMats = textures.bricks.map((b) => makeFacadeMat(b, 0.85, 1.25, 1.48));

  const storefrontMat = new THREE.MeshStandardMaterial({
    map: textures.storefrontMap,
    emissiveMap: textures.storefrontEmissive,
    emissive: new THREE.Color(0xffd39c),
    emissiveIntensity: 1.95,
    roughness: 0.2,
    metalness: 0.52,
    envMapIntensity: 1.75,
  });

  const streetPoleMat = new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.36, metalness: 0.86 });
  const streetLampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d4,
    emissive: 0xffc06a,
    emissiveIntensity: 4.8,
    roughness: 0.1,
  });

  const palmTrunkMat = new THREE.MeshStandardMaterial({
    map: textures.palmBarkMap,
    normalMap: textures.palmBarkNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.94,
    metalness: 0.02,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    map: textures.palmFrondMap,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.04,
  });

  const lampPositions: Array<{ x: number; z: number; rotY: number }> = [];
  const bollardPositions: Array<{ x: number; z: number }> = [];
  const hvacTransforms: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number }> = [];
  const benchTransforms: Array<{ x: number; z: number; rotY: number }> = [];
  const binTransforms: Array<{ x: number; z: number }> = [];
  const hydrantTransforms: Array<{ x: number; z: number; rotY: number }> = [];
  const planterTransforms: Array<{ x: number; z: number; scale: number }> = [];
  const manholeTransforms: Array<{ x: number; z: number }> = [];

  // Realistic multi-tier building builder with exact real-world meter UV scaling & storefront ground floor!
  const addBuilding = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    isSkyscraper: boolean,
    styleIdx: number,
  ) => {
    const bGroup = new THREE.Group();
    const baseY = SIDEWALK_HEIGHT;
    const set = isSkyscraper
      ? textures.skyscrapers[styleIdx % textures.skyscrapers.length]
      : textures.bricks[styleIdx % textures.bricks.length];
    const mat = isSkyscraper
      ? glassMats[styleIdx % glassMats.length]
      : brickMats[styleIdx % brickMats.length];

    // Real-scale UV mapped main shaft
    const bodyGeo = createRealScaleBox(w, h, d, set.metersPerTileX, set.metersPerTileY);
    const body = new THREE.Mesh(bodyGeo, mat);
    body.position.set(cx, baseY + h * 0.5, cz);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // Street-level commercial storefront band + dark architectural awning overhang
    const sfH = 4.2;
    const sfGeo = createRealScaleBox(w + 0.24, sfH, d + 0.24, 18, sfH);
    const storefront = new THREE.Mesh(sfGeo, storefrontMat);
    storefront.position.set(cx, baseY + sfH * 0.5, cz);
    storefront.receiveShadow = true;
    bGroup.add(storefront);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.24, d + 1.4), darkMetalMat);
    canopy.position.set(cx, baseY + sfH + 0.12, cz);
    canopy.castShadow = true;
    bGroup.add(canopy);

    // Recessed parapet roof cap
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, 0.9, d + 0.36), roofMat);
    parapet.position.set(cx, baseY + h + 0.45, cz);
    bGroup.add(parapet);

    let topY = baseY + h + 0.9;

    // Skyscraper stepped setback crown + subtle rooftop mechanical units & spires
    if (isSkyscraper && h > 42) {
      const cw = w * 0.66;
      const cd = d * 0.66;
      const ch = 10 + rand() * 16;
      const crownGeo = createRealScaleBox(cw, ch, cd, set.metersPerTileX, set.metersPerTileY);
      const crown = new THREE.Mesh(crownGeo, mat);
      crown.position.set(cx, topY + ch * 0.5, cz);
      crown.castShadow = true;
      bGroup.add(crown);
      topY += ch;

      // Subtle architectural roof trim light
      if (rand() < 0.6) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.2, 0.28, cd + 0.2), streetLampGlowMat);
        trim.position.set(cx, topY - 0.3, cz);
        bGroup.add(trim);
      }

      const penthouse = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.42, 3.6, cd * 0.42), roofMat);
      penthouse.position.set(cx, topY + 1.8, cz);
      bGroup.add(penthouse);

      if (h > 62) {
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.32, 18, 6), darkMetalMat);
        spire.position.set(cx, topY + 12.2, cz);
        bGroup.add(spire);
        const avLight = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), beaconRedMat);
        avLight.position.set(cx, topY + 21.3, cz);
        bGroup.add(avLight);
      }
    } else {
      // Populate instanced rooftop HVAC units & vents across low/mid-rise roofs
      const unitCount = rand() < 0.55 ? 2 : 1;
      for (let u = 0; u < unitCount; u++) {
        hvacTransforms.push({
          x: cx + (rand() - 0.5) * w * 0.42,
          y: topY,
          z: cz + (rand() - 0.5) * d * 0.42,
          sx: 1.5 + rand() * Math.min(w * 0.16, 2.2),
          sy: 1.0 + rand() * 1.1,
          sz: 1.3 + rand() * Math.min(d * 0.16, 2.0),
          rotY: rand() < 0.5 ? 0 : Math.PI / 2,
        });
      }
    }

    group.add(bGroup);

    buildingColliders.push({
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      height: h + 1,
    });
  };

  // --- Build 5×5 Playable Downtown Blocks ---
  for (let bx = 0; bx < BLOCK_CENTERS.length; bx++) {
    for (let bz = 0; bz < BLOCK_CENTERS.length; bz++) {
      const cx = BLOCK_CENTERS[bx];
      const cz = BLOCK_CENTERS[bz];

      const sw = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_SIZE, SIDEWALK_HEIGHT, BLOCK_SIZE), sidewalkMat);
      sw.position.set(cx, SIDEWALK_HEIGHT * 0.5, cz);
      sw.receiveShadow = true;
      group.add(sw);

      sidewalkAABBs.push({
        minX: cx - BLOCK_SIZE * 0.5,
        maxX: cx + BLOCK_SIZE * 0.5,
        minZ: cz - BLOCK_SIZE * 0.5,
        maxZ: cz + BLOCK_SIZE * 0.5,
        height: SIDEWALK_HEIGHT,
        isSidewalk: true,
      });

      const edge = BLOCK_SIZE * 0.5 - 1.1;
      lampPositions.push(
        { x: cx - 10, z: cz - edge, rotY: 0 },
        { x: cx + 10, z: cz + edge, rotY: Math.PI },
        { x: cx - edge, z: cz + 10, rotY: Math.PI / 2 },
        { x: cx + edge, z: cz - 10, rotY: -Math.PI / 2 },
      );

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          bollardPositions.push({ x: cx + sx * (edge - 0.35), z: cz + sz * (edge - 0.35) });
        }
      }

      // Procedural sidewalk street furniture & greenery planters
      benchTransforms.push(
        { x: cx - 3.5, z: cz - edge + 0.55, rotY: 0 },
        { x: cx + 3.5, z: cz + edge - 0.55, rotY: Math.PI },
      );
      binTransforms.push(
        { x: cx - 6.2, z: cz - edge + 0.45 },
        { x: cx + 6.2, z: cz + edge - 0.45 },
      );
      if (rand() < 0.78) {
        hydrantTransforms.push({ x: cx + edge - 0.65, z: cz - 14.2, rotY: rand() * Math.PI * 2 });
      }
      if (rand() < 0.85) {
        planterTransforms.push(
          { x: cx - 14.2, z: cz + edge - 0.9, scale: 0.85 + rand() * 0.35 },
          { x: cx + 14.2, z: cz - edge + 0.9, scale: 0.85 + rand() * 0.35 },
        );
      }

      // Iconic Midtown Open Plaza (0, 0) framed by tall California fan palms & real-time reflecting pool
      if (bx === 2 && bz === 2) {
        const plazaTile = new THREE.Mesh(
          new THREE.PlaneGeometry(BLOCK_SIZE - 4.4, BLOCK_SIZE - 4.4),
          new THREE.MeshStandardMaterial({
            map: textures.plazaMap,
            normalMap: textures.plazaNormal,
            normalScale: new THREE.Vector2(0.85, 0.85),
            roughnessMap: textures.plazaRoughness,
            roughness: 0.92,
            metalness: 0.14,
            envMapIntensity: 1.45,
          }),
        );
        plazaTile.rotation.x = -Math.PI / 2;
        plazaTile.position.set(cx, SIDEWALK_HEIGHT + 0.012, cz);
        plazaTile.receiveShadow = true;
        group.add(plazaTile);

        // Minimalist dark granite reflecting pool + bronze architectural sculpture
        const basin = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.62, 11.4), darkMetalMat);
        basin.position.set(cx, SIDEWALK_HEIGHT + 0.31, cz);
        basin.castShadow = true;
        basin.receiveShadow = true;
        group.add(basin);

        if (!isSoftwareGl) {
          const poolReflector = new Reflector(new THREE.PlaneGeometry(10.2, 10.2), {
            clipBias: 0.003,
            textureWidth: 256,
            textureHeight: 256,
            color: 0xffffff,
            multisample: 0,
            shader: createPlazaPoolReflectorShader(textures),
          });
          const origPoolBeforeRender = poolReflector.onBeforeRender;
          poolReflector.onBeforeRender = function (renderer, scene, camera, geometry, material, groupArg) {
            if (!enablePoolReflection) return;
            // Skip re-rendering the entire scene when player is far from Midtown Plaza!
            const dx = camera.position.x - cx;
            const dz = camera.position.z - cz;
            if (dx * dx + dz * dz > 78 * 78) return;
            if (reflectionStride > 1 && reflectionFrame % reflectionStride !== 0) return;
            origPoolBeforeRender.call(this, renderer, scene, camera, geometry, material, groupArg);
          };
          poolReflector.rotation.x = -Math.PI / 2;
          poolReflector.position.set(cx, SIDEWALK_HEIGHT + 0.635, cz);
          group.add(poolReflector);
          poolReflectorRef = poolReflector;
          disposableReflectors.push(poolReflector);
          animMaterials.push(poolReflector.material as THREE.ShaderMaterial);
        } else {
          const water = new THREE.Mesh(
            new THREE.PlaneGeometry(10.2, 10.2),
            new THREE.MeshStandardMaterial({
              color: 0x112430,
              roughness: 0.04,
              metalness: 0.92,
              envMapIntensity: 2.3,
            }),
          );
          water.rotation.x = -Math.PI / 2;
          water.position.set(cx, SIDEWALK_HEIGHT + 0.635, cz);
          group.add(water);
        }

        const archMat = new THREE.MeshPhysicalMaterial({
          color: 0x8f6b38,
          metalness: 0.94,
          roughness: 0.18,
          clearcoat: 0.8,
        });
        const ringArch = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.28, 12, 36), archMat);
        ringArch.position.set(cx, SIDEWALK_HEIGHT + 3.1, cz);
        ringArch.castShadow = true;
        group.add(ringArch);

        buildingColliders.push({
          minX: cx - 5.8,
          maxX: cx + 5.8,
          minZ: cz - 5.8,
          maxZ: cz + 5.8,
          height: 1.5,
        });

        // Tall Los Santos plaza palms framing the reflecting pool
        for (const sx of [-14.2, 14.2]) {
          for (const sz of [-14.2, 14.2]) {
            const p = createCaliforniaPalm(
              textures,
              11.5 + rand() * 3.5,
              (rand() - 0.5) * 1.6,
              (rand() - 0.5) * 1.6,
              palmTrunkMat,
              palmFrondMat,
            );
            p.position.set(cx + sx, SIDEWALK_HEIGHT, cz + sz);
            group.add(p);
          }
        }
        continue;
      }

      // Iconic sidewalk California fan palms along Sunset Blvd & avenues!
      const isSunsetEdge = bz === 1 || bz === 2;
      if (isSunsetEdge || rand() < 0.72) {
        const palmA = createCaliforniaPalm(
          textures,
          10.5 + rand() * 4.5,
          (rand() - 0.5) * 1.5,
          (rand() - 0.5) * 1.5,
          palmTrunkMat,
          palmFrondMat,
        );
        palmA.position.set(cx - 18.2, SIDEWALK_HEIGHT, cz - 18.2);
        group.add(palmA);

        const palmB = createCaliforniaPalm(
          textures,
          11.2 + rand() * 4.2,
          (rand() - 0.5) * 1.5,
          (rand() - 0.5) * 1.5,
          palmTrunkMat,
          palmFrondMat,
        );
        palmB.position.set(cx + 18.2, SIDEWALK_HEIGHT, cz + 18.2);
        group.add(palmB);
      }

      // Downtown tower distribution
      const distFromCenter = Math.hypot(bx - 2, bz - 2);
      const isCoreTower = distFromCenter <= 1.6;

      if (isCoreTower && rand() < 0.72) {
        const w = 24 + rand() * 6.5;
        const d = 24 + rand() * 6.5;
        const h = 48 + rand() * 48;
        addBuilding(cx, cz, w, d, h, true, Math.floor(rand() * 3));
      } else {
        const splitX = rand() < 0.5;
        const gap = 3.2;
        if (splitX) {
          const w1 = 14 + rand() * 3;
          const w2 = 31 - w1 - gap;
          addBuilding(cx - 15.5 + w1 * 0.5, cz, w1, 28 + rand() * 4, 24 + rand() * 28, rand() < 0.58, Math.floor(rand() * 3));
          addBuilding(cx + 15.5 - w2 * 0.5, cz, w2, 26 + rand() * 5, 18 + rand() * 22, rand() < 0.4, Math.floor(rand() * 3));
        } else {
          const d1 = 14 + rand() * 3;
          const d2 = 31 - d1 - gap;
          addBuilding(cx, cz - 15.5 + d1 * 0.5, 28 + rand() * 4, d1, 22 + rand() * 34, rand() < 0.52, Math.floor(rand() * 3));
          addBuilding(cx, cz + 15.5 - d2 * 0.5, 26 + rand() * 5, d2, 16 + rand() * 24, rand() < 0.35, Math.floor(rand() * 3));
        }
      }
    }
  }

  // --- Instanced Distant Horizon Skyline Silhouette Ring (towers + glowing rooftop strips) ---
  const distantSpecs: Array<{ x: number; z: number; w: number; d: number; h: number; shade: number }> = [];
  for (let i = 0; i < 64; i++) {
    const angle = (i / 64) * Math.PI * 2;
    if (Math.cos(angle) < -0.88 && Math.abs(Math.sin(angle)) < 0.38) continue;
    const dist = 212 + rand() * 118;
    distantSpecs.push({
      x: Math.cos(angle) * dist,
      z: Math.sin(angle) * dist,
      w: 16 + rand() * 24,
      d: 16 + rand() * 24,
      h: 32 + rand() * 96,
      shade: 0.72 + rand() * 0.55,
    });
  }
  const distantMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.42,
  });
  const distantIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), distantMat, distantSpecs.length);
  const distantTrimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.35, 0.75) });
  const distantTrimIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), distantTrimMat, distantSpecs.length);
  const dummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  distantSpecs.forEach((ds, i) => {
    dummy.position.set(ds.x, ds.h * 0.5 - 0.5, ds.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(ds.w, ds.h, ds.d);
    dummy.updateMatrix();
    distantIM.setMatrixAt(i, dummy.matrix);
    tintColor.setRGB(0.11 * ds.shade, 0.11 * ds.shade, 0.15 * ds.shade);
    distantIM.setColorAt(i, tintColor);

    dummy.position.set(ds.x, ds.h - 1.1, ds.z);
    dummy.scale.set(ds.w + 0.35, 0.85, ds.d + 0.35);
    dummy.updateMatrix();
    distantTrimIM.setMatrixAt(i, dummy.matrix);
  });
  distantIM.computeBoundingSphere();
  distantTrimIM.computeBoundingSphere();
  if (distantIM.instanceColor) distantIM.instanceColor.needsUpdate = true;
  group.add(distantIM, distantTrimIM);

  // --- Instanced Streetlamps + Volumetric Sodium Haze Cones ---
  const poleGeo = new THREE.CylinderGeometry(0.075, 0.115, 7.2, 8);
  const armGeo = new THREE.BoxGeometry(0.085, 0.085, 2.35);
  const lampHeadGeo = new THREE.BoxGeometry(0.28, 0.09, 0.76);
  const coneGeo = new THREE.ConeGeometry(3.45, 7.1, 16, 1, true);
  coneGeo.translate(0, -3.55, 0);
  const lampConeMat = createStreetLampConeMaterial();

  const poleIM = new THREE.InstancedMesh(poleGeo, streetPoleMat, lampPositions.length);
  const armIM = new THREE.InstancedMesh(armGeo, streetPoleMat, lampPositions.length);
  const headIM = new THREE.InstancedMesh(lampHeadGeo, streetLampGlowMat, lampPositions.length);
  const conePositions: Array<{ x: number; z: number }> = [];

  lampPositions.forEach((lp, i) => {
    dummy.position.set(lp.x, SIDEWALK_HEIGHT + 3.6, lp.z);
    dummy.rotation.set(0, lp.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleIM.setMatrixAt(i, dummy.matrix);

    const dx = Math.sin(lp.rotY) * 1.1;
    const dz = Math.cos(lp.rotY) * 1.1;
    dummy.position.set(lp.x - dx, SIDEWALK_HEIGHT + 7.12, lp.z - dz);
    dummy.updateMatrix();
    armIM.setMatrixAt(i, dummy.matrix);

    const hx = lp.x - dx * 1.85;
    const hz = lp.z - dz * 1.85;
    dummy.position.set(hx, SIDEWALK_HEIGHT + 7.04, hz);
    dummy.updateMatrix();
    headIM.setMatrixAt(i, dummy.matrix);

    // Volumetric mist cones along central golden avenues for rich cinematic haze depth
    if (Math.abs(hz) < 110 && Math.abs(hx) < 130 && i % 2 === 0) {
      conePositions.push({ x: hx, z: hz });
    }
  });
  poleIM.computeBoundingSphere();
  armIM.computeBoundingSphere();
  headIM.computeBoundingSphere();
  group.add(poleIM, armIM, headIM);

  if (conePositions.length > 0) {
    const coneIM = new THREE.InstancedMesh(coneGeo, lampConeMat, conePositions.length);
    conePositions.forEach((cp, i) => {
      dummy.position.set(cp.x, SIDEWALK_HEIGHT + 7.02, cp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      coneIM.setMatrixAt(i, dummy.matrix);
    });
    coneIM.computeBoundingSphere();
    group.add(coneIM);
  }

  // Subtle warm streetlight spill pools along Sunset Blvd & Golden Row (GPU only)
  if (!isSoftwareGl) {
    for (const px of [-93, -31, 31, 93]) {
      const pl = new THREE.PointLight(0xffb466, 38, 46, 1.65);
      pl.position.set(px, 7.2, -31);
      group.add(pl);
    }
  }

  // --- Instanced Corner Steel Bollards ---
  const bollardGeo = new THREE.CylinderGeometry(0.095, 0.115, 0.82, 8);
  const bollardIM = new THREE.InstancedMesh(bollardGeo, darkMetalMat, bollardPositions.length);
  bollardPositions.forEach((bp, i) => {
    dummy.position.set(bp.x, SIDEWALK_HEIGHT + 0.41, bp.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardIM.setMatrixAt(i, dummy.matrix);
  });
  bollardIM.computeBoundingSphere();
  group.add(bollardIM);

  // --- Instanced Rooftop HVAC Units ---
  if (hvacTransforms.length > 0) {
    const hvacGeo = new THREE.BoxGeometry(1, 1, 1);
    const hvacMat = new THREE.MeshStandardMaterial({ color: 0x3b3f46, roughness: 0.62, metalness: 0.55 });
    const hvacIM = new THREE.InstancedMesh(hvacGeo, hvacMat, hvacTransforms.length);
    hvacTransforms.forEach((h, i) => {
      dummy.position.set(h.x, h.y + h.sy * 0.5, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(h.sx, h.sy, h.sz);
      dummy.updateMatrix();
      hvacIM.setMatrixAt(i, dummy.matrix);
    });
    hvacIM.computeBoundingSphere();
    group.add(hvacIM);
  }

  // --- Instanced Street Benches (seat + backrest slats) ---
  if (benchTransforms.length > 0) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c402c, roughness: 0.78, metalness: 0.08 });
    const benchSeatGeo = new THREE.BoxGeometry(1.9, 0.08, 0.52);
    const benchBackGeo = new THREE.BoxGeometry(1.9, 0.42, 0.07);
    const benchLegGeo = new THREE.BoxGeometry(1.75, 0.42, 0.44);
    const seatIM = new THREE.InstancedMesh(benchSeatGeo, woodMat, benchTransforms.length);
    const backIM = new THREE.InstancedMesh(benchBackGeo, woodMat, benchTransforms.length);
    const legIM = new THREE.InstancedMesh(benchLegGeo, darkMetalMat, benchTransforms.length);
    benchTransforms.forEach((b, i) => {
      dummy.rotation.set(0, b.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(b.x, SIDEWALK_HEIGHT + 0.44, b.z);
      dummy.updateMatrix();
      seatIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x + Math.sin(b.rotY) * 0.22, SIDEWALK_HEIGHT + 0.68, b.z + Math.cos(b.rotY) * 0.22);
      dummy.updateMatrix();
      backIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, SIDEWALK_HEIGHT + 0.21, b.z);
      dummy.scale.set(0.88, 1, 0.85);
      dummy.updateMatrix();
      legIM.setMatrixAt(i, dummy.matrix);
    });
    seatIM.computeBoundingSphere();
    backIM.computeBoundingSphere();
    legIM.computeBoundingSphere();
    group.add(seatIM, backIM, legIM);
  }

  // --- Instanced Trash Bins ---
  if (binTransforms.length > 0) {
    const binGeo = new THREE.CylinderGeometry(0.24, 0.22, 0.86, 10);
    const binIM = new THREE.InstancedMesh(binGeo, darkMetalMat, binTransforms.length);
    binTransforms.forEach((b, i) => {
      dummy.position.set(b.x, SIDEWALK_HEIGHT + 0.43, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      binIM.setMatrixAt(i, dummy.matrix);
    });
    binIM.computeBoundingSphere();
    group.add(binIM);
  }

  // --- Instanced Oxide-Red Fire Hydrants ---
  if (hydrantTransforms.length > 0) {
    const hydMat = new THREE.MeshStandardMaterial({ color: 0x8f2c24, roughness: 0.42, metalness: 0.38 });
    const hydGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.68, 8);
    const hydIM = new THREE.InstancedMesh(hydGeo, hydMat, hydrantTransforms.length);
    hydrantTransforms.forEach((h, i) => {
      dummy.position.set(h.x, SIDEWALK_HEIGHT + 0.34, h.z);
      dummy.rotation.set(0, h.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hydIM.setMatrixAt(i, dummy.matrix);
    });
    hydIM.computeBoundingSphere();
    group.add(hydIM);
  }

  // --- Instanced Sidewalk Planters & Tinted Boxwood Shrubs ---
  if (planterTransforms.length > 0) {
    const curbGeo = new THREE.BoxGeometry(1.6, 0.42, 1.6);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x4b4844, roughness: 0.88, metalness: 0.05 });
    const shrubGeo = new THREE.IcosahedronGeometry(0.68, 1);
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 });
    const curbIM = new THREE.InstancedMesh(curbGeo, curbMat, planterTransforms.length);
    const shrubIM = new THREE.InstancedMesh(shrubGeo, shrubMat, planterTransforms.length);
    planterTransforms.forEach((p, i) => {
      dummy.position.set(p.x, SIDEWALK_HEIGHT + 0.21, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(p.scale, 1, p.scale);
      dummy.updateMatrix();
      curbIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, SIDEWALK_HEIGHT + 0.72 * p.scale, p.z);
      dummy.rotation.set(rand() * 0.4, rand() * Math.PI, rand() * 0.4);
      dummy.scale.set(p.scale * 1.05, p.scale * 0.76, p.scale * 1.05);
      dummy.updateMatrix();
      shrubIM.setMatrixAt(i, dummy.matrix);
      const gTint = 0.78 + rand() * 0.34;
      tintColor.setRGB(0.18 * gTint, 0.29 * gTint, 0.14 * gTint);
      shrubIM.setColorAt(i, tintColor);
    });
    curbIM.computeBoundingSphere();
    shrubIM.computeBoundingSphere();
    if (shrubIM.instanceColor) shrubIM.instanceColor.needsUpdate = true;
    group.add(curbIM, shrubIM);
  }

  // --- Instanced Cast-Iron Road Manhole Covers ---
  for (const rx of ROAD_CENTERS) {
    for (const rz of ROAD_CENTERS) {
      manholeTransforms.push({ x: rx + (rand() - 0.5) * 6, z: rz + (rand() - 0.5) * 6 });
    }
    for (let k = -110; k <= 110; k += 44) {
      manholeTransforms.push({ x: rx + 2.4, z: k + (rand() - 0.5) * 8 });
    }
  }
  const mhGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.015, 14);
  const mhMat = new THREE.MeshStandardMaterial({
    color: 0x2a2b2f,
    roughness: 0.42,
    metalness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mhIM = new THREE.InstancedMesh(mhGeo, mhMat, manholeTransforms.length);
  manholeTransforms.forEach((m, i) => {
    dummy.position.set(m.x, 0.014, m.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mhIM.setMatrixAt(i, dummy.matrix);
  });
  mhIM.computeBoundingSphere();
  group.add(mhIM);

  // --- Traffic Signals at Core Intersections ---
  const signalMap = new Map<string, TrafficSignal>();
  for (let ix = 1; ix <= 4; ix++) {
    for (let iz = 1; iz <= 4; iz++) {
      const sig = createTrafficSignalAt(ix, iz, ROAD_CENTERS[ix], ROAD_CENTERS[iz], ((ix + iz) % 2) * (SIGNAL_CYCLE.total * 0.5), streetPoleMat);
      group.add((sig as unknown as { _group: THREE.Group })._group);
      signals.push(sig);
      signalMap.set(`${ix}_${iz}`, sig);
    }
  }

  // --- Volumetric Animated FBM Sunset God-Ray Shafts ---
  const shaftMat = createVolumetricShaftMaterial(textures.noiseMap);
  animMaterials.push(shaftMat);
  const shaftGeo = new THREE.PlaneGeometry(78, 30);
  for (const [sx, sy, sz, ry] of [
    [-46, 15, -31, 0.22],
    [12, 19, -31, 0.14],
    [-16, 17, 31, 0.18],
    [-72, 18, 31, 0.24],
    [-25, 17, -93, 0.16],
    [28, 16, 93, 0.15],
  ]) {
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    shaft.position.set(sx, sy, sz);
    shaft.rotation.set(0.08, ry, -0.18);
    group.add(shaft);
  }

  // --- Subtle Drifting Sunset Dust Haze ---
  const dustCount = 240;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (rand() - 0.5) * 260;
    dustPositions[i * 3 + 1] = 1.5 + rand() * 30;
    dustPositions[i * 3 + 2] = (rand() - 0.5) * 260;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustPoints = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0xffd6a6,
      size: 0.52,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  group.add(dustPoints);

  const getGroundHeight = (x: number, z: number): number => {
    for (let i = 0; i < sidewalkAABBs.length; i++) {
      const b = sidewalkAABBs[i];
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        return SIDEWALK_HEIGHT;
      }
    }
    return 0;
  };

  const getSignalAt = (ix: number, iz: number) => signalMap.get(`${ix}_${iz}`);

  const update = (time: number, dt: number, focusX = 0, focusZ = 0) => {
    (skyDome.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    // Keep sky dome centered on camera/player focus so edges never clip near world boundary!
    skyDome.position.set(focusX, 0, focusZ);
    for (let i = 0; i < animMaterials.length; i++) {
      if (animMaterials[i].uniforms.uTime) {
        animMaterials[i].uniforms.uTime.value = time;
      }
    }
    dustPoints.position.x = Math.sin(time * 0.08) * 5;
    dustPoints.position.y = Math.cos(time * 0.11) * 1.1;

    for (let i = 0; i < signals.length; i++) {
      const s = signals[i];
      s.timer = (s.timer + dt) % SIGNAL_CYCLE.total;
      let nextPhase: TrafficPhase = 'ns_green';
      if (s.timer < SIGNAL_CYCLE.green) nextPhase = 'ns_green';
      else if (s.timer < SIGNAL_CYCLE.green + SIGNAL_CYCLE.yellow) nextPhase = 'ns_yellow';
      else if (s.timer < SIGNAL_CYCLE.green * 2 + SIGNAL_CYCLE.yellow) nextPhase = 'ew_green';
      else nextPhase = 'ew_yellow';

      if (nextPhase !== s.phase) {
        s.phase = nextPhase;
        s.updateLights(nextPhase);
      }
    }
  };

  const setReflectionQuality = (stride: number, enablePool: boolean) => {
    reflectionStride = Math.max(1, Math.min(3, stride));
    enablePoolReflection = enablePool;
    void poolReflectorRef;
  };

  const dispose = () => {
    for (let i = 0; i < disposableReflectors.length; i++) {
      disposableReflectors[i].dispose();
    }
  };

  return {
    group,
    buildingColliders,
    sidewalkAABBs,
    signals,
    sunDirection,
    update,
    getGroundHeight,
    getSignalAt,
    setReflectionQuality,
    dispose,
  };
}
