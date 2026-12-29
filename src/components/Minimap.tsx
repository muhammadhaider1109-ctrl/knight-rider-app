import { useEffect, useRef } from 'react';
import { BLOCK_CENTERS, BLOCK_SIZE, CITY_HALF_EXTENT, ROAD_CENTERS, ROAD_WIDTH } from '../game/constants';
import type { MinimapBlip, PlayerControlMode } from '../game/types';

interface MinimapProps {
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraYaw: number;
  targetX: number;
  targetZ: number;
  carX: number;
  carZ: number;
  controlMode: PlayerControlMode;
  trafficBlips: MinimapBlip[];
  size?: number;
}

export function Minimap({
  playerX,
  playerZ,
  playerHeading,
  cameraYaw,
  targetX,
  targetZ,
  carX,
  carZ,
  controlMode,
  trafficBlips,
  size = 164,
}: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = size * dpr;
      canvas.height = size * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 4;
    const scale = 0.72 * (size / 164); // pixels per world meter

    ctx.clearRect(0, 0, size, size);

    // Clip to circular radar mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    // Base water/bay backdrop
    ctx.fillStyle = '#181c26';
    ctx.fillRect(0, 0, size, size);

    // Rotate map so camera forward (-sin(camYaw), -cos(camYaw)) points UP on radar
    // World coordinates -> map coordinates rotated by +cameraYaw around player
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(cameraYaw);
    ctx.scale(scale, scale);
    ctx.translate(-playerX, -playerZ);

    // City landmass / asphalt apron
    ctx.fillStyle = '#2d313a';
    const apron = CITY_HALF_EXTENT + 10;
    ctx.fillRect(-apron, -apron, apron * 2, apron * 2);

    // City road grid highlight
    ctx.fillStyle = '#3d424e';
    for (let i = 0; i < ROAD_CENTERS.length; i++) {
      const r = ROAD_CENTERS[i];
      ctx.fillRect(-apron, r - ROAD_WIDTH / 2, apron * 2, ROAD_WIDTH);
      ctx.fillRect(r - ROAD_WIDTH / 2, -apron, ROAD_WIDTH, apron * 2);
    }

    // City blocks
    for (let bx = 0; bx < BLOCK_CENTERS.length; bx++) {
      for (let bz = 0; bz < BLOCK_CENTERS.length; bz++) {
        const x = BLOCK_CENTERS[bx];
        const z = BLOCK_CENTERS[bz];
        // Midtown central plaza slightly warmer green-stone
        ctx.fillStyle = bx === 2 && bz === 2 ? '#3e4a42' : '#23262e';
        ctx.fillRect(x - BLOCK_SIZE / 2, z - BLOCK_SIZE / 2, BLOCK_SIZE, BLOCK_SIZE);
      }
    }

    // Subtle traffic vehicle blips
    ctx.fillStyle = 'rgba(218, 224, 232, 0.55)';
    for (let i = 0; i < trafficBlips.length; i++) {
      const t = trafficBlips[i];
      ctx.beginPath();
      ctx.arc(t.x, t.z, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Parked sports car marker when player is walking on foot
    if (controlMode === 'on_foot') {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#fff5f5';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(carX, carZ, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();

    // Compute target marker position in rotated screen space (clamped to inner rim if far away)
    const dx = targetX - playerX;
    const dz = targetZ - playerZ;
    const cos = Math.cos(cameraYaw);
    const sin = Math.sin(cameraYaw);
    const rx = (dx * cos - dz * sin) * scale;
    const ry = (dx * sin + dz * cos) * scale;
    const distPx = Math.hypot(rx, ry);
    const clampR = radius - 10;
    const mx = distPx > clampR ? cx + (rx / distPx) * clampR : cx + rx;
    const my = distPx > clampR ? cy + (ry / distPx) * clampR : cy + ry;

    // Golden objective blip
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#181410';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, distPx > clampR ? 5.2 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Center player chevron (pointing along playerHeading relative to cameraYaw)
    const relAngle = Math.PI - playerHeading + cameraYaw;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(relAngle);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#121318';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(6.2, 6.2);
    ctx.lineTo(0, 3.2);
    ctx.lineTo(-6.2, 6.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer subtle metallic bezel ring
    ctx.strokeStyle = 'rgba(248, 240, 228, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating cardinal North indicator on rim
    const nX = cx + Math.sin(cameraYaw) * (radius - 1);
    const nY = cy - Math.cos(cameraYaw) * (radius - 1);
    ctx.fillStyle = '#16141a';
    ctx.beginPath();
    ctx.arc(nX, nY, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f59e0b';
    ctx.font = '700 9px Oxanium, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nX, nY + 0.5);
  }, [playerX, playerZ, playerHeading, cameraYaw, targetX, targetZ, carX, carZ, controlMode, trafficBlips, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="block rounded-full shadow-lg"
      aria-label="City radar minimap"
    />
  );
}
