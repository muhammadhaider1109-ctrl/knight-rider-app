import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';
import {
  CAR_PHYSICS,
  CAR_SPAWN,
  CORE_MISSIONS,
  FREE_ROAM_CHECKPOINTS,
  PLAYER_PHYSICS,
  ROAD_CENTERS,
  WORLD_PLAY_LIMIT,
  getDistrictName,
  getNearestStreetName,
} from './constants';
import { CityAudioEngine } from './audio';
import { buildCityWorld, createSunsetSkyDome, type CityWorld } from './city';
import { createCityTextures, type CityTextures } from './textures';
import { createMissionBeacon, createPlayerCharacter, createSportsCar, type PlayerRig, type SportsCarRig } from './models';
import { TrafficSystem, type TrafficAgent } from './traffic';
import type { AABB, GameMode, HudSnapshot, MissionDef, PlayerActionKind, PlayerControlMode, ScanResult } from './types';

// Cinema-grade post-process: Screen-space volumetric sun rays + anamorphic glare + Kodak halation + micro-sharpen + 3-way color grade
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uSunScreenPos: { value: new THREE.Vector2(0.15, 0.58) },
    uSunVisibility: { value: 0.0 },
    uTurboGlow: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisibility;
    uniform float uTurboGlow;
    varying vec2 vUv;

    float getLuma(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));

      // 1. Subtle adaptive optical chromatic aberration (increases slightly during Turbo Boost!)
      float caAmount = 0.0038 + uTurboGlow * 0.0055;
      vec2 offset = centered * r2 * caAmount;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + offset).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - offset).b;

      // 2. Crisp micro-sharpen (unsharp mask) for razor-sharp wet asphalt, mullions & car bodywork
      vec3 blur = (
        texture2D(tDiffuse, vUv + vec2(texel.x, 0.0)).rgb +
        texture2D(tDiffuse, vUv - vec2(texel.x, 0.0)).rgb +
        texture2D(tDiffuse, vUv + vec2(0.0, texel.y)).rgb +
        texture2D(tDiffuse, vUv - vec2(0.0, texel.y)).rgb
      ) * 0.25;
      col = max(vec3(0.0), col + (col - blur) * 0.22);

      // 3. Screen-Space Volumetric Crepuscular God-Rays (8 jittered dithered taps = smoother & 2x faster!)
      if (uSunVisibility > 0.01) {
        float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec2 delta = (vUv - uSunScreenPos) * (1.0 / 8.0) * 0.88;
        vec2 rayUv = vUv - delta * dither;
        float decay = 1.0;
        vec3 rays = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          rayUv -= delta;
          vec3 s = texture2D(tDiffuse, clamp(rayUv, vec2(0.0), vec2(1.0))).rgb;
          float sl = getLuma(s);
          float brightMask = smoothstep(0.62, 1.42, sl);
          rays += s * brightMask * decay * 0.105;
          decay *= 0.90;
        }
        float sunDist = length((vUv - uSunScreenPos) * vec2(uResolution.x / max(uResolution.y, 1.0), 1.0));
        float radialFade = exp(-sunDist * 1.15);
        col += rays * vec3(1.06, 0.80, 0.56) * uSunVisibility * (0.45 + 0.85 * radialFade);
      }

      // 4. Anamorphic horizontal streak hint (4 fast wide symmetric taps)
      vec3 streak = vec3(0.0);
      vec2 sOff1 = vec2(texel.x * 16.0, 0.0);
      vec2 sOff2 = vec2(texel.x * 32.0, 0.0);
      vec3 sc1 = texture2D(tDiffuse, clamp(vUv + sOff1, vec2(0.0), vec2(1.0))).rgb;
      vec3 sc2 = texture2D(tDiffuse, clamp(vUv - sOff1, vec2(0.0), vec2(1.0))).rgb;
      vec3 sc3 = texture2D(tDiffuse, clamp(vUv + sOff2, vec2(0.0), vec2(1.0))).rgb;
      vec3 sc4 = texture2D(tDiffuse, clamp(vUv - sOff2, vec2(0.0), vec2(1.0))).rgb;
      streak += sc1 * max(getLuma(sc1) - 1.15, 0.0) * 0.65;
      streak += sc2 * max(getLuma(sc2) - 1.15, 0.0) * 0.65;
      streak += sc3 * max(getLuma(sc3) - 1.15, 0.0) * 0.35;
      streak += sc4 * max(getLuma(sc4) - 1.15, 0.0) * 0.35;
      col += streak * vec3(1.05, 0.82, 0.72) * 0.032;

      // 5. Warm Kodak Vision3 optical halation around bright sunlit borders & red LEDs
      vec3 hSample = (
        texture2D(tDiffuse, clamp(vUv + vec2(texel.x * 4.0, texel.y * 2.0), vec2(0.0), vec2(1.0))).rgb +
        texture2D(tDiffuse, clamp(vUv - vec2(texel.x * 4.0, texel.y * 2.0), vec2(0.0), vec2(1.0))).rgb
      ) * 0.5;
      float halMask = smoothstep(0.95, 2.2, getLuma(hSample));
      col += vec3(1.0, 0.36, 0.16) * halMask * 0.045;

      // 6. 3-Way Film Color Wheels (Lift / Gamma / Gain) — deep cool slate shadows, warm golden highlights
      float luma = getLuma(col);
      vec3 liftTint = vec3(0.965, 0.985, 1.035);
      vec3 midTint = vec3(1.01, 0.995, 0.99);
      vec3 gainTint = vec3(1.075, 0.995, 0.91);
      vec3 shadowGain = mix(liftTint, midTint, smoothstep(0.0, 0.42, luma));
      vec3 wheel = mix(shadowGain, gainTint, smoothstep(0.35, 1.05, luma));
      col *= wheel;

      // Subtle cool deep shadow lift (crisp teal-indigo contrast in shaded street canyons)
      col += vec3(0.004, 0.007, 0.014) * (1.0 - smoothstep(0.0, 0.25, luma));

      // 7. Smart Vibrance (enhances golden sky & K.I.T.T. red scanner without turning concrete cartoonish!)
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float sat = maxC - minC;
      float vibranceAmt = 0.16 * (1.0 - clamp(sat * 1.4, 0.0, 1.0));
      col = mix(vec3(getLuma(col)), col, 1.0 + vibranceAmt - 0.06);

      // 8. Gentle S-curve contrast that preserves full HDR peaks > 1.0 for ACES OutputPass
      col = max(col, vec3(0.0));
      vec3 c01 = clamp(col, 0.0, 1.0);
      vec3 sCurve = c01 * c01 * (3.0 - 2.0 * c01);
      col = mix(col, col + (sCurve - c01), 0.34);

      // 9. Smooth cinema optical vignette
      float vig = 1.0 - smoothstep(0.26, 0.84, r2);
      col *= mix(0.74, 1.0, vig);

      // 10. Subtle organic 35mm film grain (prevents dark sky banding!)
      float grain = (fract(sin(dot(vUv * 980.0 + uTime * 41.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.014;
      col += grain;

      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }
  `,
};

// Pre-allocated helpers to eliminate per-frame GC allocations
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _sunWorldPos = new THREE.Vector3();
const _sunProj = new THREE.Vector3();
const _camFwd = new THREE.Vector3();

interface SmokeParticle {
  mesh: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  growScale: number;
  maxOpacity: number;
}

interface SparkParticle {
  mesh: THREE.Sprite;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
}

interface SkidMark {
  mesh: THREE.Mesh;
  active: boolean;
}

function detectSoftwareWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export class SolsticeGameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly gradePass: ShaderPass | null = null;
  private readonly textures: CityTextures;
  private readonly city: CityWorld;
  private readonly car: SportsCarRig;
  private readonly player: PlayerRig;
  private readonly traffic: TrafficSystem;
  private readonly audio = new CityAudioEngine();
  private readonly beacon: { group: THREE.Group; update: (t: number) => void };
  private readonly sunLight: THREE.DirectionalLight;
  private readonly isSoftwareGl: boolean;

  private readonly clock = new THREE.Clock();
  private frameId = 0;
  private isDisposed = false;
  private elapsed = 0;
  private hudEmitAccum = 0;
  private onHudUpdate: (snap: HudSnapshot) => void;

  // Automatic 60 FPS adaptive quality governor state (GPU only)
  private avgFrameMs = 16.6;
  private perfSampleTimer = 0;
  private perfTier = 0; // 0 = Full Cinema, 1 = Balanced 60, 2 = High-Speed 60
  private lastCamFov = 56;

  // Game state
  private gameMode: GameMode = 'title';
  private controlMode: PlayerControlMode = 'driving';
  private headlightsOn = true;
  private webglError: string | null = null;

  // Car physics state
  private carX = CAR_SPAWN.x;
  private carY = 0;
  private carZ = CAR_SPAWN.z;
  private carVy = 0;
  private carAirborne = false;
  private carHeading = CAR_SPAWN.heading;
  private carVx = 0;
  private carVz = 0;
  private carYawVel = 0;
  private steerAngle = 0;
  private lastGroundY = 0;

  // K.I.T.T. parked coordinates (preserved when Michael steals another traffic car!)
  private kittX = CAR_SPAWN.x;
  private kittY = 0;
  private kittZ = CAR_SPAWN.z;
  private kittHeading = CAR_SPAWN.heading;
  private drivenTraffic: TrafficAgent | null = null;

  // K.I.T.T. special systems
  private turboCharge = 1.0;
  private turboActiveTimer = 0;
  private skiMode = false;
  private skiRoll = 0;
  private spmMode = false;
  private scanMode = false;
  private lastScanTargetKey = '';
  private scanPingCooldown = 0;
  private laserActiveTimer = 0;
  private laserCharge = 1.0;
  private kittDamage = 0;
  private kittSummoning = false;
  private kittTalkIdx = 0;

  // Smart road-graph K.I.T.T. summon navigation state
  private summonPath: Array<{ x: number; z: number }> = [];
  private summonLastX = 0;
  private summonLastZ = 0;
  private summonStuckTimer = 0;
  private summonRecoverTimer = 0;
  private summonRecoverDir = 1;
  private summonPathTimer = 0;

  // Suspension spring-damper state
  private suspHeave = 0;
  private suspHeaveVel = 0;
  private suspPitch = 0;
  private suspRoll = 0;
  private camShake = 0;

  // Drift & score state
  private isDrifting = false;
  private driftScore = 0;
  private driftCombo = 0;
  private driftFadeTimer = 0;
  private smokePool: SmokeParticle[] = [];
  private smokeIdx = 0;
  private smokeEmitAccum = 0;
  private sparkPool: SparkParticle[] = [];
  private sparkIdx = 0;
  private skidPool: SkidMark[] = [];
  private skidIdx = 0;
  private skidEmitAccum = 0;
  private skidMat: THREE.MeshBasicMaterial;
  private skidGeo: THREE.PlaneGeometry;

  // On-foot player physics & action / knockdown state
  private playerX = CAR_SPAWN.x;
  private playerY = 0;
  private playerZ = CAR_SPAWN.z;
  private playerVy = 0;
  private playerHeading = CAR_SPAWN.heading;
  private playerSpeed = 0;
  private playerGrounded = true;
  private stamina = 1.0;
  private playerAction: PlayerActionKind = 'none';
  private playerActionTimer = 0;
  private playerActionDuration = 0.5;
  private playerKnockedDown = false;
  private knockVx = 0;
  private knockVz = 0;
  private knockCooldown = 0;
  private knockFlash = 0;

  // Smooth third-person orbit camera state
  private camYaw = CAR_SPAWN.heading;
  private camPitch = 0.24;
  private camDist = 9.5;
  private isDragging = false;
  private cameraPointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private manualOrbitIdle = 10;

  // Input state (keyboard + multi-touch virtual controls)
  private keys = new Set<string>();
  private virtualKeys = new Set<string>();
  private virtualJoyActive = false;
  private virtualJoyX = 0;
  private virtualJoyY = 0;
  private lastCollisionAudioTime = 0;

  // Mission state
  private missionIndex = 0;
  private missionCompletedCount = 0;
  private currentMission: MissionDef = CORE_MISSIONS[0];
  private missionFlashText: string | null = null;
  private missionFlashTimer = 0;

  // Bound event listeners
  private readonly onResize: () => void;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private readonly onKeyUp: (e: KeyboardEvent) => void;
  private readonly onPointerDown: (e: PointerEvent) => void;
  private readonly onPointerMove: (e: PointerEvent) => void;
  private readonly onPointerUp: (e: PointerEvent) => void;
  private readonly onWheel: (e: WheelEvent) => void;
  private readonly onContextLost: (e: Event) => void;
  private readonly onContextRestored: () => void;

  constructor(private readonly container: HTMLDivElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    // --- Renderer Setup (modern ACES filmic golden-hour pipeline) ---
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // --- Scene & Atmospheric Sunset Haze (warm amber-rose dusk matched to HDR horizon belt) ---
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xb56d4e);
    this.scene.fog = new THREE.FogExp2(0xae694e, 0.0023);

    // --- Camera ---
    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.4, 1500);

    // --- Procedural PBR Textures ---
    this.textures = createCityTextures(this.renderer);

    // --- Build City Metropolis ---
    this.city = buildCityWorld(this.textures, this.isSoftwareGl);
    this.scene.add(this.city.group);

    // --- Real HDR PMREM Reflection Cubemap baked directly from our HDR Sunset Sky Dome! ---
    const envScene = new THREE.Scene();
    const envSky = createSunsetSkyDome(this.city.sunDirection, 80);
    envScene.add(envSky);
    // Low dark horizon city silhouette ring kept BELOW the 5 deg sun so cars & towers reflect the blazing HDR sun!
    const cityBandGeo = new THREE.CylinderGeometry(58, 58, 5, 24, 1, true);
    const cityBandMat = new THREE.MeshBasicMaterial({ color: 0x16141b, side: THREE.BackSide });
    const cityBand = new THREE.Mesh(cityBandGeo, cityBandMat);
    cityBand.position.y = -1.1;
    envScene.add(cityBand);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.022).texture;
    pmrem.dispose();
    envSky.geometry.dispose();
    (envSky.material as THREE.Material).dispose();
    cityBandGeo.dispose();
    cityBandMat.dispose();

    // --- Low Golden-Hour 3-Point Lighting Rig (blazing low amber sun vs deep cool twilight fill) ---
    const hemi = new THREE.HemisphereLight(0x6e8ed0, 0x3b2218, 0.92);
    this.scene.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xff9e54, 3.65);
    sunLight.position.copy(this.city.sunDirection).multiplyScalar(190);
    sunLight.castShadow = !this.isSoftwareGl;
    if (!this.isSoftwareGl) {
      sunLight.shadow.mapSize.set(1536, 1536);
      sunLight.shadow.camera.near = 15;
      sunLight.shadow.camera.far = 420;
      const d = 56;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.bias = -0.00042;
      sunLight.shadow.normalBias = 0.025;
    }
    this.scene.add(sunLight);
    this.scene.add(sunLight.target);
    this.sunLight = sunLight;

    // Cool slate twilight fill from opposite sky
    const fillLight = new THREE.DirectionalLight(0x4c69a8, 0.78);
    fillLight.position.set(120, 65, -45);
    this.scene.add(fillLight);

    // Optical Lens Flare on low sunset sun (GPU devices)
    if (!this.isSoftwareGl) {
      const flare = new Lensflare();
      flare.addElement(new LensflareElement(this.textures.flareMain, 380, 0, new THREE.Color(0xffcfa0)));
      flare.addElement(new LensflareElement(this.textures.flareGhost, 105, 0.28, new THREE.Color(0xffaa68)));
      flare.addElement(new LensflareElement(this.textures.flareGhost, 75, 0.56, new THREE.Color(0xffd2a6)));
      flare.addElement(new LensflareElement(this.textures.flareGhost, 130, 0.85, new THREE.Color(0xe88a5a)));
      sunLight.add(flare);
    }

    // --- Hero Sports Car ---
    this.car = createSportsCar(this.textures.contactShadow, this.textures.grilleMap, this.isSoftwareGl);
    this.car.root.position.set(this.carX, this.carY, this.carZ);
    this.car.root.rotation.y = this.carHeading;
    this.car.setLights(this.headlightsOn, false);
    this.scene.add(this.car.root);

    // --- On-Foot Player Character ---
    this.player = createPlayerCharacter(this.textures.contactShadow);
    this.player.root.visible = false;
    this.scene.add(this.player.root);

    // --- AI Traffic System ---
    this.traffic = new TrafficSystem(this.city, this.textures.contactShadow, this.textures.grilleMap);
    this.scene.add(this.traffic.group);

    // --- Mission Waypoint Beacon ---
    this.beacon = createMissionBeacon();
    this.scene.add(this.beacon.group);
    this.syncBeaconPosition();

    // --- Drift, Damage & Fire Smoke Puff Sprite Pool ---
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.textures.smokePuff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xe6d8cc,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.smokePool.push({
        mesh: sprite,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 0.65,
        growScale: 2.15,
        maxOpacity: 0.42,
      });
    }

    // --- High-Energy Metallic Sparks Pool (Collisions & Laser Strikes!) ---
    for (let i = 0; i < 48; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: this.textures.flareMain,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        color: 0xffb84a,
      });
      const sSprite = new THREE.Sprite(sMat);
      sSprite.visible = false;
      this.scene.add(sSprite);
      this.sparkPool.push({ mesh: sSprite, life: 0, maxLife: 0.4, vx: 0, vy: 0, vz: 0 });
    }

    // --- Tire Skid Mark Decal Pool ---
    this.skidGeo = new THREE.PlaneGeometry(0.32, 0.72);
    this.skidGeo.rotateX(-Math.PI / 2);
    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x0c0d10,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(this.skidGeo, this.skidMat);
      m.visible = false;
      this.scene.add(m);
      this.skidPool.push({ mesh: m, active: false });
    }

    // --- Post-Processing: Tuned Emissive HDR Bloom + Cinematic God-Ray Color Grading (GPU only) ---
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.floor(width / 2), Math.floor(height / 2)),
        0.48,
        0.62,
        0.78,
      );
      composer.addPass(bloomPass);
      const gradePass = new ShaderPass(CinematicGradeShader);
      gradePass.uniforms.uResolution.value.set(width, height);
      composer.addPass(gradePass);
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.bloomPass = bloomPass;
      this.gradePass = gradePass;
      this.renderer.compile(this.scene, this.camera);
    }

    // --- Event Listeners ---
    this.onResize = () => {
      const w = Math.max(this.container.clientWidth, 320);
      const h = Math.max(this.container.clientHeight, 240);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this.composer) {
        this.composer.setSize(w, h);
      }
      if (this.bloomPass) {
        this.bloomPass.resolution.set(Math.floor(w / 2), Math.floor(h / 2));
      }
      if (this.gradePass) {
        this.gradePass.uniforms.uResolution.value.set(w, h);
      }
    };

    this.onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      this.audio.unlock();
      const firstPress = !this.keys.has(code);
      this.keys.add(code);

      if (this.gameMode === 'playing' && firstPress) {
        if (code === 'KeyF') this.toggleEnterExitCar();
        if (code === 'KeyL') this.toggleHeadlights();
        if (code === 'KeyM') this.toggleMute();
        if (code === 'KeyV') this.talkToKitt();
        if (code === 'KeyZ') this.toggleScanMode();
        if (this.controlMode === 'driving') {
          if (code === 'KeyR') this.resetCarOnRoad();
          if (code === 'KeyQ') this.toggleSkiMode();
          if (code === 'KeyX') this.triggerLaser();
          if (code === 'KeyP') this.toggleSpmMode();
          if (code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyB') this.triggerTurboBoost();
        } else {
          if (code === 'KeyK') this.summonKitt();
          if (code === 'KeyC') this.triggerPlayerAction('roll');
          if (code === 'KeyE') this.triggerPlayerAction('kick');
          if (code === 'KeyG') this.triggerPlayerAction('wave');
        }
      }
    };

    this.onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    this.onPointerDown = (e: PointerEvent) => {
      if (this.gameMode !== 'playing') return;
      if (this.cameraPointerId !== null) return;
      this.audio.unlock();
      this.isDragging = true;
      this.cameraPointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    };

    this.onPointerMove = (e: PointerEvent) => {
      if (this.gameMode !== 'playing') return;
      let dx = 0;
      let dy = 0;
      if (document.pointerLockElement === this.renderer.domElement) {
        dx = e.movementX;
        dy = e.movementY;
      } else if (this.isDragging && e.pointerId === this.cameraPointerId) {
        dx = e.clientX - this.lastPointerX;
        dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      } else {
        return;
      }
      this.camYaw -= dx * 0.0046;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0034, 0.08, 0.85);
      this.manualOrbitIdle = 0;
    };

    this.onPointerUp = (e: PointerEvent) => {
      if (this.cameraPointerId === null || e.pointerId === this.cameraPointerId) {
        this.isDragging = false;
        this.cameraPointerId = null;
      }
    };

    this.onWheel = (e: WheelEvent) => {
      if (this.gameMode !== 'playing') return;
      this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.008, 5.5, 16.5);
    };

    this.onContextLost = (e: Event) => {
      e.preventDefault();
      this.webglError = 'Graphics context paused. Reload to restore rendering.';
      this.emitHud();
    };

    this.onContextRestored = () => {
      this.webglError = null;
      this.emitHud();
    };

    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.clock.start();
    this.emitHud();
    this.tick();
  }

  public startGame(): void {
    this.audio.unlock();
    this.audio.playDoorThud();
    this.gameMode = 'playing';
    this.camYaw = this.carHeading + Math.PI;
    this.camPitch = 0.23;
    this.camDist = 9.5;
    this.manualOrbitIdle = 5;
    this.audio.speakKitt('Hello, Michael. Systems are online and ready for patrol.', 'intro', 30);
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
    if (this.drivenTraffic) {
      this.drivenTraffic.rig.setLights(this.headlightsOn, false);
    } else {
      this.car.setLights(this.headlightsOn, false);
    }
    this.emitHud();
  }

  private isInputDown(code: string): boolean {
    return this.keys.has(code) || this.virtualKeys.has(code);
  }

  public setVirtualInput(code: string, active: boolean): void {
    if (active) {
      this.audio.unlock();
      this.virtualKeys.add(code);
    } else {
      this.virtualKeys.delete(code);
    }
  }

  public setVirtualJoystick(x: number, y: number, active: boolean): void {
    if (active) {
      this.audio.unlock();
      this.virtualJoyActive = true;
      this.virtualJoyX = THREE.MathUtils.clamp(x, -1, 1);
      this.virtualJoyY = THREE.MathUtils.clamp(y, -1, 1);
    } else {
      this.virtualJoyActive = false;
      this.virtualJoyX = 0;
      this.virtualJoyY = 0;
    }
  }

  public clearVirtualInputs(): void {
    this.virtualKeys.clear();
    this.virtualJoyActive = false;
    this.virtualJoyX = 0;
    this.virtualJoyY = 0;
  }

  public triggerJump(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'on_foot' || this.playerKnockedDown) return;
    this.audio.unlock();
    if (this.playerGrounded) {
      this.playerVy = PLAYER_PHYSICS.jumpSpeed;
      this.playerGrounded = false;
    }
  }

  private findNearestEnterableCar(): { kind: 'kitt' } | { kind: 'traffic'; agent: TrafficAgent } | null {
    const maxDist = PLAYER_PHYSICS.carInteractDist + 0.9;
    let bestDist = maxDist;
    let best: { kind: 'kitt' } | { kind: 'traffic'; agent: TrafficAgent } | null = null;

    const kDist = Math.hypot(this.playerX - this.kittX, this.playerZ - this.kittZ);
    if (kDist <= bestDist) {
      bestDist = kDist;
      best = { kind: 'kitt' };
    }

    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i];
      if (a.state === 'player') continue;
      const d = Math.hypot(this.playerX - a.x, this.playerZ - a.z);
      if (d < bestDist) {
        bestDist = d;
        best = { kind: 'traffic', agent: a };
      }
    }
    return best;
  }

  public toggleEnterExitCar(): void {
    if (this.playerKnockedDown) return;

    if (this.controlMode === 'driving') {
      const speed = Math.hypot(this.carVx, this.carVz);
      if (speed > 14) {
        this.missionFlashText = 'Slow down to exit';
        this.missionFlashTimer = 1.4;
        return;
      }
      // Step out on driver's left side
      const leftX = Math.cos(this.carHeading);
      const leftZ = -Math.sin(this.carHeading);
      let ex = this.carX + leftX * 2.25;
      let ez = this.carZ + leftZ * 2.25;

      // Fallback to passenger side if driver side hits a wall
      if (this.collidesWithBuildings(ex, ez, PLAYER_PHYSICS.radius)) {
        ex = this.carX - leftX * 2.25;
        ez = this.carZ - leftZ * 2.25;
      }

      if (this.drivenTraffic) {
        // Park the stolen car right where Michael stepped out
        const agent = this.drivenTraffic;
        agent.x = this.carX;
        agent.z = this.carZ;
        agent.heading = this.carHeading;
        agent.speed = 0;
        agent.state = 'parked';
        agent.braking = false;
        agent.rig.root.position.set(agent.x, 0, agent.z);
        agent.rig.root.rotation.y = agent.heading;
        agent.rig.setLights(this.headlightsOn, false);
        this.drivenTraffic = null;

        // Restore carX/carZ to K.I.T.T.'s parked location so summon/minimap track K.I.T.T.!
        this.carX = this.kittX;
        this.carY = this.kittY;
        this.carZ = this.kittZ;
        this.carHeading = this.kittHeading;
        this.carVx = 0;
        this.carVz = 0;
        this.carYawVel = 0;
      } else {
        this.kittX = this.carX;
        this.kittY = this.carY;
        this.kittZ = this.carZ;
        this.kittHeading = this.carHeading;
        this.carVx *= 0.25;
        this.carVz *= 0.25;
        this.audio.speakKitt('I will wait right here. Call me on your comlink if you need me.', 'exit', 5);
      }

      this.playerX = ex;
      this.playerZ = ez;
      this.playerY = this.city.getGroundHeight(ex, ez);
      this.playerHeading = this.carHeading;
      this.playerVy = 0;
      this.playerGrounded = true;

      this.controlMode = 'on_foot';
      this.skiMode = false;
      this.kittSummoning = false;
      this.playerAction = 'none';
      this.playerActionTimer = 0;
      this.player.root.visible = true;
      this.player.root.position.set(this.playerX, this.playerY, this.playerZ);
      this.player.root.rotation.y = this.playerHeading;
      this.camDist = 6.2;
      this.camPitch = 0.22;
      this.audio.playDoorThud();
      this.emitHud();
    } else {
      const target = this.findNearestEnterableCar();
      if (!target) return;

      if (target.kind === 'kitt') {
        this.drivenTraffic = null;
        this.carX = this.kittX;
        this.carY = this.kittY;
        this.carZ = this.kittZ;
        this.carHeading = this.kittHeading;
        this.carVx = 0;
        this.carVz = 0;
        this.carYawVel = 0;
        this.controlMode = 'driving';
        this.kittSummoning = false;
        this.playerAction = 'none';
        this.playerActionTimer = 0;
        this.player.root.visible = false;
        this.camYaw = this.carHeading + Math.PI;
        this.camDist = 9.5;
        this.manualOrbitIdle = 5;
        this.audio.playDoorThud();
        this.audio.speakKitt('Welcome back, Michael. Where to?', 'enter', 5);
        this.emitHud();
      } else {
        // GTA-style carjacking of ANY traffic vehicle!
        const agent = target.agent;
        this.kittX = this.carX;
        this.kittY = this.carY;
        this.kittZ = this.carZ;
        this.kittHeading = this.carHeading;
        this.kittSummoning = false;
        this.skiMode = false;
        this.turboActiveTimer = 0;

        agent.state = 'player';
        agent.speed = 0;
        agent.bumpVx = 0;
        agent.bumpVz = 0;
        this.drivenTraffic = agent;
        this.carX = agent.x;
        this.carY = this.city.getGroundHeight(agent.x, agent.z);
        this.carZ = agent.z;
        this.carHeading = agent.heading;
        this.carVx = 0;
        this.carVz = 0;
        this.carYawVel = 0;
        this.steerAngle = 0;

        this.controlMode = 'driving';
        this.playerAction = 'none';
        this.playerActionTimer = 0;
        this.player.root.visible = false;
        this.camYaw = this.carHeading + Math.PI;
        this.camDist = 9.5;
        this.manualOrbitIdle = 5;
        this.audio.playDoorThud();
        this.missionFlashText = `Hijacked ${agent.rig.displayName}`;
        this.missionFlashTimer = 2.0;
        this.audio.speakKitt(
          `Borrowing a ${agent.rig.displayName}, Michael? I will not take it personally.`,
          'hijack',
          6,
        );
        this.emitHud();
      }
    }
  }

  public triggerTurboBoost(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'driving' || this.drivenTraffic) return;
    if (this.turboCharge < 0.35 || this.turboActiveTimer > 0.2) {
      if (this.turboCharge < 0.35) {
        this.audio.speakKitt('Turbo Boost turbines are still recharging, Michael.', 'turbo_low', 4);
      }
      return;
    }

    this.audio.unlock();
    this.turboCharge = Math.max(0, this.turboCharge - 0.55);
    this.turboActiveTimer = 1.15;
    this.skiMode = false;

    // Launch K.I.T.T. forward and airborne
    const fx = Math.sin(this.carHeading);
    const fz = Math.cos(this.carHeading);
    const currentFwd = this.carVx * fx + this.carVz * fz;
    const targetFwd = Math.min(68, Math.max(currentFwd + 26, 36));
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);
    const lat = (this.carVx * rx + this.carVz * rz) * 0.4;
    this.carVx = fx * targetFwd + rx * lat;
    this.carVz = fz * targetFwd + rz * lat;
    if (!this.carAirborne) {
      this.carVy = 12.2;
      this.carAirborne = true;
    } else {
      this.carVy = Math.max(this.carVy, 8.5);
    }

    this.camShake = 0.48;
    this.audio.playTurboBoostBlast();
    const lines = ['Engaging Turbo Boost.', 'Hold on, Michael!', 'Turbo Boost activated.'];
    this.audio.speakKitt(lines[Math.floor(Math.random() * lines.length)], 'turbo', 2.5);

    // Burst exhaust smoke puffs
    for (let i = 0; i < 6; i++) {
      this.spawnSmoke(
        this.carX - fx * 2.4 + (Math.random() - 0.5) * 1.1,
        this.carY + 0.35 + Math.random() * 0.3,
        this.carZ - fz * 2.4 + (Math.random() - 0.5) * 1.1,
      );
    }
    this.emitHud();
  }

  public toggleSkiMode(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'driving' || this.drivenTraffic) return;
    this.audio.unlock();
    this.skiMode = !this.skiMode;
    this.audio.speakKitt(
      this.skiMode ? 'Activating Ski Mode. Balancing on two wheels.' : 'Disengaging Ski Mode. Returning to four wheels.',
      'ski',
      1.6,
    );
    this.emitHud();
  }

  public toggleSpmMode(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'driving' || this.drivenTraffic) return;
    this.audio.unlock();
    this.spmMode = !this.spmMode;
    this.audio.playSpmEngage(this.spmMode);
    this.audio.speakKitt(
      this.spmMode ? 'Engaging Super Pursuit Mode. Hold on, Michael.' : 'Disengaging Super Pursuit Mode. Returning to cruise.',
      'spm',
      1.6,
    );
    this.emitHud();
  }

  public toggleScanMode(): void {
    if (this.gameMode !== 'playing') return;
    this.audio.unlock();
    this.scanMode = !this.scanMode;
    this.lastScanTargetKey = '';
    this.scanPingCooldown = 0;

    if (this.scanMode) {
      this.audio.playScannerWhoosh();
      if (this.controlMode === 'on_foot' && !this.playerKnockedDown) {
        this.playerAction = 'comlink';
        this.playerActionTimer = 0.72;
      }
      const { result, targetKey } = this.evaluateScan();
      this.lastScanTargetKey = targetKey;
      if (result.targetName) {
        this.audio.playScanLockPing();
        this.scanPingCooldown = 2.0;
        const statusPhrase =
          result.targetStatus === 'DISABLED'
            ? 'vehicle is disabled'
            : result.targetStatus === 'DAMAGED'
              ? `chassis integrity at ${result.targetIntegrity} percent`
              : 'all systems nominal';
        this.audio.speakKitt(
          `Scanner engaged. Detecting ${result.targetName}, ${result.targetDistance} meters away. ${statusPhrase}.`,
          'scan_on',
          1.4,
        );
      } else {
        this.audio.speakKitt(
          'Scanner engaged. No vehicles detected within 65 meters.',
          'scan_on',
          1.4,
        );
      }
    } else {
      this.audio.speakKitt('Scanner standing by.', 'scan_off', 1.2);
    }
    this.emitHud();
  }

  private evaluateScan(): { result: ScanResult; targetKey: string } {
    if (!this.scanMode) {
      return {
        result: {
          active: false,
          targetName: null,
          targetDistance: 0,
          targetSpeedKmh: 0,
          targetIntegrity: 100,
          targetStatus: 'CLEAR',
          nearbyCount: 0,
          wreckedNearby: 0,
        },
        targetKey: '',
      };
    }

    const originX = this.controlMode === 'driving' ? this.carX : this.playerX;
    const originZ = this.controlMode === 'driving' ? this.carZ : this.playerZ;
    const heading = this.controlMode === 'driving' ? this.carHeading : this.playerHeading;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const maxRange = 65;

    let nearbyCount = 0;
    let wreckedNearby = 0;
    let bestScore = Infinity;
    let bestAgent: TrafficAgent | null = null;
    let bestIdx = -1;
    let bestDist = 0;

    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i];
      if (a.state === 'player') continue;
      const dx = a.x - originX;
      const dz = a.z - originZ;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange || dist < 0.5) continue;

      nearbyCount++;
      if (a.state === 'wrecked') wreckedNearby++;

      const dot = (dx * fx + dz * fz) / dist;
      // Favor vehicles within the forward scan cone while still catching close flanks
      const weight = dot > 0.25 ? 0.52 + (1 - dot) * 0.45 : 1.45;
      const score = dist * weight;
      if (score < bestScore) {
        bestScore = score;
        bestAgent = a;
        bestIdx = i;
        bestDist = dist;
      }
    }

    if (!bestAgent) {
      return {
        result: {
          active: true,
          targetName: null,
          targetDistance: 0,
          targetSpeedKmh: 0,
          targetIntegrity: 100,
          targetStatus: 'CLEAR',
          nearbyCount,
          wreckedNearby,
        },
        targetKey: '',
      };
    }

    const integrity = Math.max(0, Math.min(100, Math.round((1 - bestAgent.damage) * 100)));
    const status: ScanResult['targetStatus'] =
      bestAgent.state === 'wrecked' ? 'DISABLED' : bestAgent.damage > 0.15 ? 'DAMAGED' : 'NOMINAL';
    const speedKmh =
      bestAgent.state === 'wrecked' || bestAgent.state === 'parked'
        ? 0
        : Math.round(Math.max(0, Math.hypot(bestAgent.speed * Math.sin(bestAgent.heading) + bestAgent.bumpVx, bestAgent.speed * Math.cos(bestAgent.heading) + bestAgent.bumpVz)) * 3.6);

    return {
      result: {
        active: true,
        targetName: bestAgent.rig.displayName,
        targetDistance: Math.round(bestDist),
        targetSpeedKmh: speedKmh,
        targetIntegrity: integrity,
        targetStatus: status,
        nearbyCount,
        wreckedNearby,
      },
      targetKey: `${bestIdx}:${status}`,
    };
  }

  public triggerLaser(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'driving' || this.drivenTraffic) return;
    if (this.laserCharge < 0.35 || this.laserActiveTimer > 0.05) {
      if (this.laserCharge < 0.35) {
        this.audio.speakKitt('Laser capacitors are recharging, Michael.', 'laser_low', 3.5);
      }
      return;
    }

    this.audio.unlock();
    this.laserCharge = Math.max(0, this.laserCharge - 0.42);
    this.laserActiveTimer = 0.28;
    this.camShake = Math.max(this.camShake, 0.16);
    this.audio.playLaserBeam();

    // Forward ray-cast from K.I.T.T. nose bumper emitters (range 38m)
    const fx = Math.sin(this.carHeading);
    const fz = Math.cos(this.carHeading);
    const originX = this.carX + fx * 2.4;
    const originZ = this.carZ + fz * 2.4;
    let bestDist = 38;
    let hitAgent: TrafficAgent | null = null;
    let hitX = originX + fx * 38;
    let hitZ = originZ + fz * 38;

    // Check buildings along laser path
    for (let i = 0; i < this.city.buildingColliders.length; i++) {
      const b = this.city.buildingColliders[i];
      for (let d = 2; d < bestDist; d += 1.6) {
        const tx = originX + fx * d;
        const tz = originZ + fz * d;
        if (tx >= b.minX && tx <= b.maxX && tz >= b.minZ && tz <= b.maxZ) {
          bestDist = d;
          hitX = tx;
          hitZ = tz;
          break;
        }
      }
    }

    // Check traffic vehicles along laser path
    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i];
      if (a.state === 'player') continue;
      const vx = a.x - originX;
      const vz = a.z - originZ;
      const proj = vx * fx + vz * fz;
      if (proj < 1.0 || proj >= bestDist) continue;
      const perp = Math.abs(-vx * fz + vz * fx);
      if (perp <= a.rig.width * 0.95 + 0.45) {
        bestDist = proj;
        hitAgent = a;
        hitX = originX + fx * proj;
        hitZ = originZ + fz * proj;
      }
    }

    this.car.setLaserBeam(true, bestDist);

    if (hitAgent) {
      const wrecked = this.traffic.applyDamage(hitAgent, 0.42, hitX, hitZ);
      hitAgent.bumpVx += fx * 11;
      hitAgent.bumpVz += fz * 11;
      hitAgent.speed *= 0.25;
      this.spawnSparks(hitX, 0.85, hitZ, 16);
      this.spawnSmoke(hitX, 1.0, hitZ, 0x262224, 0.95, 2.2, 0.65);
      this.audio.playSparks();
      this.audio.playCollision(0.55);
      if (wrecked) {
        this.spawnSmoke(hitAgent.x, 1.1, hitAgent.z, 0xff6b1a, 1.25, 2.6, 0.82);
        this.audio.speakKitt('Target vehicle disabled, Michael.', 'laser_wreck', 3.5);
      } else {
        this.audio.speakKitt('Direct laser hit. Chassis integrity dropping.', 'laser_hit', 4.5);
      }
    } else if (bestDist < 37.5) {
      this.spawnSparks(hitX, 0.9, hitZ, 12);
      this.spawnSmoke(hitX, 0.9, hitZ, 0x454140, 0.7, 1.6, 0.45);
      this.audio.playSparks();
    } else {
      this.audio.speakKitt('Firing laser.', 'laser', 4.0);
    }
    this.emitHud();
  }

  private nearestRoadIndex(coord: number): number {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < ROAD_CENTERS.length; i++) {
      const d = Math.abs(coord - ROAD_CENTERS[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private isLineClearOfBuildings(x1: number, z1: number, x2: number, z2: number, pad = 1.9): boolean {
    const dist = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.max(2, Math.ceil(dist / 3.2));
    const list = this.city.buildingColliders;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = x1 + (x2 - x1) * t;
      const pz = z1 + (z2 - z1) * t;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (px > b.minX - pad && px < b.maxX + pad && pz > b.minZ - pad && pz < b.maxZ + pad) {
          return false;
        }
      }
    }
    return true;
  }

  private computeSummonPath(): void {
    const startIx = this.nearestRoadIndex(this.carX);
    const startIz = this.nearestRoadIndex(this.carZ);
    const goalIx = this.nearestRoadIndex(this.playerX);
    const goalIz = this.nearestRoadIndex(this.playerZ);

    const n = ROAD_CENTERS.length;
    const key = (ix: number, iz: number) => ix * n + iz;
    const visited = new Set<number>([key(startIx, startIz)]);
    const parent = new Map<number, number>();
    const queue: Array<[number, number]> = [[startIx, startIz]];

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let found = false;
    while (queue.length > 0) {
      const [ix, iz] = queue.shift()!;
      if (ix === goalIx && iz === goalIz) {
        found = true;
        break;
      }
      for (const [dx, dz] of dirs) {
        const nx = ix + dx;
        const nz = iz + dz;
        if (nx < 0 || nx >= n || nz < 0 || nz >= n) continue;
        const nk = key(nx, nz);
        if (visited.has(nk)) continue;
        visited.add(nk);
        parent.set(nk, key(ix, iz));
        queue.push([nx, nz]);
      }
    }

    const pts: Array<{ x: number; z: number }> = [];
    if (found) {
      let cur = key(goalIx, goalIz);
      const rev: Array<{ x: number; z: number }> = [];
      while (cur !== key(startIx, startIz)) {
        const cx = Math.floor(cur / n);
        const cz = cur % n;
        rev.push({ x: ROAD_CENTERS[cx], z: ROAD_CENTERS[cz] });
        const p = parent.get(cur);
        if (p === undefined) break;
        cur = p;
      }
      rev.push({ x: ROAD_CENTERS[startIx], z: ROAD_CENTERS[startIz] });
      rev.reverse();
      // Drop first node if already closer to second node with clear line of sight
      let startIdx = 0;
      if (
        rev.length > 1 &&
        this.isLineClearOfBuildings(this.carX, this.carZ, rev[1].x, rev[1].z, 1.8)
      ) {
        startIdx = 1;
      }
      for (let i = startIdx; i < rev.length; i++) {
        pts.push(rev[i]);
      }
    }
    pts.push({ x: this.playerX, z: this.playerZ });
    this.summonPath = pts;
  }

  public summonKitt(): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'on_foot') return;
    this.audio.unlock();
    this.triggerPlayerAction('comlink');
    const dist = Math.hypot(this.playerX - this.kittX, this.playerZ - this.kittZ);
    if (dist < 6.0) {
      this.audio.speakKitt('I am right beside you, Michael.', 'summon_near', 3);
      return;
    }
    this.carX = this.kittX;
    this.carY = this.kittY;
    this.carZ = this.kittZ;
    this.carHeading = this.kittHeading;
    this.kittSummoning = true;
    this.skiMode = false;
    this.summonLastX = this.carX;
    this.summonLastZ = this.carZ;
    this.summonStuckTimer = 0;
    this.summonRecoverTimer = 0;
    this.summonPathTimer = 0;
    this.computeSummonPath();
    this.audio.speakKitt('Plotting optimal route. On my way, Michael.', 'summon', 2.5);
    this.emitHud();
  }

  public talkToKitt(): void {
    if (this.gameMode !== 'playing') return;
    this.audio.unlock();
    if (this.controlMode === 'on_foot') {
      this.triggerPlayerAction('comlink');
    }
    const px = this.controlMode === 'driving' ? this.carX : this.playerX;
    const pz = this.controlMode === 'driving' ? this.carZ : this.playerZ;
    const street = getNearestStreetName(px, pz);
    const speedKmh = Math.round(Math.hypot(this.carVx, this.carVz) * 3.6);
    const mDist = Math.round(Math.hypot(px - this.currentMission.targetX, pz - this.currentMission.targetZ));
    const replies = [
      `We are currently on ${street}. Objective is ${mDist} meters away.`,
      speedKmh > 100
        ? `Doing ${speedKmh} kilometers per hour. My molecular bonded shell approves.`
        : 'All scanners are clear. Press Shift for Turbo Boost, or Q for Ski Mode.',
      'Michael, I really wish you would stop testing my suspension on these curbs.',
      `Telemetry locked on ${this.currentMission.title}. Ready when you are.`,
      'I am the voice of the Knight Industries Two Thousand. And your co-pilot.',
    ];
    const line = replies[this.kittTalkIdx % replies.length];
    this.kittTalkIdx++;
    this.audio.speakKitt(line, 'talk', 1.2);
    this.emitHud();
  }

  public triggerPlayerAction(action: PlayerActionKind): void {
    if (this.gameMode !== 'playing' || this.controlMode !== 'on_foot' || this.playerKnockedDown) return;
    if (action === 'none' || action === 'knockdown' || action === 'getup') return;
    if (this.playerAction !== 'none' && action !== 'comlink') return;

    this.playerAction = action;
    if (action === 'roll') {
      this.playerActionDuration = 0.55;
      this.audio.playActionWhoosh();
      this.spawnSmoke(this.playerX, this.playerY + 0.15, this.playerZ);
    } else if (action === 'kick') {
      this.playerActionDuration = 0.42;
      this.audio.playActionWhoosh();
    } else if (action === 'comlink') {
      this.playerActionDuration = 1.05;
    } else {
      this.playerActionDuration = 0.9;
    }
    this.playerActionTimer = this.playerActionDuration;
  }

  public resetCarOnRoad(): void {
    if (this.drivenTraffic) {
      this.carX = CAR_SPAWN.x;
      this.carY = 0;
      this.carZ = CAR_SPAWN.z;
      this.carHeading = CAR_SPAWN.heading;
      this.carVx = 0;
      this.carVz = 0;
      this.carYawVel = 0;
      this.camYaw = this.carHeading + Math.PI;
      return;
    }
    this.carX = CAR_SPAWN.x;
    this.carY = 0;
    this.carZ = CAR_SPAWN.z;
    this.kittX = this.carX;
    this.kittY = 0;
    this.kittZ = this.carZ;
    this.kittHeading = CAR_SPAWN.heading;
    this.carVy = 0;
    this.carAirborne = false;
    this.carHeading = CAR_SPAWN.heading;
    this.carVx = 0;
    this.carVz = 0;
    this.carYawVel = 0;
    this.skiMode = false;
    this.skiRoll = 0;
    this.turboActiveTimer = 0;
    this.kittSummoning = false;
    this.camYaw = this.carHeading + Math.PI;
  }

  private syncBeaconPosition(): void {
    if (this.currentMission.type === 'enter_car') {
      this.beacon.group.visible = true;
      this.beacon.group.position.set(this.carX, 0, this.carZ);
    } else if (this.currentMission.type === 'speed_run') {
      this.beacon.group.visible = false;
    } else {
      const gh = this.city.getGroundHeight(this.currentMission.targetX, this.currentMission.targetZ);
      this.beacon.group.visible = true;
      this.beacon.group.position.set(this.currentMission.targetX, gh, this.currentMission.targetZ);
    }
  }

  private advanceMission(): void {
    this.audio.playMissionComplete();
    this.missionCompletedCount++;
    this.missionFlashText = `${this.currentMission.title} Complete`;
    this.missionFlashTimer = 2.6;

    this.missionIndex++;
    if (this.missionIndex < CORE_MISSIONS.length) {
      this.currentMission = CORE_MISSIONS[this.missionIndex];
    } else {
      const cp = FREE_ROAM_CHECKPOINTS[(this.missionIndex - CORE_MISSIONS.length) % FREE_ROAM_CHECKPOINTS.length];
      this.currentMission = {
        id: `cp_${this.missionIndex}`,
        title: cp.title,
        objective: 'Reach the next sunset checkpoint',
        type: 'reach_car',
        targetX: cp.x,
        targetZ: cp.z,
        radius: 8.5,
        district: cp.district,
      };
    }
    this.syncBeaconPosition();
  }

  private checkMissionProgress(): void {
    const m = this.currentMission;
    if (m.type === 'enter_car') {
      this.beacon.group.position.set(this.carX, 0, this.carZ);
      if (this.controlMode === 'driving') {
        this.advanceMission();
      }
      return;
    }

    if (m.type === 'speed_run') {
      const kmh = Math.hypot(this.carVx, this.carVz) * 3.6;
      if (this.controlMode === 'driving' && kmh >= (m.targetSpeedKmh || 140)) {
        this.advanceMission();
      }
      return;
    }

    if (m.type === 'exit_car') {
      const dist = Math.hypot(this.carX - m.targetX, this.carZ - m.targetZ);
      if (dist <= m.radius && this.controlMode === 'on_foot') {
        this.advanceMission();
      }
      return;
    }

    if (m.type === 'reach_foot') {
      if (this.controlMode === 'on_foot') {
        const dist = Math.hypot(this.playerX - m.targetX, this.playerZ - m.targetZ);
        if (dist <= m.radius) {
          this.advanceMission();
        }
      }
      return;
    }

    // reach_car
    const dist = Math.hypot(this.carX - m.targetX, this.carZ - m.targetZ);
    if (dist <= m.radius) {
      this.advanceMission();
    }
  }

  private collidesWithBuildings(x: number, z: number, radius: number): boolean {
    const list = this.city.buildingColliders;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return true;
    }
    return false;
  }

  private resolveCircleAABB(
    x: number,
    z: number,
    radius: number,
    vx: number,
    vz: number,
    b: AABB,
    bounceFactor: number,
  ): { x: number; z: number; vx: number; vz: number; hit: number } {
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq >= radius * radius) {
      return { x, z, vx, vz, hit: 0 };
    }

    const d = Math.sqrt(dSq) || 0.0001;
    const nx = dx / d;
    const nz = dz / d;
    const overlap = radius - d;
    const outX = x + nx * overlap;
    const outZ = z + nz * overlap;

    const vn = vx * nx + vz * nz;
    let outVx = vx;
    let outVz = vz;
    let hit = 0;
    if (vn < 0) {
      hit = Math.abs(vn);
      outVx -= (1 + bounceFactor) * vn * nx;
      outVz -= (1 + bounceFactor) * vn * nz;
      // Friction slide
      outVx *= 0.86;
      outVz *= 0.86;
    }
    return { x: outX, z: outZ, vx: outVx, vz: outVz, hit };
  }

  private spawnSmoke(
    x: number,
    y: number,
    z: number,
    colorHex = 0xe6d8cc,
    baseScale = 0.65,
    growScale = 2.15,
    maxOpacity = 0.42,
  ): void {
    const p = this.smokePool[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokePool.length;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(baseScale, baseScale, 1);
    (p.mesh.material as THREE.SpriteMaterial).color.setHex(colorHex);
    p.mesh.visible = true;
    p.life = 0;
    p.maxLife = colorHex === 0xff6b1a ? 0.34 + Math.random() * 0.22 : 0.68 + Math.random() * 0.45;
    p.vx = (Math.random() - 0.5) * 1.4;
    p.vy = colorHex === 0xff6b1a ? 1.8 + Math.random() * 1.2 : 1.0 + Math.random() * 0.9;
    p.vz = (Math.random() - 0.5) * 1.4;
    p.baseScale = baseScale;
    p.growScale = growScale;
    p.maxOpacity = maxOpacity;
  }

  private spawnSparks(x: number, y: number, z: number, count = 10): void {
    for (let i = 0; i < count; i++) {
      const s = this.sparkPool[this.sparkIdx];
      this.sparkIdx = (this.sparkIdx + 1) % this.sparkPool.length;
      s.mesh.position.set(x, y, z);
      const scale = 0.16 + Math.random() * 0.22;
      s.mesh.scale.set(scale, scale, 1);
      (s.mesh.material as THREE.SpriteMaterial).color.setHex(i % 2 === 0 ? 0xffe296 : 0xff7b24);
      s.mesh.visible = true;
      s.life = 0;
      s.maxLife = 0.22 + Math.random() * 0.28;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.2 + Math.random() * 9.5;
      s.vx = Math.cos(ang) * spd;
      s.vy = 2.6 + Math.random() * 6.0;
      s.vz = Math.sin(ang) * spd;
    }
  }

  private spawnSkid(x: number, y: number, z: number, heading: number): void {
    const s = this.skidPool[this.skidIdx];
    this.skidIdx = (this.skidIdx + 1) % this.skidPool.length;
    s.mesh.position.set(x, y + 0.02, z);
    s.mesh.rotation.y = heading;
    s.mesh.visible = true;
    s.active = true;
  }

  private updateCarPhysics(dt: number): { rpmRatio: number; gear: string; throttle: number; driftIntensity: number } {
    const driving = this.gameMode === 'playing' && this.controlMode === 'driving';
    let fwdIn = driving && (this.isInputDown('KeyW') || this.isInputDown('ArrowUp')) ? 1 : 0;
    let revIn = driving && (this.isInputDown('KeyS') || this.isInputDown('ArrowDown')) ? 1 : 0;
    let leftIn = driving && (this.isInputDown('KeyA') || this.isInputDown('ArrowLeft')) ? 1 : 0;
    let rightIn = driving && (this.isInputDown('KeyD') || this.isInputDown('ArrowRight')) ? 1 : 0;
    let handbrake = driving && this.isInputDown('Space');

    // Autonomous K.I.T.T. Road-Graph Navigation + Obstacle Avoidance + Stuck Recovery!
    if (this.kittSummoning && this.controlMode === 'on_foot') {
      const distToPlayer = Math.hypot(this.playerX - this.carX, this.playerZ - this.carZ);
      if (distToPlayer < 5.0) {
        this.kittSummoning = false;
        this.summonPath = [];
        handbrake = true;
        this.carVx *= 0.25;
        this.carVz *= 0.25;
        this.audio.speakKitt('I have arrived, Michael.', 'arrived', 4);
      } else {
        // Refresh path periodically so K.I.T.T. tracks Michael if he moves far
        this.summonPathTimer += dt;
        if (this.summonPathTimer > 1.8) {
          this.summonPathTimer = 0;
          this.computeSummonPath();
        }

        // Stuck detection -> automatic reverse & wiggle out maneuver
        const moved = Math.hypot(this.carX - this.summonLastX, this.carZ - this.summonLastZ);
        if (moved < 0.45) {
          this.summonStuckTimer += dt;
        } else {
          this.summonStuckTimer = 0;
          this.summonLastX = this.carX;
          this.summonLastZ = this.carZ;
        }

        if (this.summonStuckTimer > 0.65 && this.summonRecoverTimer <= 0) {
          this.summonRecoverTimer = 0.85;
          this.summonRecoverDir = this.summonRecoverDir * -1;
          this.summonStuckTimer = 0;
        }

        if (this.summonRecoverTimer > 0) {
          this.summonRecoverTimer -= dt;
          revIn = 1;
          leftIn = this.summonRecoverDir > 0 ? 1 : 0;
          rightIn = this.summonRecoverDir < 0 ? 1 : 0;
          if (this.summonRecoverTimer <= 0) {
            this.computeSummonPath();
          }
        } else {
          // Pick active target waypoint: direct sightline wins once close & clear!
          let targetX = this.playerX;
          let targetZ = this.playerZ;
          const hasDirectSight =
            distToPlayer < 46 &&
            this.isLineClearOfBuildings(this.carX, this.carZ, this.playerX, this.playerZ, 1.9);

          if (!hasDirectSight && this.summonPath.length > 0) {
            let wp = this.summonPath[0];
            while (
              this.summonPath.length > 1 &&
              Math.hypot(wp.x - this.carX, wp.z - this.carZ) < 8.5
            ) {
              this.summonPath.shift();
              wp = this.summonPath[0];
            }
            targetX = wp.x;
            targetZ = wp.z;
          }

          const dx = targetX - this.carX;
          const dz = targetZ - this.carZ;
          const wpDist = Math.hypot(dx, dz);
          let desiredHeading = Math.atan2(dx, dz);

          // Forward left/right obstacle feelers against buildings & traffic cars!
          let steerBias = 0;
          const feelerAngles = [-0.42, 0.42];
          for (const ang of feelerAngles) {
            const hx = Math.sin(this.carHeading + ang);
            const hz = Math.cos(this.carHeading + ang);
            const px = this.carX + hx * 7.2;
            const pz = this.carZ + hz * 7.2;
            let blocked = this.collidesWithBuildings(px, pz, 1.85);
            if (!blocked) {
              for (let j = 0; j < this.traffic.agents.length; j++) {
                const ag = this.traffic.agents[j];
                if (ag.state === 'player') continue;
                if (Math.hypot(px - ag.x, pz - ag.z) < 3.4) {
                  blocked = true;
                  break;
                }
              }
            }
            if (blocked) steerBias += ang < 0 ? 0.55 : -0.55;
          }
          desiredHeading += steerBias;

          const hDiff = normalizeAngle(desiredHeading - this.carHeading);
          leftIn = hDiff > 0.08 ? Math.min(1, hDiff * 1.45) : 0;
          rightIn = hDiff < -0.08 ? Math.min(1, -hDiff * 1.45) : 0;
          const speed = Math.hypot(this.carVx, this.carVz);
          if (Math.abs(hDiff) > 1.35 && speed > 4.2) {
            revIn = 1;
          } else if (distToPlayer > 14) {
            fwdIn = Math.abs(hDiff) > 0.7 ? 0.58 : wpDist > 18 ? 0.96 : 0.72;
          } else {
            fwdIn = speed < 7.5 ? 0.52 : 0;
            revIn = speed > 9.0 ? 0.4 : 0;
          }
        }
      }
    }

    // Turbo Boost active timer, Laser cooldown & recharging
    if (this.turboActiveTimer > 0) {
      this.turboActiveTimer = Math.max(0, this.turboActiveTimer - dt);
    } else {
      const driftBonus = this.isDrifting ? 0.12 : 0;
      this.turboCharge = Math.min(1, this.turboCharge + (0.14 + driftBonus) * dt);
    }
    if (this.laserActiveTimer > 0) {
      this.laserActiveTimer = Math.max(0, this.laserActiveTimer - dt);
      if (this.laserActiveTimer <= 0) {
        this.car.setLaserBeam(false);
      }
    }
    this.laserCharge = Math.min(1, this.laserCharge + 0.24 * dt);
    const turboOn = this.turboActiveTimer > 0;

    const fx = Math.sin(this.carHeading);
    const fz = Math.cos(this.carHeading);
    const rx = Math.cos(this.carHeading);
    const rz = -Math.sin(this.carHeading);

    // Decompose velocity into forward & lateral components
    let forwardVel = this.carVx * fx + this.carVz * fz;
    let lateralVel = this.carVx * rx + this.carVz * rz;
    const prevForwardVel = forwardVel;

    // Acceleration, Turbo Boost thrust & braking
    const braking = (revIn > 0 && forwardVel > 1.2) || handbrake;
    const spmActive = this.spmMode && !this.drivenTraffic;
    const accelVal = spmActive ? CAR_PHYSICS.accel * 1.42 : CAR_PHYSICS.accel;
    if (turboOn) {
      forwardVel += 24 * dt;
    } else if (fwdIn > 0) {
      forwardVel += accelVal * (1 - Math.max(0, forwardVel) / ((spmActive ? 68 : CAR_PHYSICS.maxSpeed) * 1.18)) * dt;
    } else if (revIn > 0) {
      if (forwardVel > 0.5) {
        forwardVel -= CAR_PHYSICS.brakeDecel * dt;
      } else {
        forwardVel -= CAR_PHYSICS.accel * 0.62 * dt;
      }
    } else {
      // Natural rolling resistance & engine drag
      const sign = Math.sign(forwardVel);
      forwardVel -= sign * Math.min(Math.abs(forwardVel), CAR_PHYSICS.coastDecel * dt);
    }

    if (handbrake && !this.carAirborne) {
      const sign = Math.sign(forwardVel);
      forwardVel -= sign * Math.min(Math.abs(forwardVel), 16 * dt);
    }

    const maxAllowedSpeed = turboOn || spmActive || this.carAirborne ? 68 : CAR_PHYSICS.maxSpeed;
    forwardVel = THREE.MathUtils.clamp(forwardVel, -CAR_PHYSICS.maxReverseSpeed, maxAllowedSpeed);

    // Speed-sensitive steering input
    const steerInput = leftIn - rightIn; // +1 left, -1 right
    const absSpeed = Math.abs(forwardVel);
    const speedFactor = Math.min(1, absSpeed / 7.5);
    const highSpeedDamp = 1 / (1 + absSpeed * 0.018);
    const targetSteer = steerInput * 0.58;
    this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 11, dt);

    // Drift detection & lateral grip modulation (disabled while airborne)
    const driftAllowed = handbrake && absSpeed > 8.0 && !this.carAirborne;
    const naturalSlip = Math.abs(lateralVel) > 3.6 && absSpeed > 11.0 && !this.carAirborne;
    this.isDrifting = driving && !this.skiMode && (driftAllowed || naturalSlip);

    const grip = this.carAirborne ? 0.5 : this.isDrifting ? CAR_PHYSICS.driftGrip : this.skiMode ? 7.4 : CAR_PHYSICS.normalGrip;
    lateralVel *= Math.exp(-grip * dt);

    // Turning rate (reverses naturally when backing up; softened slightly while airborne)
    const dirSign = forwardVel >= -0.2 ? 1 : -1;
    let targetYawVel = steerInput * CAR_PHYSICS.steerSpeed * speedFactor * highSpeedDamp * dirSign;
    if (this.carAirborne) targetYawVel *= 0.35;
    if (this.isDrifting && steerInput !== 0) {
      targetYawVel *= 1.32;
      targetYawVel += steerInput * CAR_PHYSICS.driftBoostYaw;
    }
    this.carYawVel = THREE.MathUtils.damp(this.carYawVel, targetYawVel, this.isDrifting ? 6.5 : 10, dt);
    this.carHeading += this.carYawVel * dt;

    // Recombine world velocity
    const nfx = Math.sin(this.carHeading);
    const nfz = Math.cos(this.carHeading);
    const nrx = Math.cos(this.carHeading);
    const nrz = -Math.sin(this.carHeading);
    this.carVx = nfx * forwardVel + nrx * lateralVel;
    this.carVz = nfz * forwardVel + nrz * lateralVel;

    // Integrate position
    this.carX += this.carVx * dt;
    this.carZ += this.carVz * dt;

    // Clamp to playable downtown seawall perimeter
    let maxHit = 0;
    if (this.carX < -WORLD_PLAY_LIMIT) {
      this.carX = -WORLD_PLAY_LIMIT;
      maxHit = Math.max(maxHit, Math.abs(this.carVx));
      this.carVx = Math.abs(this.carVx) * 0.25;
    } else if (this.carX > WORLD_PLAY_LIMIT) {
      this.carX = WORLD_PLAY_LIMIT;
      maxHit = Math.max(maxHit, Math.abs(this.carVx));
      this.carVx = -Math.abs(this.carVx) * 0.25;
    }
    if (this.carZ < -WORLD_PLAY_LIMIT) {
      this.carZ = -WORLD_PLAY_LIMIT;
      maxHit = Math.max(maxHit, Math.abs(this.carVz));
      this.carVz = Math.abs(this.carVz) * 0.25;
    } else if (this.carZ > WORLD_PLAY_LIMIT) {
      this.carZ = WORLD_PLAY_LIMIT;
      maxHit = Math.max(maxHit, Math.abs(this.carVz));
      this.carVz = -Math.abs(this.carVz) * 0.25;
    }

    // Building collisions (narrower footprint while tilted in Ski Mode!)
    const carRadius = this.skiMode ? 1.05 : 1.45;
    for (let i = 0; i < this.city.buildingColliders.length; i++) {
      const res = this.resolveCircleAABB(
        this.carX,
        this.carZ,
        carRadius,
        this.carVx,
        this.carVz,
        this.city.buildingColliders[i],
        0.22,
      );
      this.carX = res.x;
      this.carZ = res.z;
      this.carVx = res.vx;
      this.carVz = res.vz;
      if (res.hit > maxHit) maxHit = res.hit;
    }

    // Solid collision with OTHER traffic cars + realistic physical pushback impulse!
    for (let i = 0; i < this.traffic.agents.length; i++) {
      const t = this.traffic.agents[i];
      if (t === this.drivenTraffic) continue;
      if (this.carY > 1.85) continue;
      const dx = this.carX - t.x;
      const dz = this.carZ - t.z;
      const dist = Math.hypot(dx, dz);
      const minDist = this.skiMode ? 2.15 : 2.65;
      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        const push = minDist - dist;
        this.carX += nx * push * 0.65;
        this.carZ += nz * push * 0.65;
        // Shove the other car away physically!
        t.x -= nx * push * 0.45;
        t.z -= nz * push * 0.45;
        const vn = this.carVx * nx + this.carVz * nz;
        if (vn < 0) {
          const hitStrength = Math.abs(vn);
          maxHit = Math.max(maxHit, hitStrength);
          this.carVx -= 1.05 * vn * nx;
          this.carVz -= 1.05 * vn * nz;
          t.bumpVx -= nx * Math.min(20, hitStrength * 1.05);
          t.bumpVz -= nz * Math.min(20, hitStrength * 1.05);

          // Apply unmistakable visible damage, metallic sparks & smoke on collision!
          if (hitStrength > 2.4) {
            const hitX = (this.carX + t.x) * 0.5;
            const hitZ = (this.carZ + t.z) * 0.5;
            const dmgAmt = Math.min(0.62, hitStrength * 0.032);
            const justWrecked = this.traffic.applyDamage(t, dmgAmt, hitX, hitZ);
            this.spawnSparks(hitX, 0.72, hitZ, Math.min(18, Math.round(hitStrength * 1.1)));
            this.spawnSmoke(hitX, 0.85, hitZ, 0x353232, 0.65, 1.85, 0.52);
            this.audio.playSparks();
            if (!this.drivenTraffic) {
              this.kittDamage = Math.min(0.35, this.kittDamage + hitStrength * 0.004);
            }
            if (justWrecked) {
              this.spawnSmoke(t.x, 1.1, t.z, 0xff6b1a, 1.25, 2.5, 0.8);
              this.audio.speakKitt('That impact disabled the other vehicle, Michael.', 'wreck_hit', 6);
            }
          }
        }
        t.speed *= 0.2;
      }
    }

    // If driving a stolen traffic car, also collide solidly against parked K.I.T.T.!
    if (this.drivenTraffic) {
      const dx = this.carX - this.kittX;
      const dz = this.carZ - this.kittZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.65 && dist > 0.001) {
        const nx = dx / dist;
        const nz = dz / dist;
        const push = 2.65 - dist;
        this.carX += nx * push;
        this.carZ += nz * push;
        const vn = this.carVx * nx + this.carVz * nz;
        if (vn < 0) {
          const hitStrength = Math.abs(vn);
          maxHit = Math.max(maxHit, hitStrength);
          this.carVx -= 1.2 * vn * nx;
          this.carVz -= 1.2 * vn * nz;
          if (hitStrength > 2.5) {
            const hitX = (this.carX + this.kittX) * 0.5;
            const hitZ = (this.carZ + this.kittZ) * 0.5;
            this.traffic.applyDamage(this.drivenTraffic, Math.min(0.5, hitStrength * 0.03), hitX, hitZ);
            this.spawnSparks(hitX, 0.72, hitZ, 12);
            this.audio.playSparks();
          }
        }
      }
    }

    if (maxHit > 2.8 && this.elapsed - this.lastCollisionAudioTime > 0.28) {
      this.lastCollisionAudioTime = this.elapsed;
      this.audio.playCollision(Math.min(1, maxHit / 18));
      this.camShake = Math.min(0.45, maxHit * 0.022);
      if (maxHit > 7.5 && driving) {
        this.spawnSparks(this.carX + fx * 1.6, 0.65, this.carZ + fz * 1.6, 8);
      }
      if (maxHit > 9.5 && driving) {
        this.audio.speakKitt('Good thing the molecular bonded shell is holding.', 'crash', 9);
      }
    }

    // Vertical physics for Turbo Boost airborne jumps & curb suspension bounce
    const groundY = this.city.getGroundHeight(this.carX, this.carZ);
    if (this.carAirborne) {
      this.carVy -= 24.5 * dt;
      this.carY += this.carVy * dt;
      if (this.carY <= groundY) {
        this.carY = groundY;
        const impact = Math.abs(this.carVy);
        this.carVy = 0;
        this.carAirborne = false;
        this.suspHeaveVel -= Math.min(2.8, impact * 0.19);
        this.camShake = Math.max(this.camShake, Math.min(0.42, impact * 0.028));
        this.audio.playCollision(Math.min(1, impact / 15));
        for (let i = 0; i < 4; i++) {
          this.spawnSmoke(this.carX + (Math.random() - 0.5) * 2.2, groundY + 0.2, this.carZ + (Math.random() - 0.5) * 2.2);
        }
      }
    } else {
      if (Math.abs(groundY - this.lastGroundY) > 0.05) {
        this.suspHeaveVel += (this.lastGroundY - groundY) * 9.5;
        this.camShake = Math.max(this.camShake, 0.06);
        this.lastGroundY = groundY;
      }
      this.carY = THREE.MathUtils.damp(this.carY, groundY, 16, dt);
    }

    // Second-order spring-damper suspension bounce, pitch & roll
    const accelG = (forwardVel - prevForwardVel) / Math.max(dt, 0.008);
    const airbornePitch = this.carAirborne ? THREE.MathUtils.clamp(-this.carVy * 0.024, -0.22, 0.22) : 0;
    const targetPitch = this.carAirborne ? airbornePitch : THREE.MathUtils.clamp(-accelG * 0.0042, -0.075, 0.075);
    const targetRoll = THREE.MathUtils.clamp(-this.carYawVel * forwardVel * 0.0038, -0.095, 0.095);

    const kSpring = 110;
    const cDamp = 11.5;
    const heaveAcc = -kSpring * this.suspHeave - cDamp * this.suspHeaveVel;
    this.suspHeaveVel += heaveAcc * dt;
    this.suspHeave = THREE.MathUtils.clamp(this.suspHeave + this.suspHeaveVel * dt, -0.14, 0.14);

    // High-speed subtle road texture micro-vibration
    const roadJitter = !this.carAirborne && absSpeed > 8 ? Math.sin(this.elapsed * 32) * 0.003 * Math.min(1, absSpeed / 35) : 0;

    this.suspPitch = THREE.MathUtils.damp(this.suspPitch, targetPitch, this.carAirborne ? 5 : 9, dt);
    this.suspRoll = THREE.MathUtils.damp(this.suspRoll, targetRoll, 9, dt);

    // Smooth authentic Ski Mode roll around right-side tire contact patch
    const targetSkiRoll = this.skiMode && !this.carAirborne ? 0.62 : 0;
    this.skiRoll = THREE.MathUtils.damp(this.skiRoll, targetSkiRoll, 7.5, dt);

    // Update active vehicle visual transforms (K.I.T.T. OR hijacked traffic car!)
    if (this.drivenTraffic) {
      const agent = this.drivenTraffic;
      agent.x = this.carX;
      agent.z = this.carZ;
      agent.heading = this.carHeading;
      agent.rig.root.position.set(this.carX, this.carY, this.carZ);
      agent.rig.root.rotation.y = this.carHeading;
      agent.rig.bodyGroup.position.y = this.suspHeave + roadJitter;
      agent.rig.bodyGroup.rotation.x = this.suspPitch;
      agent.rig.bodyGroup.rotation.z = this.suspRoll;
      agent.rig.setLights(this.headlightsOn, braking);

      const spinDelta = forwardVel * dt * 2.7;
      for (let i = 0; i < agent.rig.wheels.length; i++) {
        agent.rig.wheels[i].rotation.x += spinDelta;
      }
      for (let i = 0; i < agent.rig.frontSteerPivots.length; i++) {
        agent.rig.frontSteerPivots[i].rotation.y = this.steerAngle;
      }

      // Keep K.I.T.T. cleanly parked at kittX/kittY/kittZ
      this.car.root.position.set(this.kittX, this.kittY, this.kittZ);
      this.car.root.rotation.y = this.kittHeading;
      this.car.skiPivot.rotation.z = 0;
    } else {
      this.kittX = this.carX;
      this.kittY = this.carY;
      this.kittZ = this.carZ;
      this.kittHeading = this.carHeading;

      this.car.root.position.set(this.carX, this.carY, this.carZ);
      this.car.root.rotation.y = this.carHeading;
      this.car.skiPivot.rotation.z = this.skiRoll;
      this.car.bodyGroup.position.y = 0.34 + this.suspHeave + roadJitter;
      this.car.bodyGroup.rotation.x = this.suspPitch;
      this.car.bodyGroup.rotation.z = this.suspRoll;
      this.car.setLights(this.headlightsOn, braking);

      // Turbo exhaust smoke trail
      if (turboOn) {
        this.smokeEmitAccum += dt;
        if (this.smokeEmitAccum >= 0.025) {
          this.smokeEmitAccum = 0;
          this.spawnSmoke(this.carX - nfx * 2.5, this.carY + 0.32, this.carZ - nfz * 2.5);
        }
      }

      // Spin wheels & steer front wheel pivots
      const spinDelta = forwardVel * dt * 2.7;
      for (let i = 0; i < this.car.wheels.length; i++) {
        this.car.wheels[i].rotation.x += spinDelta;
      }
      for (let i = 0; i < this.car.frontSteerPivots.length; i++) {
        this.car.frontSteerPivots[i].rotation.y = this.steerAngle;
      }
    }

    // Drift tire smoke & skid marks
    const driftIntensity = this.isDrifting ? Math.min(1, Math.abs(lateralVel) / 8.5 + (handbrake ? 0.35 : 0)) : 0;
    if (this.isDrifting && absSpeed > 5.5) {
      this.driftScore += Math.round(dt * 120 * Math.max(0.4, driftIntensity));
      this.driftCombo = Math.min(5, 1 + Math.floor(this.driftScore / 450));
      this.driftFadeTimer = 1.6;

      this.smokeEmitAccum += dt;
      if (this.smokeEmitAccum >= 0.032) {
        this.smokeEmitAccum = 0;
        const rearZ = -1.36;
        for (const side of [-1.01, 1.01]) {
          const wx = this.carX + nrx * side + nfx * rearZ;
          const wz = this.carZ + nrz * side + nfz * rearZ;
          this.spawnSmoke(wx, this.carY + 0.25, wz);
        }
      }
      this.skidEmitAccum += dt;
      if (this.skidEmitAccum >= 0.028) {
        this.skidEmitAccum = 0;
        const rearZ = -1.36;
        for (const side of [-1.01, 1.01]) {
          const wx = this.carX + nrx * side + nfx * rearZ;
          const wz = this.carZ + nrz * side + nfz * rearZ;
          this.spawnSkid(wx, this.carY, wz, this.carHeading);
        }
      }
      if (driving && driftIntensity > 0.72 && absSpeed > 14) {
        this.audio.speakKitt('Tires are losing traction. Careful, Michael.', 'drift', 14);
      }
    } else if (this.driftFadeTimer > 0) {
      this.driftFadeTimer -= dt;
      if (this.driftFadeTimer <= 0) {
        this.driftScore = 0;
        this.driftCombo = 0;
      }
    }

    // Contextual high-speed voice callout
    const kmh = absSpeed * 3.6;
    if (driving && kmh > 155 && !turboOn) {
      this.audio.speakKitt('Approaching Pursuit Mode velocity.', 'speed', 18);
    }

    // Simulate 6-speed gearbox & RPM ratio for HUD + audio
    let gear = 'N';
    let rpmRatio = 0.08;
    if (forwardVel < -0.5) {
      gear = 'R';
      rpmRatio = Math.min(1, 0.18 + kmh / 65);
    } else if (kmh > 1.5) {
      const gearBounds = [0, 34, 64, 96, 128, 156, 200];
      let gIdx = 1;
      for (let i = 1; i <= 6; i++) {
        if (kmh >= gearBounds[i - 1]) gIdx = i;
      }
      gear = String(gIdx);
      const lo = gearBounds[gIdx - 1];
      const hi = gearBounds[gIdx];
      rpmRatio = THREE.MathUtils.clamp(0.28 + ((kmh - lo) / (hi - lo)) * 0.68, 0.2, 1.0);
    } else {
      rpmRatio = 0.1 + fwdIn * 0.28;
    }

    return { rpmRatio, gear, throttle: turboOn ? 1 : fwdIn, driftIntensity };
  }

  // Solid oriented-box player collision against ANY vehicle + GTA knockdown physics on moving impacts!
  private resolvePlayerVsCar(
    cx: number,
    cz: number,
    heading: number,
    halfW: number,
    halfL: number,
    carSpeedX: number,
    carSpeedZ: number,
    canKnockdown: boolean,
  ): void {
    const dx = this.playerX - cx;
    const dz = this.playerZ - cz;
    const cosH = Math.cos(heading);
    const sinH = Math.sin(heading);

    // Transform player offset into vehicle local frame (car forward = (sin h, cos h))
    const localX = dx * cosH - dz * sinH;
    const localZ = dx * sinH + dz * cosH;

    const clampedX = Math.max(-halfW, Math.min(localX, halfW));
    const clampedZ = Math.max(-halfL, Math.min(localZ, halfL));
    const px = localX - clampedX;
    const pz = localZ - clampedZ;
    const dSq = px * px + pz * pz;
    const r = PLAYER_PHYSICS.radius;

    if (dSq >= r * r) return;

    let nxLocal = 0;
    let nzLocal = 1;
    let overlap = r;
    if (dSq > 0.00001) {
      const d = Math.sqrt(dSq);
      nxLocal = px / d;
      nzLocal = pz / d;
      overlap = r - d;
    } else {
      // Deep inside box fallback: push out along nearest side edge
      const penX = halfW - Math.abs(localX);
      const penZ = halfL - Math.abs(localZ);
      if (penX < penZ) {
        nxLocal = localX >= 0 ? 1 : -1;
        nzLocal = 0;
        overlap = penX + r;
      } else {
        nxLocal = 0;
        nzLocal = localZ >= 0 ? 1 : -1;
        overlap = penZ + r;
      }
    }

    const wnx = nxLocal * cosH + nzLocal * sinH;
    const wnz = -nxLocal * sinH + nzLocal * cosH;
    this.playerX += wnx * overlap;
    this.playerZ += wnz * overlap;

    const carSpeed = Math.hypot(carSpeedX, carSpeedZ);
    if (canKnockdown && carSpeed > 2.8 && !this.playerKnockedDown && this.knockCooldown <= 0) {
      // GTA-style pedestrian knockdown tumble!
      this.playerKnockedDown = true;
      this.playerAction = 'knockdown';
      this.playerActionDuration = 1.45;
      this.playerActionTimer = 1.45;
      this.knockVx = wnx * 4.8 + carSpeedX * 0.58;
      this.knockVz = wnz * 4.8 + carSpeedZ * 0.58;
      this.playerVy = Math.min(6.2, 3.2 + carSpeed * 0.22);
      this.playerGrounded = false;
      this.playerHeading = Math.atan2(-wnx, -wnz); // face car as knocked backwards
      this.knockFlash = 0.85;
      this.camShake = 0.52;
      this.audio.playCollision(Math.min(1, carSpeed / 12));
      this.spawnSmoke(this.playerX, this.playerY + 0.3, this.playerZ);
      this.audio.speakKitt('Michael! Are you alright? Watch the traffic!', 'hit_ped', 7);
    }
  }

  private updatePlayerPhysics(dt: number): void {
    if (this.knockCooldown > 0) this.knockCooldown = Math.max(0, this.knockCooldown - dt);
    if (this.knockFlash > 0) this.knockFlash = Math.max(0, this.knockFlash - dt * 1.9);

    // Handle active GTA knockdown / get-up sequence
    let actionProgress = 0;
    if (this.playerAction !== 'none') {
      this.playerActionTimer -= dt;
      if (this.playerActionTimer <= 0) {
        if (this.playerAction === 'knockdown') {
          this.playerAction = 'getup';
          this.playerActionDuration = 0.72;
          this.playerActionTimer = 0.72;
          this.playerKnockedDown = true;
        } else {
          if (this.playerAction === 'getup') {
            this.playerKnockedDown = false;
            this.knockCooldown = 1.6;
          }
          this.playerAction = 'none';
          this.playerActionTimer = 0;
        }
      } else {
        actionProgress = 1 - this.playerActionTimer / Math.max(0.01, this.playerActionDuration);
      }
    }

    let vx = 0;
    let vz = 0;

    if (this.playerKnockedDown) {
      // Ragdoll slide momentum along pavement
      vx = this.knockVx;
      vz = this.knockVz;
      this.knockVx *= Math.exp(-3.8 * dt);
      this.knockVz *= Math.exp(-3.8 * dt);
      this.playerSpeed = 0;
    } else {
      let fIn = (this.isInputDown('KeyW') || this.isInputDown('ArrowUp') ? 1 : 0) -
        (this.isInputDown('KeyS') || this.isInputDown('ArrowDown') ? 1 : 0);
      let sIn = (this.isInputDown('KeyD') || this.isInputDown('ArrowRight') ? 1 : 0) -
        (this.isInputDown('KeyA') || this.isInputDown('ArrowLeft') ? 1 : 0);
      let joyMag = 0;
      if (this.virtualJoyActive) {
        const jMag = Math.hypot(this.virtualJoyX, this.virtualJoyY);
        if (jMag > 0.08) {
          sIn = this.virtualJoyX;
          fIn = -this.virtualJoyY;
          joyMag = Math.min(1, jMag);
        }
      }
      const wantSprint = this.isInputDown('ShiftLeft') || this.isInputDown('ShiftRight') || joyMag > 0.86;

      const isMoving = Math.abs(fIn) > 0.04 || Math.abs(sIn) > 0.04;
      const sprinting = wantSprint && isMoving && this.stamina > 0.05 && this.playerAction !== 'roll';

      if (sprinting) {
        this.stamina = Math.max(0, this.stamina - dt * 0.24);
      } else {
        this.stamina = Math.min(1, this.stamina + dt * 0.18);
      }

      const analogScale = this.virtualJoyActive && joyMag > 0.08 ? Math.max(0.45, Math.min(1, joyMag)) : 1;
      const moveSpeed = (sprinting ? PLAYER_PHYSICS.sprintSpeed : PLAYER_PHYSICS.walkSpeed) * analogScale;

      const camFx = -Math.sin(this.camYaw);
      const camFz = -Math.cos(this.camYaw);
      const camRx = Math.cos(this.camYaw);
      const camRz = -Math.sin(this.camYaw);

      let mx = camFx * fIn + camRx * sIn;
      let mz = camFz * fIn + camRz * sIn;
      const mLen = Math.hypot(mx, mz);
      if (mLen > 0.001) {
        mx /= mLen;
        mz /= mLen;
        const targetHeading = Math.atan2(mx, mz);
        const diff = normalizeAngle(targetHeading - this.playerHeading);
        this.playerHeading += diff * Math.min(1, dt * 12);
      }

      vx = mx * moveSpeed;
      vz = mz * moveSpeed;
      if (this.playerAction === 'roll') {
        const rollSpeed = 9.5 * (1 - actionProgress * 0.45);
        vx = Math.sin(this.playerHeading) * rollSpeed;
        vz = Math.cos(this.playerHeading) * rollSpeed;
      } else if (this.playerAction === 'kick') {
        vx *= 0.2;
        vz *= 0.2;
      }
      this.playerSpeed = this.playerAction === 'roll' ? 8.5 : mLen > 0.001 && this.playerAction !== 'kick' ? moveSpeed : 0;
    }

    this.playerX = THREE.MathUtils.clamp(this.playerX + vx * dt, -WORLD_PLAY_LIMIT, WORLD_PLAY_LIMIT);
    this.playerZ = THREE.MathUtils.clamp(this.playerZ + vz * dt, -WORLD_PLAY_LIMIT, WORLD_PLAY_LIMIT);

    // Solid building collision
    for (let i = 0; i < this.city.buildingColliders.length; i++) {
      const res = this.resolveCircleAABB(
        this.playerX,
        this.playerZ,
        PLAYER_PHYSICS.radius,
        vx,
        vz,
        this.city.buildingColliders[i],
        0,
      );
      this.playerX = res.x;
      this.playerZ = res.z;
    }

    // Solid collision vs K.I.T.T. (never walk through!)
    this.resolvePlayerVsCar(this.kittX, this.kittZ, this.kittHeading, 1.02, 2.48, this.carVx, this.carVz, this.kittSummoning);

    // Solid collision vs ALL AI & parked traffic cars (knocks Michael down if hit by a moving car!)
    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i];
      if (a.state === 'player') continue;
      const tvx = Math.sin(a.heading) * a.speed + a.bumpVx;
      const tvz = Math.cos(a.heading) * a.speed + a.bumpVz;
      this.resolvePlayerVsCar(
        a.x,
        a.z,
        a.heading,
        a.rig.width * 0.52,
        a.rig.length * 0.50,
        tvx,
        tvz,
        a.state === 'ai',
      );
    }

    // Jump & gravity
    const groundY = this.city.getGroundHeight(this.playerX, this.playerZ);
    if (!this.playerKnockedDown && this.playerGrounded && this.isInputDown('Space')) {
      this.playerVy = PLAYER_PHYSICS.jumpSpeed;
      this.playerGrounded = false;
    }

    this.playerVy -= PLAYER_PHYSICS.gravity * dt;
    this.playerY += this.playerVy * dt;
    if (this.playerY <= groundY) {
      this.playerY = groundY;
      this.playerVy = 0;
      this.playerGrounded = true;
    }

    this.player.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.player.root.rotation.y = this.playerHeading;
    this.player.animate(this.elapsed, this.playerSpeed, this.playerGrounded, this.playerAction, actionProgress);
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.smokePool.length; i++) {
      const p = this.smokePool[i];
      if (!p.mesh.visible) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.mesh.visible = false;
        continue;
      }
      const k = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const sc = p.baseScale + k * p.growScale;
      p.mesh.scale.set(sc, sc, 1);
      (p.mesh.material as THREE.SpriteMaterial).opacity = (1 - k) * p.maxOpacity;
    }

    // Update flying metallic sparks with gravity
    for (let i = 0; i < this.sparkPool.length; i++) {
      const s = this.sparkPool[i];
      if (!s.mesh.visible) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.mesh.visible = false;
        continue;
      }
      s.vy -= 18 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y = Math.max(0.06, s.mesh.position.y + s.vy * dt);
      s.mesh.position.z += s.vz * dt;
      const k = 1 - s.life / s.maxLife;
      (s.mesh.material as THREE.SpriteMaterial).opacity = k;
    }

    // Continuous dark smoke & fire plumes rising from damaged / wrecked traffic vehicles!
    for (let i = 0; i < this.traffic.agents.length; i++) {
      const a = this.traffic.agents[i];
      if (a.damage < 0.35) continue;
      a.smokeTimer += dt;
      const interval = a.state === 'wrecked' ? 0.14 : 0.30;
      if (a.smokeTimer >= interval) {
        a.smokeTimer = 0;
        const hoodX = a.x + Math.sin(a.heading) * (a.rig.length * 0.32);
        const hoodZ = a.z + Math.cos(a.heading) * (a.rig.length * 0.32);
        this.spawnSmoke(
          hoodX + (Math.random() - 0.5) * 0.5,
          1.05,
          hoodZ + (Math.random() - 0.5) * 0.5,
          a.state === 'wrecked' ? 0x1b191a : 0x454244,
          0.75,
          2.1,
          a.state === 'wrecked' ? 0.68 : 0.45,
        );
        if (a.state === 'wrecked' && Math.random() < 0.72) {
          this.spawnSmoke(
            hoodX + (Math.random() - 0.5) * 0.45,
            0.95,
            hoodZ + (Math.random() - 0.5) * 0.45,
            0xff6b1a,
            0.52,
            0.85,
            0.78,
          );
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    // Keep shadow frustum anchored tightly near the active focus for razor-sharp shadows
    const focusX = this.controlMode === 'driving' ? this.carX : this.playerX;
    const focusY = this.controlMode === 'driving' ? this.carY : this.playerY;
    const focusZ = this.controlMode === 'driving' ? this.carZ : this.playerZ;

    this.sunLight.target.position.set(focusX, 0, focusZ);
    this.sunLight.position.set(
      focusX + this.city.sunDirection.x * 190,
      this.city.sunDirection.y * 190,
      focusZ + this.city.sunDirection.z * 190,
    );

    if (this.gameMode === 'title') {
      // Sweeping golden-hour hero panorama around the parked sports car down Sunset Blvd
      const orbit = this.elapsed * 0.14;
      const tx = this.carX - 1.5;
      const tz = this.carZ;
      const cx = tx + Math.cos(orbit + 0.55) * 11.2;
      const cz = tz + Math.sin(orbit + 0.55) * 11.2;
      this.camera.position.set(cx, 3.15 + Math.sin(orbit * 1.4) * 0.35, cz);
      this.camera.lookAt(tx - 1.5, 1.45, tz);
      const nextFov = THREE.MathUtils.damp(this.camera.fov, 52, 4, dt);
      if (Math.abs(nextFov - this.lastCamFov) > 0.01) {
        this.camera.fov = nextFov;
        this.lastCamFov = nextFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    this.manualOrbitIdle += dt;

    if (this.controlMode === 'driving') {
      // Smoothly swing camera behind car heading when user isn't actively orbiting with mouse
      if (!this.isDragging && this.manualOrbitIdle > 1.4) {
        const forwardSpeed = Math.hypot(this.carVx, this.carVz);
        if (forwardSpeed > 2.2) {
          const desiredYaw = this.carHeading + Math.PI; // camera sits behind car facing +Z along -Z
          const diff = normalizeAngle(desiredYaw - this.camYaw);
          this.camYaw += diff * Math.min(1, dt * (this.isDrifting ? 2.4 : 4.2));
        }
      }

      const speedRatio = Math.min(1, Math.hypot(this.carVx, this.carVz) / CAR_PHYSICS.maxSpeed);
      const targetFov = 54 + speedRatio * 15 + (this.turboActiveTimer > 0 ? 8 : 0);
      const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 5, dt);
      if (Math.abs(nextFov - this.lastCamFov) > 0.01) {
        this.camera.fov = nextFov;
        this.lastCamFov = nextFov;
        this.camera.updateProjectionMatrix();
      }

      _camLookTarget.set(focusX, focusY + 1.35, focusZ);
    } else {
      const nextFov = THREE.MathUtils.damp(this.camera.fov, 56, 5, dt);
      if (Math.abs(nextFov - this.lastCamFov) > 0.01) {
        this.camera.fov = nextFov;
        this.lastCamFov = nextFov;
        this.camera.updateProjectionMatrix();
      }
      _camLookTarget.set(focusX, focusY + 1.65, focusZ);
    }

    const horizDist = Math.cos(this.camPitch) * this.camDist;
    const vertDist = Math.sin(this.camPitch) * this.camDist;

    _camDesired.set(
      _camLookTarget.x + Math.sin(this.camYaw) * horizDist,
      Math.max(1.15, _camLookTarget.y + vertDist),
      _camLookTarget.z + Math.cos(this.camYaw) * horizDist,
    );

    // Prevent camera from clipping inside skyscraper walls
    for (let i = 0; i < 6; i++) {
      const frac = 1 - i * 0.14;
      const testX = THREE.MathUtils.lerp(_camLookTarget.x, _camDesired.x, frac);
      const testZ = THREE.MathUtils.lerp(_camLookTarget.z, _camDesired.z, frac);
      if (!this.collidesWithBuildings(testX, testZ, 0.85)) {
        _camDesired.x = testX;
        _camDesired.z = testZ;
        break;
      }
    }

    const dampLambda = this.controlMode === 'driving' ? 11 : 13;
    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, dampLambda, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, dampLambda, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, dampLambda, dt);

    // Micro screen shake on bumps / collisions
    if (this.camShake > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.camShake;
      this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.7;
      this.camShake *= Math.exp(-9 * dt);
    }

    this.camera.lookAt(_camLookTarget);
  }

  private emitHud(): void {
    const px = this.controlMode === 'driving' ? this.carX : this.playerX;
    const pz = this.controlMode === 'driving' ? this.carZ : this.playerZ;
    const pHeading = this.controlMode === 'driving' ? this.carHeading : this.playerHeading;
    const speedKmh =
      this.controlMode === 'driving' ? Math.round(Math.hypot(this.carVx, this.carVz) * 3.6) : Math.round(this.playerSpeed * 3.6);

    const tx = this.currentMission.type === 'enter_car' ? this.carX : this.currentMission.targetX;
    const tz = this.currentMission.type === 'enter_car' ? this.carZ : this.currentMission.targetZ;
    const dist = Math.round(Math.hypot(px - tx, pz - tz));

    const nearest = this.controlMode === 'on_foot' ? this.findNearestEnterableCar() : null;
    const interactPrompt = nearest
      ? nearest.kind === 'kitt'
        ? 'F Enter K.I.T.T.'
        : `F Hijack ${nearest.agent.rig.displayName}`
      : null;

    const canInteractCar =
      this.controlMode === 'driving'
        ? Math.hypot(this.carVx, this.carVz) * 3.6 <= 45
        : nearest !== null;

    // Gear & RPM snapshot
    const absSpeed = Math.hypot(this.carVx, this.carVz);
    const fx = Math.sin(this.carHeading);
    const fz = Math.cos(this.carHeading);
    const fwdVel = this.carVx * fx + this.carVz * fz;
    let gear = 'N';
    let rpmRatio = 0.08;
    if (fwdVel < -0.5) {
      gear = 'R';
      rpmRatio = Math.min(1, 0.2 + speedKmh / 65);
    } else if (absSpeed * 3.6 > 1.5) {
      const gearBounds = [0, 34, 64, 96, 128, 156, 200];
      let gIdx = 1;
      for (let i = 1; i <= 6; i++) {
        if (speedKmh >= gearBounds[i - 1]) gIdx = i;
      }
      gear = String(gIdx);
      rpmRatio = THREE.MathUtils.clamp(
        0.28 + ((speedKmh - gearBounds[gIdx - 1]) / (gearBounds[gIdx] - gearBounds[gIdx - 1])) * 0.68,
        0.2,
        1.0,
      );
    }

    const kittVoice = this.audio.getKittVoiceState();
    this.onHudUpdate({
      gameMode: this.gameMode,
      controlMode: this.controlMode,
      speedKmh,
      rpmRatio,
      gear,
      isDrifting: this.isDrifting,
      driftScore: this.driftScore,
      driftCombo: this.driftCombo,
      headlightsOn: this.headlightsOn,
      canInteractCar,
      interactPrompt,
      activeVehicleName: this.drivenTraffic ? this.drivenTraffic.rig.displayName : 'K.I.T.T.',
      isDrivingKitt: this.drivenTraffic === null,
      playerKnockedDown: this.playerKnockedDown,
      knockFlash: this.knockFlash,
      stamina: this.stamina,
      turboCharge: this.turboCharge,
      turboActive: this.turboActiveTimer > 0,
      skiMode: this.skiMode,
      spmMode: this.spmMode,
      scanMode: this.scanMode,
      scanResult: this.evaluateScan().result,
      laserActive: this.laserActiveTimer > 0,
      laserCharge: this.laserCharge,
      kittDamage: this.kittDamage,
      wreckedCount: this.traffic.getWreckedCount(),
      kittSpeaking: kittVoice.speaking,
      kittSubtitle: kittVoice.subtitle,
      kittSummoning: this.kittSummoning,
      playerAction: this.playerAction,
      muted: this.audio.isMuted(),
      streetName: getNearestStreetName(px, pz),
      districtName: getDistrictName(px, pz),
      missionTitle: this.currentMission.title,
      missionObjective: this.currentMission.objective,
      missionDistance: dist,
      missionCompletedCount: this.missionCompletedCount,
      missionFlashText: this.missionFlashText,
      playerX: px,
      playerZ: pz,
      playerHeading: pHeading,
      cameraYaw: this.camYaw,
      targetX: tx,
      targetZ: tz,
      carX: this.kittX,
      carZ: this.kittZ,
      carHeading: this.kittHeading,
      trafficBlips: this.traffic.getBlips(),
      webglError: this.webglError,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.isDisposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private readonly tick = () => {
    if (this.isDisposed) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    // Silent adaptive 60 FPS governor: smoothly tunes reflection stride & pixel ratio if a GPU struggles
    if (!this.isSoftwareGl && this.gameMode === 'playing') {
      this.avgFrameMs = this.avgFrameMs * 0.92 + Math.min(rawDt * 1000, 100) * 0.08;
      this.perfSampleTimer += dt;
      if (this.perfSampleTimer > 1.25) {
        this.perfSampleTimer = 0;
        if (this.avgFrameMs > 22 && this.perfTier === 0) {
          this.perfTier = 1;
          this.city.setReflectionQuality(2, true);
          const w = Math.max(this.container.clientWidth, 320);
          const h = Math.max(this.container.clientHeight, 240);
          this.renderer.setPixelRatio(1);
          this.renderer.setSize(w, h);
          if (this.composer) this.composer.setSize(w, h);
        } else if (this.avgFrameMs > 28 && this.perfTier === 1) {
          this.perfTier = 2;
          this.city.setReflectionQuality(3, false);
          if (this.bloomPass) {
            const w = Math.max(this.container.clientWidth, 320);
            const h = Math.max(this.container.clientHeight, 240);
            this.bloomPass.resolution.set(Math.floor(w / 4), Math.floor(h / 4));
          }
        }
      }
    }

    // Advance city signals, clouds, dust motes (keep HDR sky centered on camera!)
    this.city.update(this.elapsed, dt, this.camera.position.x, this.camera.position.z);
    this.beacon.update(this.elapsed);

    // Update vehicle & player physics + K.I.T.T. sweeping red scanner, SPM & Turbo flames
    const carMetrics = this.updateCarPhysics(dt);
    this.car.updateKittEffects(this.elapsed, this.turboActiveTimer > 0, this.spmMode && !this.drivenTraffic, this.scanMode);
    if (this.gameMode === 'playing' && this.controlMode === 'on_foot') {
      this.updatePlayerPhysics(dt);
    }

    // Update autonomous AI traffic
    this.traffic.update(dt, this.carX, this.carZ, this.playerX, this.playerZ, this.controlMode === 'on_foot');

    // Tactical scanner sonar lock ping when acquiring a new target
    if (this.scanMode && this.gameMode === 'playing') {
      this.scanPingCooldown = Math.max(0, this.scanPingCooldown - dt);
      const { result, targetKey } = this.evaluateScan();
      if (result.targetName && targetKey !== this.lastScanTargetKey) {
        this.lastScanTargetKey = targetKey;
        if (this.scanPingCooldown <= 0) {
          this.audio.playScanLockPing();
          this.scanPingCooldown = 2.0;
        }
      } else if (!result.targetName) {
        this.lastScanTargetKey = '';
      }
    }

    // Update drift smoke particles, metallic sparks & vehicle damage plumes
    this.updateParticles(dt);

    // Mission progression & flash message timer
    if (this.gameMode === 'playing') {
      this.checkMissionProgress();
    }
    if (this.missionFlashTimer > 0) {
      this.missionFlashTimer -= dt;
      if (this.missionFlashTimer <= 0) {
        this.missionFlashText = null;
      }
    }

    // Audio synthesis update (includes gear, speed, iconic K.I.T.T. turbine, scanner voice & Super Pursuit Mode)
    const carSpeedKmh = Math.hypot(this.carVx, this.carVz) * 3.6;
    this.audio.update(
      dt,
      this.gameMode === 'playing',
      this.controlMode === 'driving',
      carMetrics.rpmRatio,
      carMetrics.throttle,
      carMetrics.driftIntensity,
      this.playerSpeed,
      carMetrics.gear,
      carSpeedKmh,
      this.turboActiveTimer > 0,
      this.spmMode && !this.drivenTraffic,
      !this.drivenTraffic,
      this.scanMode,
    );

    // Smooth camera
    this.updateCamera(dt);

    // Render frame (GPU uses EffectComposer + HDR Emissive Bloom + Volumetric Sun Rays & Filmic Grade; software GL renders directly)
    const turboGlow = this.turboActiveTimer > 0 ? Math.min(1, this.turboActiveTimer / 0.45) : 0;
    if (this.bloomPass) {
      this.bloomPass.strength = THREE.MathUtils.damp(
        this.bloomPass.strength,
        0.48 + turboGlow * 0.28,
        8,
        dt,
      );
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uTime.value = this.elapsed;
      this.gradePass.uniforms.uTurboGlow.value = THREE.MathUtils.damp(
        this.gradePass.uniforms.uTurboGlow.value,
        turboGlow,
        9,
        dt,
      );
      if (this.perfTier < 2) {
        _sunWorldPos.copy(this.camera.position).addScaledVector(this.city.sunDirection, 420);
        _sunProj.copy(_sunWorldPos).project(this.camera);
        this.camera.getWorldDirection(_camFwd);
        const sunFacing = Math.max(0, _camFwd.dot(this.city.sunDirection));
        const sx = _sunProj.x * 0.5 + 0.5;
        const sy = _sunProj.y * 0.5 + 0.5;
        const offscreenFade = 1.0 - THREE.MathUtils.smoothstep(Math.hypot(sx - 0.5, sy - 0.5), 0.55, 1.35);
        const targetVis = _sunProj.z < 1.0 ? Math.pow(sunFacing, 1.8) * offscreenFade : 0;
        this.gradePass.uniforms.uSunScreenPos.value.set(sx, sy);
        this.gradePass.uniforms.uSunVisibility.value = THREE.MathUtils.damp(
          this.gradePass.uniforms.uSunVisibility.value,
          targetVis,
          6,
          dt,
        );
      } else {
        this.gradePass.uniforms.uSunVisibility.value = 0;
      }
    }
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Emit throttled HUD snapshot (~20Hz)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.isDisposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.removeEventListener('wheel', this.onWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.audio.dispose();
    this.city.dispose();
    this.textures.dispose();
    this.skidGeo.dispose();
    this.skidMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
