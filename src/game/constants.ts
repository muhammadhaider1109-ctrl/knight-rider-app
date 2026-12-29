import type { MissionDef } from './types';

// Single source of truth for city grid geometry
export const BLOCK_SIZE = 44; // includes sidewalk perimeter
export const ROAD_WIDTH = 18;
export const SIDEWALK_WIDTH = 4.2;
export const SIDEWALK_HEIGHT = 0.14;
export const PITCH = BLOCK_SIZE + ROAD_WIDTH; // 62m between road centers
export const LANE_OFFSET = 4.3; // right-hand lane center from road center

// 6 roads per axis -> 5x5 playable downtown blocks
export const ROAD_INDICES = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5];
export const ROAD_CENTERS: number[] = ROAD_INDICES.map((k) => k * PITCH); // [-155, -93, -31, 31, 93, 155]
export const BLOCK_CENTERS: number[] = [-2, -1, 0, 1, 2].map((k) => k * PITCH); // [-124, -62, 0, 62, 124]

export const CITY_HALF_EXTENT = 164; // outer road edge
export const WORLD_PLAY_LIMIT = 162.5;

export const EW_STREET_NAMES = [
  'Crestline Way',
  'Harbor Pkwy',
  'Sunset Blvd',
  'Golden Row',
  'Mercer Ave',
  'Bayshore Blvd',
];

export const NS_STREET_NAMES = [
  'Pacific St',
  'Solstice Ave',
  'Grand Blvd',
  'Civic Dr',
  'Marina Way',
  'Obsidian Rd',
];

export function getDistrictName(x: number, z: number): string {
  if (z > 85) return 'Bayshore Waterfront';
  if (z < -85) return 'North Hills District';
  if (Math.abs(x) < 62 && Math.abs(z) < 62) return 'Solstice Midtown';
  if (x >= 62) return 'Marina Financial';
  return 'Sunset West';
}

export function getNearestStreetName(x: number, z: number): string {
  let minEwDist = Infinity;
  let ewIdx = 2;
  let minNsDist = Infinity;
  let nsIdx = 2;

  for (let i = 0; i < ROAD_CENTERS.length; i++) {
    const dZ = Math.abs(z - ROAD_CENTERS[i]);
    if (dZ < minEwDist) {
      minEwDist = dZ;
      ewIdx = i;
    }
    const dX = Math.abs(x - ROAD_CENTERS[i]);
    if (dX < minNsDist) {
      minNsDist = dX;
      nsIdx = i;
    }
  }

  return minEwDist <= minNsDist ? EW_STREET_NAMES[ewIdx] : NS_STREET_NAMES[nsIdx];
}

// Spawn hero car right on Sunset Blvd facing the golden sunset horizon (-X)
// Forward = (sin(h), 0, cos(h)); for h = -PI/2 forward is (-1, 0, 0) and right side is (0, 0, -1)
export const CAR_SPAWN = {
  x: 42,
  z: -31 - LANE_OFFSET,
  heading: -Math.PI / 2,
};

// Vehicle physics constants
export const CAR_PHYSICS = {
  maxSpeed: 50, // ~180 km/h
  maxReverseSpeed: 15,
  accel: 22,
  brakeDecel: 34,
  coastDecel: 5.5,
  steerSpeed: 2.35,
  normalGrip: 9.5,
  driftGrip: 2.1,
  driftBoostYaw: 0.42,
  wheelbase: 2.75,
  halfLength: 2.35,
  halfWidth: 1.04,
};

// On-foot player constants
export const PLAYER_PHYSICS = {
  walkSpeed: 4.8,
  sprintSpeed: 8.6,
  jumpSpeed: 6.4,
  gravity: 19.0,
  radius: 0.45,
  carInteractDist: 3.8,
};

// Traffic signal timing
export const SIGNAL_CYCLE = {
  green: 10.5,
  yellow: 2.5,
  total: 26.0, // (green + yellow) * 2
};

// Hand-crafted introductory mission sequence followed by endless city checkpoints
export const CORE_MISSIONS: MissionDef[] = [
  {
    id: 'harbor_plaza',
    title: 'Harbor Run',
    objective: 'Drive to the glowing checkpoint on Sunset Blvd',
    type: 'reach_car',
    targetX: -93,
    targetZ: -31 + LANE_OFFSET,
    radius: 7.5,
    district: 'Sunset West',
  },
  {
    id: 'park_and_exit',
    title: 'Step Out',
    objective: 'Stop at Skyline Tower & press F to exit your car',
    type: 'exit_car',
    targetX: -31 + LANE_OFFSET,
    targetZ: 31,
    radius: 8.5,
    district: 'Solstice Midtown',
  },
  {
    id: 'plaza_walk',
    title: 'Street Level',
    objective: 'Walk across the Midtown Plaza sidewalk to the beacon',
    type: 'reach_foot',
    targetX: 0,
    targetZ: 12,
    radius: 4.2,
    district: 'Solstice Midtown',
  },
  {
    id: 'back_to_wheel',
    title: 'Back to the Wheel',
    objective: 'Return to your sports car and press F to re-enter',
    type: 'enter_car',
    targetX: 0,
    targetZ: 0,
    radius: 4,
    district: 'Solstice Midtown',
  },
  {
    id: 'sunset_sprint',
    title: 'Golden Velocity',
    objective: 'Hit 140 km/h anywhere along the avenues',
    type: 'speed_run',
    targetX: 93,
    targetZ: -31 - LANE_OFFSET,
    radius: 10,
    targetSpeedKmh: 140,
    district: 'Marina Financial',
  },
];

export const FREE_ROAM_CHECKPOINTS: Array<{ x: number; z: number; title: string; district: string }> = [
  { x: 155, z: -31 - LANE_OFFSET, title: 'Eastside Overpass', district: 'Marina Financial' },
  { x: 93, z: 93 - LANE_OFFSET, title: 'Marina Promenade', district: 'Bayshore Waterfront' },
  { x: -31, z: 155 - LANE_OFFSET, title: 'Bayshore Turn', district: 'Bayshore Waterfront' },
  { x: -155, z: 31 + LANE_OFFSET, title: 'Pacific Curve', district: 'Sunset West' },
  { x: -93, z: -155 + LANE_OFFSET, title: 'Crestline Lookout', district: 'North Hills District' },
  { x: 31, z: -93 + LANE_OFFSET, title: 'Civic Intersection', district: 'North Hills District' },
  { x: 155, z: 155 - LANE_OFFSET, title: 'Harbor Point', district: 'Bayshore Waterfront' },
  { x: -155, z: -93 + LANE_OFFSET, title: 'Westgate Straight', district: 'North Hills District' },
];
