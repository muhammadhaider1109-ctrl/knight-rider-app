import * as THREE from 'three';
import { LANE_OFFSET, ROAD_CENTERS, ROAD_WIDTH } from './constants';
import { createTrafficCar, type TrafficCarRig } from './models';
import type { CityWorld } from './city';
import type { MinimapBlip } from './types';

type Axis = 'x' | 'z';

export interface TrafficAgent {
  rig: TrafficCarRig;
  x: number;
  z: number;
  heading: number;
  speed: number;
  cruiseSpeed: number;
  axis: Axis;
  dir: 1 | -1; // travel direction along active axis
  roadIdx: number; // index into ROAD_CENTERS
  lastIntersectionKey: string;
  isTurning: boolean;
  turnT: number;
  turnStartX: number;
  turnStartZ: number;
  turnCtrlX: number;
  turnCtrlZ: number;
  turnEndX: number;
  turnEndZ: number;
  targetAxis: Axis;
  targetDir: 1 | -1;
  targetRoadIdx: number;
  braking: boolean;
  state: 'ai' | 'parked' | 'player' | 'wrecked';
  variant: 'sedan' | 'suv' | 'coupe' | 'pickup';
  bumpVx: number;
  bumpVz: number;
  damage: number; // 0..1 visible collision / laser damage
  hitSideSign: number;
  hitFront: boolean;
  smokeTimer: number;
  hazardTimer: number;
}

const TRAFFIC_COLORS = [
  0xc2c8d0, // metallic liquid silver
  0x182334, // midnight navy metallic
  0x591922, // deep crimson burgundy
  0x1c352b, // dark british racing green
  0x363b44, // magnetic gunmetal gray
  0xd8d8d2, // pearl glacier white
  0x6b5a46, // champagne titanium bronze
  0x14161a, // obsidian jet black
  0x2e455c, // steel slate blue
  0x7a7e84, // pewter graphite
  0x8b4528, // burnt copper metallic
  0x222630, // carbon shadow
];

const VARIANTS: Array<'sedan' | 'suv' | 'coupe' | 'pickup'> = ['sedan', 'suv', 'coupe', 'pickup'];

export class TrafficSystem {
  public readonly group = new THREE.Group();
  public readonly agents: TrafficAgent[] = [];

  constructor(private readonly city: CityWorld, contactShadowTex: THREE.Texture, grilleMap: THREE.Texture) {
    // Spawn 15 autonomous vehicles nicely distributed across the road grid
    const totalCars = 15;
    for (let i = 0; i < totalCars; i++) {
      const axis: Axis = i % 2 === 0 ? 'x' : 'z';
      const dir: 1 | -1 = Math.floor(i / 2) % 2 === 0 ? 1 : -1;
      const roadIdx = (i % 4) + 1; // focus on busy inner downtown avenues (indices 1..4)
      const roadCenter = ROAD_CENTERS[roadIdx];
      const offsetAlongCross = ((i * 53) % 240) - 120;

      // Right-hand lane math (forward = (sin h, 0, cos h)):
      // Moving +X (h = PI/2) -> right side is +Z
      // Moving -X (h = -PI/2) -> right side is -Z
      // Moving +Z (h = 0) -> right side is -X
      // Moving -Z (h = PI) -> right side is +X
      let x = 0;
      let z = 0;
      let heading = 0;
      if (axis === 'x') {
        x = offsetAlongCross;
        z = roadCenter + dir * LANE_OFFSET;
        heading = dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        z = offsetAlongCross;
        x = roadCenter - dir * LANE_OFFSET;
        heading = dir === 1 ? 0 : Math.PI;
      }

      // Keep clear of hero car initial spawn point on Sunset Blvd
      if (Math.hypot(x - 42, z - (-31 - LANE_OFFSET)) < 22) {
        x -= 48;
      }

      const variant = VARIANTS[i % VARIANTS.length];
      const rig = createTrafficCar(
        variant,
        TRAFFIC_COLORS[i % TRAFFIC_COLORS.length],
        contactShadowTex,
        grilleMap,
      );
      rig.root.position.set(x, 0, z);
      rig.root.rotation.y = heading;
      this.group.add(rig.root);

      this.agents.push({
        rig,
        x,
        z,
        heading,
        speed: 9 + (i % 4) * 1.4,
        cruiseSpeed: 10.5 + (i % 4) * 1.6,
        axis,
        dir,
        roadIdx,
        lastIntersectionKey: '',
        isTurning: false,
        turnT: 0,
        turnStartX: 0,
        turnStartZ: 0,
        turnCtrlX: 0,
        turnCtrlZ: 0,
        turnEndX: 0,
        turnEndZ: 0,
        targetAxis: axis,
        targetDir: dir,
        targetRoadIdx: roadIdx,
        braking: false,
        state: 'ai',
        variant,
        bumpVx: 0,
        bumpVz: 0,
        damage: 0,
        hitSideSign: 1,
        hitFront: true,
        smokeTimer: 0,
        hazardTimer: 0,
      });
    }
  }

