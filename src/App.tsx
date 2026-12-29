/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { CAR_SPAWN, CORE_MISSIONS } from './game/constants';
import { SolsticeGameEngine } from './game/engine';
import type { HudSnapshot, PlayerActionKind } from './game/types';

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    navigator.maxTouchPoints > 0 ||
    window.innerWidth < 900
  );
}

const INITIAL_HUD: HudSnapshot = {
  gameMode: 'title',
  controlMode: 'driving',
  speedKmh: 0,
  rpmRatio: 0.08,
  gear: 'N',
  isDrifting: false,
  driftScore: 0,
  driftCombo: 0,
  headlightsOn: true,
  canInteractCar: true,
  interactPrompt: null,
  activeVehicleName: 'K.I.T.T.',
  isDrivingKitt: true,
  playerKnockedDown: false,
  knockFlash: 0,
  stamina: 1,
  turboCharge: 1,
  turboActive: false,
  skiMode: false,
  spmMode: false,
  scanMode: false,
  scanResult: {
    active: false,
    targetName: null,
    targetDistance: 0,
    targetSpeedKmh: 0,
    targetIntegrity: 100,
    targetStatus: 'CLEAR',
    nearbyCount: 0,
    wreckedNearby: 0,
  },
  laserActive: false,
  laserCharge: 1,
  kittDamage: 0,
  wreckedCount: 0,
  kittSpeaking: false,
  kittSubtitle: null,
  kittSummoning: false,
  playerAction: 'none',
  muted: false,
  streetName: 'Sunset Blvd',
  districtName: 'Solstice Midtown',
  missionTitle: CORE_MISSIONS[0].title,
  missionObjective: CORE_MISSIONS[0].objective,
  missionDistance: 135,
  missionCompletedCount: 0,
  missionFlashText: null,
  playerX: CAR_SPAWN.x,
  playerZ: CAR_SPAWN.z,
  playerHeading: CAR_SPAWN.heading,
  cameraYaw: CAR_SPAWN.heading,
  targetX: CORE_MISSIONS[0].targetX,
  targetZ: CORE_MISSIONS[0].targetZ,
  carX: CAR_SPAWN.x,
  carZ: CAR_SPAWN.z,
  carHeading: CAR_SPAWN.heading,
  trafficBlips: [],
  webglError: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SolsticeGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [touchControlsEnabled, setTouchControlsEnabled] = useState<boolean>(detectTouchDevice);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new SolsticeGameEngine(el, setHud);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startGame();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleToggleHeadlights = useCallback(() => {
    engineRef.current?.toggleHeadlights();
  }, []);

  const handleTurboBoost = useCallback(() => {
    engineRef.current?.triggerTurboBoost();
  }, []);

  const handleToggleSkiMode = useCallback(() => {
    engineRef.current?.toggleSkiMode();
  }, []);

  const handleSummonKitt = useCallback(() => {
    engineRef.current?.summonKitt();
  }, []);

  const handleTalkKitt = useCallback(() => {
    engineRef.current?.talkToKitt();
  }, []);

  const handleToggleTouchControls = useCallback(() => {
    engineRef.current?.clearVirtualInputs();
    setTouchControlsEnabled((v) => !v);
  }, []);

  const handleEnterExitCar = useCallback(() => {
    engineRef.current?.toggleEnterExitCar();
  }, []);

  const handleVirtualInput = useCallback((code: string, active: boolean) => {
    engineRef.current?.setVirtualInput(code, active);
  }, []);

  const handleVirtualJoystick = useCallback((x: number, y: number, active: boolean) => {
    engineRef.current?.setVirtualJoystick(x, y, active);
  }, []);

  const handleClearVirtualInputs = useCallback(() => {
    engineRef.current?.clearVirtualInputs();
  }, []);

  const handleJump = useCallback(() => {
    engineRef.current?.triggerJump();
  }, []);

  const handlePlayerAction = useCallback((action: PlayerActionKind) => {
    engineRef.current?.triggerPlayerAction(action);
  }, []);

  const handleFireLaser = useCallback(() => {
    engineRef.current?.triggerLaser();
  }, []);

  const handleToggleSpmMode = useCallback(() => {
    engineRef.current?.toggleSpmMode();
  }, []);

  const handleToggleScanMode = useCallback(() => {
    engineRef.current?.toggleScanMode();
  }, []);

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#16111c]">
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />
      <Hud
        hud={hud}
        touchControlsEnabled={touchControlsEnabled}
        onToggleTouchControls={handleToggleTouchControls}
        onStart={handleStart}
        onToggleMute={handleToggleMute}
        onToggleHeadlights={handleToggleHeadlights}
        onTurboBoost={handleTurboBoost}
        onToggleSkiMode={handleToggleSkiMode}
        onSummonKitt={handleSummonKitt}
        onTalkKitt={handleTalkKitt}
        onEnterExitCar={handleEnterExitCar}
        onVirtualInput={handleVirtualInput}
        onVirtualJoystick={handleVirtualJoystick}
        onClearVirtualInputs={handleClearVirtualInputs}
        onJump={handleJump}
        onPlayerAction={handlePlayerAction}
        onFireLaser={handleFireLaser}
        onToggleSpmMode={handleToggleSpmMode}
        onToggleScanMode={handleToggleScanMode}
      />
    </main>
  );
}
