import { useEffect, useState } from 'react';
import { Flame, Gamepad2, HelpCircle, Lightbulb, Radar, Radio, Volume2, VolumeX } from 'lucide-react';
import { Minimap } from './Minimap';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';
import { TouchControls } from './TouchControls';
import type { HudSnapshot, PlayerActionKind } from '../game/types';

interface HudProps {
  hud: HudSnapshot;
  touchControlsEnabled: boolean;
  onToggleTouchControls: () => void;
  onStart: () => void;
  onToggleMute: () => void;
  onToggleHeadlights: () => void;
  onTurboBoost: () => void;
  onToggleSkiMode: () => void;
  onSummonKitt: () => void;
  onTalkKitt: () => void;
  onEnterExitCar: () => void;
  onVirtualInput: (code: string, active: boolean) => void;
  onVirtualJoystick: (x: number, y: number, active: boolean) => void;
  onClearVirtualInputs: () => void;
  onJump: () => void;
  onPlayerAction: (action: PlayerActionKind) => void;
  onFireLaser: () => void;
  onToggleSpmMode: () => void;
  onToggleScanMode: () => void;
}

const SEGMENTS = 7;

function KittVoiceModulator({ speaking, subtitle }: { speaking: boolean; subtitle: string }) {
  const [levels, setLevels] = useState<[number, number, number]>([2, 4, 2]);

  useEffect(() => {
    if (!speaking) {
      setLevels([1, 2, 1]);
      return;
    }
    const id = window.setInterval(() => {
      const center = 3 + Math.floor(Math.random() * 5);
      const side = Math.max(1, center - 1 - Math.floor(Math.random() * 2));
      setLevels([side, center, side]);
    }, 90);
    return () => window.clearInterval(id);
  }, [speaking]);

  return (
    <div className="absolute top-5 left-1/2 -translate-x-1/2 flex max-w-md items-center gap-3.5 border border-red-500/45 bg-[#0e0a0d]/88 px-4 py-2.5">
      {/* Classic 3-column red segmented LED Voice Box */}
      <div className="flex shrink-0 items-center gap-1 bg-black/70 px-1.5 py-1 border border-red-900/60" aria-hidden="true">
        {levels.map((activeCount, colIdx) => (
          <div key={colIdx} className="flex flex-col-reverse gap-0.5">
            {Array.from({ length: SEGMENTS }).map((_, rowIdx) => {
              // Symmetric Knight Rider glow spreading from center LED outward
              const distFromCenter = Math.abs(rowIdx - 3);
              const lit = distFromCenter * 2 < activeCount;
              return (
                <span
                  key={rowIdx}
                  className={`block h-1 w-2.5 transition-colors duration-75 ${
                    lit ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.85)]' : 'bg-red-950/55'
                  }`}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className="min-w-0">
        <div className="font-display text-[10px] font-semibold tracking-[0.2em] text-red-400 uppercase">
          K.I.T.T.
        </div>
        <p className="text-xs leading-snug text-stone-100">{subtitle}</p>
      </div>
    </div>
  );
}

export function Hud({
  hud,
  touchControlsEnabled,
  onToggleTouchControls,
  onStart,
  onToggleMute,
  onToggleHeadlights,
  onTurboBoost,
  onToggleSkiMode,
  onSummonKitt,
  onTalkKitt,
  onEnterExitCar,
  onVirtualInput,
  onVirtualJoystick,
  onClearVirtualInputs,
  onJump,
  onPlayerAction,
  onFireLaser,
  onToggleSpmMode,
  onToggleScanMode,
}: HudProps) {
  const [showHelp, setShowHelp] = useState(false);

  if (hud.webglError) {
    return (
      <div className="pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[#18121a] p-6">
        <div className="max-w-md border border-white/15 bg-[#211a24] p-8 text-center">
          <h1 className="font-display text-2xl font-semibold text-amber-400">Solstice City</h1>
          <p className="mt-3 text-sm text-stone-300">{hud.webglError}</p>
        </div>
      </div>
    );
  }

  // Cinematic frameless Title Screen overlaid directly on the live golden-hour sunset metropolis
  if (hud.gameMode === 'title') {
    return (
      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-6 sm:p-8 md:p-12">
        <OfflineIndicator />
        <div className="max-w-xl">
          <p className="text-xs font-medium tracking-[0.22em] text-red-400/95 uppercase">
            Knight Rider · Open-World Driving
          </p>
          <h1 className="font-display mt-2 text-4xl font-bold tracking-tight text-stone-50 drop-shadow sm:text-5xl md:text-7xl">
            Solstice City
          </h1>
          <p className="mt-2.5 max-w-md text-xs leading-relaxed text-stone-200/90 sm:mt-3 sm:text-sm md:text-base">
            Take the wheel of K.I.T.T. through wet golden-hour avenues with talking AI, Turbo Boost jumps, Ski Mode balance, and on-foot action.
          </p>
          <div className="pointer-events-auto mt-5 flex flex-wrap items-center gap-3 sm:mt-7">
            <button
              type="button"
              onClick={onStart}
              className="cursor-pointer bg-amber-500 px-8 py-3.5 text-sm font-semibold tracking-wide text-stone-950 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 whitespace-nowrap"
            >
              Play
            </button>
            <PWAInstallButton variant="title" />
          </div>
        </div>

        <div className="hidden sm:flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-200/80">
          <span>WASD Drive / Move</span>
          <span aria-hidden="true">·</span>
          <span>Shift Turbo Boost</span>
          <span aria-hidden="true">·</span>
          <span>Q Ski Mode</span>
          <span aria-hidden="true">·</span>
          <span>V Talk to K.I.T.T.</span>
          <span aria-hidden="true">·</span>
          <span>F Exit / Enter</span>
        </div>
        <div className="flex sm:hidden items-center gap-2 text-[11px] text-stone-200/80">
          <span>Best in landscape · Touch controls &amp; drag to look</span>
        </div>
      </div>
    );
  }

  // Tachometer arc calculation (bottom-right speedometer)
  const rpm = Math.max(0, Math.min(1, hud.rpmRatio));
  const arcRadius = 46;
  const arcCircumference = 2 * Math.PI * arcRadius;
  const arcVisibleLength = arcCircumference * 0.68; // 245 deg sweep
  const rpmDash = arcVisibleLength * rpm;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <OfflineIndicator />
      {/* Impact Vignette on Vehicle Knockdown */}
      {hud.knockFlash > 0.01 && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            opacity: Math.min(1, hud.knockFlash * 0.65),
            background:
              'radial-gradient(circle at center, rgba(0,0,0,0) 42%, rgba(210,30,30,0.58) 100%)',
          }}
        />
      )}

      {/* Top-Left: Mission Readout (+ compact radar when touch controls occupy bottom-left!) */}
      {touchControlsEnabled ? (
        <div
          className="absolute flex items-start gap-2.5"
          style={{
            top: 'max(0.75rem, env(safe-area-inset-top))',
            left: 'max(0.75rem, env(safe-area-inset-left))',
          }}
        >
          <div className="flex flex-col items-start gap-1">
            <Minimap
              playerX={hud.playerX}
              playerZ={hud.playerZ}
              playerHeading={hud.playerHeading}
              cameraYaw={hud.cameraYaw}
              targetX={hud.targetX}
              targetZ={hud.targetZ}
              carX={hud.carX}
              carZ={hud.carZ}
              controlMode={hud.controlMode}
              trafficBlips={hud.trafficBlips}
              size={104}
            />
            <div className="border border-white/10 bg-[#121016]/76 px-2 py-0.5 text-[10px] text-stone-200 whitespace-nowrap">
              {hud.streetName}
            </div>
          </div>
          <div className="max-w-[190px] border border-white/10 bg-[#121016]/78 px-3 py-2 sm:max-w-[230px]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-display text-xs font-semibold tracking-wide text-amber-400 truncate">
                {hud.missionTitle}
              </span>
              <span className="tabular-nums text-[10px] text-stone-300 shrink-0">
                {hud.missionDistance} m
              </span>
            </div>
            <p className="mt-0.5 text-[10px] leading-snug text-stone-200/90 line-clamp-2">
              {hud.missionObjective}
            </p>
            {hud.controlMode === 'on_foot' && hud.canInteractCar && hud.interactPrompt && (
              <div className="mt-1 border border-amber-400/45 bg-[#141118]/90 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                {hud.interactPrompt}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="absolute top-5 left-5 max-w-xs border border-white/10 bg-[#121016]/78 px-4 py-3">
          <div className="flex items-baseline justify-between gap-4">
            <span className="font-display text-sm font-semibold tracking-wide text-amber-400">
              {hud.missionTitle}
            </span>
            <span className="tabular-nums text-xs text-stone-300">
              {hud.missionDistance} m
            </span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-stone-200/90">
            {hud.missionObjective}
          </p>
          {hud.missionCompletedCount > 0 && (
            <div className="mt-1.5 text-[11px] text-stone-400 tabular-nums">
              Completed: {hud.missionCompletedCount}
            </div>
          )}
        </div>
      )}

      {/* Top-Center: Iconic K.I.T.T. Red Voice Modulator + Subtitle OR Mission Complete Banner */}
      {hud.kittSubtitle ? (
        <KittVoiceModulator speaking={hud.kittSpeaking} subtitle={hud.kittSubtitle} />
      ) : (
        hud.missionFlashText && (
          <div className="absolute top-6 left-1/2 -translate-x-1/2 border border-amber-400/40 bg-[#141118]/88 px-5 py-2 text-center">
            <span className="font-display text-sm font-semibold tracking-wide text-amber-300 whitespace-nowrap">
              {hud.missionFlashText}
            </span>
          </div>
        )
      )}

      {/* K.I.T.T. Tactical Scanner Telemetry Readout */}
      {hud.scanMode && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 w-[264px] border border-red-500/65 bg-[#0e090c]/90 px-3.5 py-2.5 shadow-[0_0_24px_rgba(239,68,68,0.18)] ${
            hud.kittSubtitle || hud.missionFlashText ? 'top-22' : 'top-5'
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-red-500/25 pb-1.5">
            <div className="flex items-center gap-1.5 text-red-400">
              <Radar className="h-3.5 w-3.5 shrink-0" />
              <span className="font-display text-[10px] font-semibold tracking-[0.18em] uppercase">
                Scanner Active
              </span>
            </div>
            <span
              className={`border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider uppercase ${
                hud.scanResult.targetStatus === 'DISABLED'
                  ? 'border-red-400/70 bg-red-600/30 text-red-200'
                  : hud.scanResult.targetStatus === 'DAMAGED'
                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                    : hud.scanResult.targetStatus === 'NOMINAL'
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-white/15 bg-white/5 text-stone-300'
              }`}
            >
              {hud.scanResult.targetStatus}
            </span>
          </div>

          {hud.scanResult.targetName ? (
            <div className="mt-2 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display text-xs font-semibold text-stone-50 truncate">
                  {hud.scanResult.targetName}
                </span>
                <span className="tabular-nums font-mono text-[10px] text-red-300 shrink-0">
                  {hud.scanResult.targetDistance} m · {hud.scanResult.targetSpeedKmh} km/h
                </span>
              </div>
              <div>
                <div className="mb-0.5 flex items-center justify-between text-[9px] tracking-wider text-stone-400 uppercase">
                  <span>Chassis Integrity</span>
                  <span className="tabular-nums font-mono text-stone-100">
                    {hud.scanResult.targetIntegrity}%
                  </span>
                </div>
                <div className="h-1.5 w-full bg-red-950/70">
                  <div
                    className={`h-full origin-left transition-transform duration-150 ${
                      hud.scanResult.targetIntegrity > 75
                        ? 'bg-emerald-400'
                        : hud.scanResult.targetIntegrity > 35
                          ? 'bg-amber-400'
                          : 'bg-red-500'
                    }`}
                    style={{ transform: `scaleX(${Math.max(0.02, hud.scanResult.targetIntegrity / 100)})` }}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-2 font-mono text-[10px] text-stone-300">
              No vehicle lock within 65m
            </div>
          )}

          <div className="mt-2 flex items-center justify-between border-t border-white/8 pt-1.5 font-mono text-[9px] text-stone-400">
            <span>Nearby: <span className="text-stone-100 tabular-nums">{hud.scanResult.nearbyCount}</span></span>
            <span>Disabled: <span className="text-red-300 tabular-nums">{hud.scanResult.wreckedNearby}</span></span>
          </div>
        </div>
      )}

      {/* Top-Right: Compact Functional Controls */}
      <div
        className="pointer-events-auto absolute flex items-center gap-2"
        style={{
          top: 'max(0.75rem, env(safe-area-inset-top))',
          right: 'max(0.75rem, env(safe-area-inset-right))',
        }}
      >
        <PWAInstallButton variant="compact" />
        <button
          type="button"
          onClick={onToggleTouchControls}
          title={touchControlsEnabled ? 'Hide Touch Controls' : 'Show Touch Controls'}
          aria-label={touchControlsEnabled ? 'Hide Touch Controls' : 'Show Touch Controls'}
          className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
            touchControlsEnabled
              ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
              : 'border-white/12 bg-[#121016]/80 text-stone-200 hover:border-amber-400/60 hover:text-amber-300'
          }`}
        >
          <Gamepad2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onTalkKitt}
          title="Talk to K.I.T.T. (V)"
          aria-label="Talk to K.I.T.T."
          className="flex h-10 w-10 cursor-pointer items-center justify-center border border-red-500/35 bg-[#121016]/80 text-red-400 transition-colors hover:border-red-400 hover:text-red-300"
        >
          <Radio className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onToggleMute}
          title={hud.muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
          aria-label={hud.muted ? 'Unmute Audio' : 'Mute Audio'}
          className="flex h-10 w-10 cursor-pointer items-center justify-center border border-white/12 bg-[#121016]/80 text-stone-200 transition-colors hover:border-amber-400/60 hover:text-amber-300"
        >
          {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setShowHelp((v) => !v)}
          title="Controls"
          aria-label="Toggle Controls Help"
          className="flex h-10 w-10 cursor-pointer items-center justify-center border border-white/12 bg-[#121016]/80 text-stone-200 transition-colors hover:border-amber-400/60 hover:text-amber-300"
        >
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>

      {/* Controls Popover */}
      {showHelp && (
        <div className="pointer-events-auto absolute top-17 right-5 w-64 border border-white/15 bg-[#141219]/92 p-4 text-xs text-stone-200">
          <div className="font-display text-sm font-semibold text-amber-400">Controls</div>
          <div className="mt-2.5 space-y-1.5 text-stone-300">
            <div className="flex justify-between"><span>Drive / Walk</span><span className="font-mono text-stone-100">WASD</span></div>
            <div className="flex justify-between"><span>Turbo Boost</span><span className="font-mono text-amber-300">Shift / B</span></div>
            <div className="flex justify-between"><span>Pulse Laser</span><span className="font-mono text-red-400">X</span></div>
            <div className="flex justify-between"><span>Scanner Mode</span><span className="font-mono text-red-400">Z</span></div>
            <div className="flex justify-between"><span>Super Pursuit Mode</span><span className="font-mono text-amber-300">P</span></div>
            <div className="flex justify-between"><span>Ski Mode (2-Wheel)</span><span className="font-mono text-red-400">Q</span></div>
            <div className="flex justify-between"><span>Talk to K.I.T.T.</span><span className="font-mono text-red-400">V</span></div>
            <div className="flex justify-between"><span>Summon K.I.T.T.</span><span className="font-mono text-stone-100">K (Foot)</span></div>
            <div className="flex justify-between"><span>Dive Roll / Kick / Wave</span><span className="font-mono text-stone-100">C / E / G</span></div>
            <div className="flex justify-between"><span>Drift / Jump</span><span className="font-mono text-stone-100">Space</span></div>
            <div className="flex justify-between"><span>Exit / Enter / Hijack</span><span className="font-mono text-stone-100">F</span></div>
            <div className="flex justify-between"><span>Headlights / Reset</span><span className="font-mono text-stone-100">L / R</span></div>
            <div className="flex justify-between"><span>Orbit / Zoom</span><span className="font-mono text-stone-100">Drag / Scroll</span></div>
          </div>
        </div>
      )}

      {/* Bottom-Left: Circular GTA-Style Minimap + Street Readout (Desktop mode only; relocated to Top-Left on touch) */}
      {!touchControlsEnabled && (
        <div className="absolute bottom-5 left-5 flex flex-col items-start gap-2">
          {hud.controlMode === 'on_foot' && (
            <div className="pointer-events-auto flex items-center gap-2">
              {hud.canInteractCar && hud.interactPrompt && (
                <div className="border border-amber-400/50 bg-[#141118]/88 px-3 py-1.5 text-xs font-medium text-amber-300">
                  {hud.interactPrompt}
                </div>
              )}
              <button
                type="button"
                onClick={onSummonKitt}
                className={`cursor-pointer border px-3 py-1.5 text-xs font-medium transition-colors ${
                  hud.kittSummoning
                    ? 'border-red-400 bg-red-950/80 text-red-200'
                    : 'border-red-500/45 bg-[#141118]/88 text-red-300 hover:border-red-400'
                }`}
              >
                {hud.kittSummoning ? 'K.I.T.T. En Route' : 'K Summon K.I.T.T.'}
              </button>
              <button
                type="button"
                onClick={onToggleScanMode}
                className={`flex cursor-pointer items-center gap-1 border px-3 py-1.5 text-xs font-medium transition-colors ${
                  hud.scanMode
                    ? 'border-red-400 bg-red-600/85 text-white'
                    : 'border-red-500/45 bg-[#141118]/88 text-red-300 hover:border-red-400'
                }`}
              >
                <Radar className="h-3.5 w-3.5" />
                <span>Z Scan</span>
              </button>
            </div>
          )}
          <Minimap
            playerX={hud.playerX}
            playerZ={hud.playerZ}
            playerHeading={hud.playerHeading}
            cameraYaw={hud.cameraYaw}
            targetX={hud.targetX}
            targetZ={hud.targetZ}
            carX={hud.carX}
            carZ={hud.carZ}
            controlMode={hud.controlMode}
            trafficBlips={hud.trafficBlips}
          />
          <div className="bg-[#121016]/78 px-3 py-1 text-[11px] text-stone-200 border border-white/10">
            <span className="font-medium text-stone-100">{hud.streetName}</span>
            <span className="mx-1.5 text-stone-500" aria-hidden="true">·</span>
            <span className="text-stone-400">{hud.districtName}</span>
          </div>
        </div>
      )}

      {/* Bottom-Center: Compact Context Control Hint (Desktop mode only) */}
      {!touchControlsEnabled && (
      <div className="hidden lg:flex absolute bottom-5 left-1/2 -translate-x-1/2 items-center gap-3 text-[11px] text-stone-200/80 bg-[#121016]/65 px-4 py-1.5 border border-white/10 whitespace-nowrap">
        {hud.controlMode === 'driving' ? (
          hud.isDrivingKitt ? (
            <>
              <span>WASD Drive</span>
              <span aria-hidden="true">·</span>
              <span>Shift Turbo Boost</span>
              <span aria-hidden="true">·</span>
              <span>X Laser</span>
              <span aria-hidden="true">·</span>
              <span>Z Scan</span>
              <span aria-hidden="true">·</span>
              <span>P SPM</span>
              <span aria-hidden="true">·</span>
              <span>Q Ski Mode</span>
              <span aria-hidden="true">·</span>
              <span>Space Drift</span>
              <span aria-hidden="true">·</span>
              <span>V Talk</span>
              <span aria-hidden="true">·</span>
              <span>F Exit</span>
            </>
          ) : (
            <>
              <span>WASD Drive</span>
              <span aria-hidden="true">·</span>
              <span>Z Scan</span>
              <span aria-hidden="true">·</span>
              <span>Space Drift</span>
              <span aria-hidden="true">·</span>
              <span>L Lights</span>
              <span aria-hidden="true">·</span>
              <span>F Exit</span>
              <span aria-hidden="true">·</span>
              <span>V Comlink</span>
            </>
          )
        ) : (
          <>
            <span>WASD Move</span>
            <span aria-hidden="true">·</span>
            <span>Z Scan</span>
            <span aria-hidden="true">·</span>
            <span>C Roll</span>
            <span aria-hidden="true">·</span>
            <span>E Kick</span>
            <span aria-hidden="true">·</span>
            <span>G Wave</span>
            <span aria-hidden="true">·</span>
            <span>K Summon</span>
            <span aria-hidden="true">·</span>
            <span>V Comlink</span>
          </>
        )}
      </div>
      )}

      {/* Compact Top-Right Telemetry Readout when Touch Controls occupy Bottom-Right */}
      {touchControlsEnabled && (
        <div
          className="absolute flex flex-col items-end gap-1.5"
          style={{
            top: 'calc(max(0.75rem, env(safe-area-inset-top)) + 3rem)',
            right: 'max(0.75rem, env(safe-area-inset-right))',
          }}
        >
          {hud.controlMode === 'driving' ? (
            <>
              <div className="pointer-events-auto flex items-center gap-2 border border-white/12 bg-[#121016]/82 px-3 py-1.5">
                <span className="font-display text-xl font-bold leading-none text-stone-50 tabular-nums">
                  {hud.speedKmh}
                </span>
                <div className="flex flex-col leading-none text-[9px]">
                  <span className="text-stone-400 uppercase">km/h</span>
                  <span className="font-display font-semibold text-amber-400">
                    {hud.gear === 'R' || hud.gear === 'N' ? hud.gear : `D${hud.gear}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onToggleHeadlights}
                  aria-label="Toggle Headlights"
                  className={`ml-1 cursor-pointer ${hud.headlightsOn ? 'text-amber-300' : 'text-stone-500'}`}
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                </button>
              </div>
              {hud.isDrivingKitt && (
                <div className="w-26 border border-white/12 bg-[#121016]/82 p-1">
                  <div className="h-1 w-full bg-white/10">
                    <div
                      className={`h-full origin-left transition-transform duration-75 ${
                        hud.turboActive ? 'bg-cyan-300' : hud.turboCharge >= 0.35 ? 'bg-amber-400' : 'bg-stone-500'
                      }`}
                      style={{ transform: `scaleX(${Math.max(0.02, hud.turboCharge)})` }}
                    />
                  </div>
                </div>
              )}
              {hud.driftScore > 0 && (
                <div className="border border-amber-400/45 bg-[#141118]/85 px-2 py-0.5 font-display text-[10px] font-semibold tracking-wider text-amber-400 tabular-nums">
                  DRIFT +{hud.driftScore}
                </div>
              )}
            </>
          ) : (
            <div className={`w-30 border bg-[#121016]/82 px-2.5 py-1.5 ${hud.playerKnockedDown ? 'border-red-500/70' : 'border-white/12'}`}>
              <div className="flex items-center justify-between text-[10px]">
                <span className={`font-display font-semibold ${hud.playerKnockedDown ? 'text-red-400' : 'text-stone-100'}`}>
                  {hud.playerKnockedDown ? 'DOWN' : hud.playerAction !== 'none' ? hud.playerAction.toUpperCase() : 'On Foot'}
                </span>
              </div>
              <div className="mt-1 h-1 w-full bg-white/10">
                <div
                  className={`h-full origin-left transition-transform duration-100 ${hud.playerKnockedDown ? 'bg-red-500' : 'bg-amber-400'}`}
                  style={{ transform: `scaleX(${Math.max(0.02, hud.stamina)})` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right: K.I.T.T. Turbo Boost, Ski Mode & Speedometer / On-Foot Stamina (Desktop mode only) */}
      {!touchControlsEnabled && (
      <div className="absolute right-5 bottom-5 flex flex-col items-end gap-2">
        {hud.controlMode === 'driving' && hud.driftScore > 0 && (
          <div className="border border-amber-400/45 bg-[#141118]/85 px-3 py-1 text-right">
            <span className="font-display text-xs font-semibold tracking-wider text-amber-400 tabular-nums">
              DRIFT +{hud.driftScore}
            </span>
          </div>
        )}

        {hud.controlMode === 'driving' ? (
          <>
            {hud.isDrivingKitt ? (
              <>
                <div className="pointer-events-auto flex flex-wrap justify-end items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleScanMode}
                    className={`flex cursor-pointer items-center gap-1 border px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider uppercase transition-colors ${
                      hud.scanMode
                        ? 'border-red-300 bg-red-600/90 text-white'
                        : 'border-red-500/45 bg-[#121016]/82 text-red-300 hover:bg-red-500/20'
                    }`}
                  >
                    <Radar className="h-3 w-3" />
                    <span>Z Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={onFireLaser}
                    className={`cursor-pointer border px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider uppercase transition-colors ${
                      hud.laserActive
                        ? 'border-red-300 bg-red-500 text-white'
                        : hud.laserCharge >= 0.35
                          ? 'border-red-500/60 bg-[#121016]/82 text-red-300 hover:bg-red-500/20'
                          : 'border-white/12 bg-[#121016]/70 text-stone-500'
                    }`}
                  >
                    X Laser
                  </button>
                  <button
                    type="button"
                    onClick={onToggleSpmMode}
                    className={`cursor-pointer border px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider uppercase transition-colors ${
                      hud.spmMode
                        ? 'border-amber-300 bg-amber-500/85 text-stone-950'
                        : 'border-white/15 bg-[#121016]/80 text-stone-300 hover:border-amber-400/60 hover:text-amber-300'
                    }`}
                  >
                    P SPM
                  </button>
                  <button
                    type="button"
                    onClick={onToggleSkiMode}
                    className={`cursor-pointer border px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider uppercase transition-colors ${
                      hud.skiMode
                        ? 'border-red-400 bg-red-600/85 text-white'
                        : 'border-white/15 bg-[#121016]/80 text-stone-300 hover:border-red-400/60 hover:text-red-300'
                    }`}
                  >
                    Q Ski
                  </button>
                  <button
                    type="button"
                    onClick={onTurboBoost}
                    className={`flex cursor-pointer items-center gap-1 border px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider uppercase transition-colors ${
                      hud.turboActive
                        ? 'border-cyan-300 bg-cyan-500/85 text-stone-950'
                        : hud.turboCharge >= 0.35
                          ? 'border-amber-400/55 bg-[#121016]/80 text-amber-300 hover:bg-amber-500/20'
                          : 'border-white/12 bg-[#121016]/70 text-stone-500'
                    }`}
                  >
                    <Flame className="h-3 w-3" />
                    <span>Shift Turbo</span>
                  </button>
                </div>

                <div className="w-28 border border-white/12 bg-[#121016]/82 p-1.5">
                  <div className="h-1.5 w-full bg-white/10">
                    <div
                      className={`h-full origin-left transition-transform duration-75 ${
                        hud.turboActive ? 'bg-cyan-300' : hud.turboCharge >= 0.35 ? 'bg-amber-400' : 'bg-stone-500'
                      }`}
                      style={{ transform: `scaleX(${Math.max(0.02, hud.turboCharge)})` }}
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="border border-white/15 bg-[#121016]/85 px-2.5 py-1 text-[10px] font-display font-semibold tracking-wider text-stone-200 uppercase">
                {hud.activeVehicleName}
              </div>
            )}

            <div className="relative flex h-28 w-28 items-center justify-center border border-white/12 bg-[#121016]/82">
              <svg className="absolute inset-0 h-full w-full -rotate-212" viewBox="0 0 112 112" aria-hidden="true">
                <circle
                  cx="56"
                  cy="56"
                  r={arcRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="5"
                  strokeDasharray={`${arcVisibleLength} ${arcCircumference}`}
                  strokeLinecap="butt"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={arcRadius}
                  fill="none"
                  stroke={hud.turboActive ? '#22d3ee' : rpm > 0.84 ? '#ef4444' : '#f59e0b'}
                  strokeWidth="5"
                  strokeDasharray={`${rpmDash} ${arcCircumference}`}
                  strokeLinecap="butt"
                />
              </svg>
              <div className="flex flex-col items-center leading-none">
                <span className="font-display text-3xl font-bold text-stone-50 tabular-nums">
                  {hud.speedKmh}
                </span>
                <span className="mt-0.5 text-[10px] tracking-widest text-stone-400 uppercase">
                  km/h
                </span>
                <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                  <span className="font-display font-semibold text-amber-400">
                    {hud.gear === 'R' || hud.gear === 'N' ? hud.gear : `D${hud.gear}`}
                  </span>
                  <button
                    type="button"
                    onClick={onToggleHeadlights}
                    title="Toggle Headlights (L)"
                    aria-label="Toggle Headlights"
                    className={`pointer-events-auto cursor-pointer transition-colors ${
                      hud.headlightsOn ? 'text-amber-300' : 'text-stone-500 hover:text-stone-300'
                    }`}
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className={`w-40 border bg-[#121016]/82 px-3.5 py-2.5 ${hud.playerKnockedDown ? 'border-red-500/70' : 'border-white/12'}`}>
            <div className="flex items-center justify-between text-[11px]">
              <span className={`font-display font-semibold ${hud.playerKnockedDown ? 'text-red-400' : 'text-stone-100'}`}>
                {hud.playerKnockedDown
                  ? 'DOWN'
                  : hud.playerAction !== 'none'
                    ? hud.playerAction.toUpperCase()
                    : 'On Foot'}
              </span>
              <span className="tabular-nums text-stone-400">
                {hud.playerKnockedDown ? 'Recovering' : 'Shift Sprint'}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full bg-white/10">
              <div
                className={`h-full transition-transform duration-100 origin-left ${hud.playerKnockedDown ? 'bg-red-500' : 'bg-amber-400'}`}
                style={{ transform: `scaleX(${Math.max(0.02, hud.stamina)})` }}
              />
            </div>
          </div>
        )}
      </div>
      )}

      {/* Multi-Touch Mobile Controls Overlay */}
      {touchControlsEnabled && (
        <TouchControls
          controlMode={hud.controlMode}
          isDrivingKitt={hud.isDrivingKitt}
          skiMode={hud.skiMode}
          spmMode={hud.spmMode}
          scanMode={hud.scanMode}
          laserActive={hud.laserActive}
          laserCharge={hud.laserCharge}
          turboActive={hud.turboActive}
          turboCharge={hud.turboCharge}
          canInteractCar={hud.canInteractCar}
          interactPrompt={hud.interactPrompt}
          playerKnockedDown={hud.playerKnockedDown}
          onVirtualInput={onVirtualInput}
          onVirtualJoystick={onVirtualJoystick}
          onClearInputs={onClearVirtualInputs}
          onEnterExitCar={onEnterExitCar}
          onTurboBoost={onTurboBoost}
          onToggleSkiMode={onToggleSkiMode}
          onFireLaser={onFireLaser}
          onToggleSpmMode={onToggleSpmMode}
          onToggleScanMode={onToggleScanMode}
          onSummonKitt={onSummonKitt}
          onJump={onJump}
          onPlayerAction={onPlayerAction}
        />
      )}
    </div>
  );
}