  public applyDamage(agent: TrafficAgent, amount: number, hitWorldX: number, hitWorldZ: number): boolean {
    if (agent.state === 'player') return false;
    const wasWrecked = agent.state === 'wrecked';
    agent.damage = Math.min(1, agent.damage + amount);

    // Compute impact side & front/rear orientation relative to vehicle heading
    const dx = hitWorldX - agent.x;
    const dz = hitWorldZ - agent.z;
    const cosH = Math.cos(agent.heading);
    const sinH = Math.sin(agent.heading);
    const localX = dx * cosH - dz * sinH;
    const localZ = dx * sinH + dz * cosH;
    agent.hitSideSign = localX >= 0 ? -1 : 1;
    agent.hitFront = localZ >= 0;

    agent.rig.applyDamageVisual(agent.damage, agent.hitSideSign, agent.hitFront);

    if (agent.damage >= 0.8 && !wasWrecked) {
      agent.state = 'wrecked';
      agent.speed = 0;
      agent.isTurning = false;
      return true;
    }
    return false;
  }

  public getWreckedCount(): number {
    let count = 0;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].state === 'wrecked') count++;
    }
    return count;
  }

  private getLaneCoord(axis: Axis, roadIdx: number, dir: 1 | -1): number {
    const center = ROAD_CENTERS[roadIdx];
    return axis === 'x' ? center + dir * LANE_OFFSET : center - dir * LANE_OFFSET;
  }

  update(
    dt: number,
    playerCarX: number,
    playerCarZ: number,
    playerFootX: number,
    playerFootZ: number,
    isOnFoot: boolean,
  ): void {
    const stopLineDist = ROAD_WIDTH * 0.5 + 3.2;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.state === 'player') continue;

      // Apply residual physical knockback impulse from vehicle collisions
      if (Math.abs(a.bumpVx) > 0.05 || Math.abs(a.bumpVz) > 0.05) {
        a.x += a.bumpVx * dt;
        a.z += a.bumpVz * dt;
        const damp = Math.exp(-5.5 * dt);
        a.bumpVx *= damp;
        a.bumpVz *= damp;
      }

      if (a.state === 'parked' || a.state === 'wrecked') {
        a.speed = 0;
        a.braking = false;
        a.rig.root.position.set(a.x, 0, a.z);
        a.rig.root.rotation.y = a.heading;
        if (a.state === 'wrecked') {
          a.hazardTimer += dt;
          const blinkOn = Math.floor(a.hazardTimer * 2.4) % 2 === 0;
          a.rig.setHazardBlink(blinkOn);
        } else {
          a.rig.setBraking(false);
        }
        continue;
      }

      let targetSpeed = a.cruiseSpeed;
      const fx = Math.sin(a.heading);
      const fz = Math.cos(a.heading);

      // 1. Safe following distance behind player car & other traffic (realistic reaction to pedestrians!)
      const checkObstacle = (ox: number, oz: number, minGap: number, sideLimit = 3.0) => {
        const dx = ox - a.x;
        const dz = oz - a.z;
        const forwardDist = dx * fx + dz * fz;
        const sideDist = Math.abs(-dx * fz + dz * fx);
        if (forwardDist > 0.5 && forwardDist < minGap && sideDist < sideLimit) {
          targetSpeed = Math.min(targetSpeed, forwardDist < 7.2 ? 0 : a.cruiseSpeed * 0.42);
        }
      };

      checkObstacle(playerCarX, playerCarZ, 13.5);
      if (isOnFoot) {
        // Brakes slightly when pedestrian stands directly in lane, but momentum carries through like GTA!
        checkObstacle(playerFootX, playerFootZ, 8.2, 1.85);
      }

      for (let j = 0; j < this.agents.length; j++) {
        if (i === j || this.agents[j].state === 'player') continue;
        checkObstacle(this.agents[j].x, this.agents[j].z, 13.5);
      }

      // 2. If executing a smooth intersection turn
      if (a.isTurning) {
        a.speed = THREE.MathUtils.lerp(a.speed, Math.min(targetSpeed, 7.2), Math.min(1, dt * 4.5));
        a.braking = a.speed < 2.2;
        const turnArcLen = 14.5;
        a.turnT += (a.speed * dt) / turnArcLen;

        if (a.turnT >= 1) {
          a.isTurning = false;
          a.axis = a.targetAxis;
          a.dir = a.targetDir;
          a.roadIdx = a.targetRoadIdx;
          a.x = a.turnEndX;
          a.z = a.turnEndZ;
          a.heading =
            a.axis === 'x'
              ? a.dir === 1
                ? Math.PI / 2
                : -Math.PI / 2
              : a.dir === 1
                ? 0
                : Math.PI;
        } else {
          const t = a.turnT;
          const u = 1 - t;
          const nx = u * u * a.turnStartX + 2 * u * t * a.turnCtrlX + t * t * a.turnEndX;
          const nz = u * u * a.turnStartZ + 2 * u * t * a.turnCtrlZ + t * t * a.turnEndZ;
          const tx = 2 * u * (a.turnCtrlX - a.turnStartX) + 2 * t * (a.turnEndX - a.turnCtrlX);
          const tz = 2 * u * (a.turnCtrlZ - a.turnStartZ) + 2 * t * (a.turnEndZ - a.turnCtrlZ);
          a.x = nx;
          a.z = nz;
          a.heading = Math.atan2(tx, tz);
        }
      } else {
        // 3. Check upcoming intersection traffic signal & edge wraparound
        const currPos = a.axis === 'x' ? a.x : a.z;
        for (let k = 0; k < ROAD_CENTERS.length; k++) {
          const crossCenter = ROAD_CENTERS[k];
          const distAhead = (crossCenter - currPos) * a.dir;

          if (distAhead > 6.5 && distAhead < 22.0) {
            const ix = a.axis === 'x' ? k : a.roadIdx;
            const iz = a.axis === 'x' ? a.roadIdx : k;
            const key = `${ix}_${iz}`;
            const sig = this.city.getSignalAt(ix, iz);

            // Stop smoothly behind the stop bar on red/yellow light
            if (sig) {
              const isGreen = a.axis === 'x' ? sig.phase === 'ew_green' : sig.phase === 'ns_green';
              if (!isGreen && distAhead > stopLineDist - 1.5 && distAhead < stopLineDist + 8.5) {
                targetSpeed = 0;
              } else if (isGreen && distAhead < stopLineDist + 1.4 && a.lastIntersectionKey !== key) {
                // Decide whether to turn smoothly onto the cross avenue or continue straight
                a.lastIntersectionKey = key;
                const mustTurn = (a.dir === 1 && k === 5) || (a.dir === -1 && k === 0);
                if (mustTurn || Math.random() < 0.34) {
                  const newAxis: Axis = a.axis === 'x' ? 'z' : 'x';
                  let newDir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
                  if (a.roadIdx === 0) newDir = 1;
                  if (a.roadIdx === 5) newDir = -1;

                  const endLane = this.getLaneCoord(newAxis, k, newDir);
                  const exitDist = ROAD_WIDTH * 0.5 + 2.2;

                  a.isTurning = true;
                  a.turnT = 0;
                  a.turnStartX = a.x;
                  a.turnStartZ = a.z;
                  if (newAxis === 'z') {
                    a.turnCtrlX = endLane;
                    a.turnCtrlZ = a.z;
                    a.turnEndX = endLane;
                    a.turnEndZ = ROAD_CENTERS[a.roadIdx] + newDir * exitDist;
                  } else {
                    a.turnCtrlX = a.x;
                    a.turnCtrlZ = endLane;
                    a.turnEndX = ROAD_CENTERS[a.roadIdx] + newDir * exitDist;
                    a.turnEndZ = endLane;
                  }
                  a.targetAxis = newAxis;
                  a.targetDir = newDir;
                  a.targetRoadIdx = k;
                }
              }
            } else if ((a.dir === 1 && k === 5) || (a.dir === -1 && k === 0)) {
              // At outer avenue edge intersections without signals, gracefully turn inward onto perimeter road
              if (distAhead < stopLineDist + 1.6 && a.lastIntersectionKey !== key) {
                a.lastIntersectionKey = key;
                const newAxis: Axis = a.axis === 'x' ? 'z' : 'x';
                const newDir: 1 | -1 = a.roadIdx >= 3 ? -1 : 1;
                const endLane = this.getLaneCoord(newAxis, k, newDir);
                const exitDist = ROAD_WIDTH * 0.5 + 2.2;
                a.isTurning = true;
                a.turnT = 0;
                a.turnStartX = a.x;
                a.turnStartZ = a.z;
                if (newAxis === 'z') {
                  a.turnCtrlX = endLane;
                  a.turnCtrlZ = a.z;
                  a.turnEndX = endLane;
                  a.turnEndZ = ROAD_CENTERS[a.roadIdx] + newDir * exitDist;
                } else {
                  a.turnCtrlX = a.x;
                  a.turnCtrlZ = endLane;
                  a.turnEndX = ROAD_CENTERS[a.roadIdx] + newDir * exitDist;
                  a.turnEndZ = endLane;
                }
                a.targetAxis = newAxis;
                a.targetDir = newDir;
                a.targetRoadIdx = k;
              }
            }
          }
        }

        // Smooth acceleration / braking response
        const accelRate = targetSpeed < a.speed ? 6.5 : 3.2;
        a.speed = THREE.MathUtils.lerp(a.speed, targetSpeed, Math.min(1, dt * accelRate));
        a.braking = targetSpeed < 0.5 || a.speed - targetSpeed > 2.2;

        a.x += fx * a.speed * dt;
        a.z += fz * a.speed * dt;

        // Safety clamp loop if car reaches perimeter edge
        if (Math.abs(a.x) > 162 || Math.abs(a.z) > 162) {
          a.dir = (a.dir * -1) as 1 | -1;
          a.heading =
            a.axis === 'x'
              ? a.dir === 1
                ? Math.PI / 2
                : -Math.PI / 2
              : a.dir === 1
                ? 0
                : Math.PI;
          if (a.axis === 'x') {
            a.x = Math.sign(a.x) * 158;
            a.z = this.getLaneCoord('x', a.roadIdx, a.dir);
          } else {
            a.z = Math.sign(a.z) * 158;
            a.x = this.getLaneCoord('z', a.roadIdx, a.dir);
          }
          a.lastIntersectionKey = '';
        }
      }

      // Sync visual transform & wheels
      a.rig.root.position.set(a.x, 0, a.z);
      a.rig.root.rotation.y = a.heading;
      a.rig.setBraking(a.braking);
      for (let w = 0; w < a.rig.wheels.length; w++) {
        a.rig.wheels[w].rotation.x += a.speed * dt * 2.75;
      }
    }
  }

  getBlips(): MinimapBlip[] {
    return this.agents
      .filter((a) => a.state !== 'player')
      .map((a) => ({
        x: a.x,
        z: a.z,
        heading: a.heading,
        kind: 'traffic',
      }));
  }
}
