export type GameMode = 'title' | 'playing';
export type PlayerControlMode = 'driving' | 'on_foot';
export type PlayerActionKind = 'none' | 'roll' | 'kick' | 'comlink' | 'wave' | 'knockdown' | 'getup';

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
  isSidewalk?: boolean;
}

export interface MissionDef {
  id: string;
  title: string;
  objective: string;
  type: 'reach_car' | 'exit_car' | 'reach_foot' | 'enter_car' | 'speed_run';
  targetX: number;
  targetZ: number;
  radius: number;
  targetSpeedKmh?: number;
  district: string;
}

export interface MinimapBlip {
  x: number;
  z: number;
  heading: number;
  kind: 'traffic' | 'car';
}

export interface ScanResult {
  active: boolean;
  targetName: string | null;
  targetDistance: number;
  targetSpeedKmh: number;
  targetIntegrity: number; // 0..100
  targetStatus: 'NOMINAL' | 'DAMAGED' | 'DISABLED' | 'CLEAR';
  nearbyCount: number;
  wreckedNearby: number;
}

export interface HudSnapshot {
  gameMode: GameMode;
  controlMode: PlayerControlMode;
  speedKmh: number;
  rpmRatio: number; // 0..1
  gear: string; // 'R', 'N', '1'..'6'
  isDrifting: boolean;
  driftScore: number;
  driftCombo: number;
  headlightsOn: boolean;
  canInteractCar: boolean;
  interactPrompt: string | null;
  activeVehicleName: string;
  isDrivingKitt: boolean;
  playerKnockedDown: boolean;
  knockFlash: number; // 0..1
  stamina: number; // 0..1
  turboCharge: number; // 0..1
  turboActive: boolean;
  skiMode: boolean;
  spmMode: boolean;
  scanMode: boolean;
  scanResult: ScanResult;
  laserActive: boolean;
  laserCharge: number; // 0..1
  kittDamage: number; // 0..1
  wreckedCount: number;
  kittSpeaking: boolean;
  kittSubtitle: string | null;
  kittSummoning: boolean;
  playerAction: PlayerActionKind;
  muted: boolean;
  streetName: string;
  districtName: string;
  missionTitle: string;
  missionObjective: string;
  missionDistance: number;
  missionCompletedCount: number;
  missionFlashText: string | null;
  // Player world state for crisp canvas minimap
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraYaw: number;
  targetX: number;
  targetZ: number;
  carX: number;
  carZ: number;
  carHeading: number;
  trafficBlips: MinimapBlip[];
  webglError: string | null;
}

export type TrafficPhase = 'ns_green' | 'ns_yellow' | 'ew_green' | 'ew_yellow';

export interface TrafficSignal {
  ix: number;
  iz: number;
  x: number;
  z: number;
  timer: number;
  offset: number;
  phase: TrafficPhase;
  updateLights: (phase: TrafficPhase) => void;
}
