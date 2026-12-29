import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Car,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Flame,
  Gauge,
  Hand,
  LogOut,
  Radar,
  RotateCcw,
  Zap,
} from 'lucide-react';
import type { PlayerActionKind, PlayerControlMode } from '../game/types';

interface TouchControlsProps {
  controlMode: PlayerControlMode;
  isDrivingKitt: boolean;
  skiMode: boolean;
  spmMode: boolean;
  scanMode: boolean;
  laserActive: boolean;
  laserCharge: number;
  turboActive: boolean;
  turboCharge: number;
  canInteractCar: boolean;
  interactPrompt: string | null;
  playerKnockedDown: boolean;
  onVirtualInput: (code: string, active: boolean) => void;
  onVirtualJoystick: (x: number, y: number, active: boolean) => void;
  onClearInputs: () => void;
  onEnterExitCar: () => void;
  onTurboBoost: () => void;
  onToggleSkiMode: () => void;
  onFireLaser: () => void;
  onToggleSpmMode: () => void;
  onToggleScanMode: () => void;
  onSummonKitt: () => void;
  onJump: () => void;
  onPlayerAction: (action: PlayerActionKind) => void;
}

interface HoldButtonProps {
  code: string;
  label: string;
  className?: string;
  activeClassName?: string;
  onVirtualInput: (code: string, active: boolean) => void;
  children: React.ReactNode;
}

function HoldButton({
  code,
  label,
  className = '',
  activeClassName = 'border-amber-400 bg-amber-500/35 text-amber-200',
  onVirtualInput,
  children,
}: HoldButtonProps) {
  const [pressed, setPressed] = useState(false);
  const pointerIdRef = useRef<number | null>(null);

  const release = useCallback(
    (e?: React.PointerEvent<HTMLButtonElement>) => {
      if (e && pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        setPressed(false);
        onVirtualInput(code, false);
      }
    },
    [code, onVirtualInput],
  );

  useEffect(() => {
    return () => {
      if (pointerIdRef.current !== null) {
        onVirtualInput(code, false);
        pointerIdRef.current = null;
      }
    };
  }, [code, onVirtualInput]);

  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerIdRef.current = e.pointerId;
        setPressed(true);
        onVirtualInput(code, true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onLostPointerCapture={() => release()}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-none select-none flex items-center justify-center border transition-colors ${
        pressed ? activeClassName : 'border-white/20 bg-[#121016]/72 text-stone-100'
      } ${className}`}
    >
      {children}
    </button>
  );
}

interface ActionTapButtonProps {
  label: string;
  onPress: () => void;
  className?: string;
  children: React.ReactNode;
}

function ActionTapButton({ label, onPress, className = '', children }: ActionTapButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPress();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`touch-none select-none flex items-center justify-center border border-white/20 bg-[#121016]/76 text-stone-100 active:border-amber-400 active:bg-amber-500/30 transition-colors ${className}`}
    >
      {children}
    </button>
  );
}

function VirtualJoystick({
  onChange,
}: {
  onChange: (x: number, y: number, active: boolean) => void;
}) {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const MAX_RADIUS = 40;

  const updateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = baseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > MAX_RADIUS) {
        dx = (dx / dist) * MAX_RADIUS;
        dy = (dy / dist) * MAX_RADIUS;
      }
      setKnob({ x: dx, y: dy, active: true });
      onChange(dx / MAX_RADIUS, dy / MAX_RADIUS, true);
    },
    [onChange],
  );

  const release = useCallback(
    (e?: React.PointerEvent<HTMLDivElement>) => {
      if (e && pointerIdRef.current !== null && e.pointerId !== pointerIdRef.current) return;
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        setKnob({ x: 0, y: 0, active: false });
        onChange(0, 0, false);
      }
    },
    [onChange],
  );

  useEffect(() => {
    return () => {
      if (pointerIdRef.current !== null) {
        pointerIdRef.current = null;
        onChange(0, 0, false);
      }
    };
  }, [onChange]);

  return (
    <div
      ref={baseRef}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerIdRef.current = e.pointerId;
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        release(e);
      }}
      onLostPointerCapture={() => release()}
      onContextMenu={(e) => e.preventDefault()}
      aria-label="Movement joystick"
      className="pointer-events-auto relative flex h-28 w-28 touch-none select-none items-center justify-center rounded-full border border-white/20 bg-[#121016]/62"
    >
      <div className="h-18 w-18 rounded-full border border-white/10" aria-hidden="true" />
      <div
        className={`absolute h-12 w-12 rounded-full border transition-colors ${
          knob.active
            ? 'border-amber-300 bg-amber-400/50'
            : 'border-white/30 bg-stone-200/22'
        }`}
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)`,
        }}
      />
    </div>
  );
}

export function TouchControls({
  controlMode,
  isDrivingKitt,
  skiMode,
  spmMode,
  scanMode,
  laserActive,
  laserCharge,
  turboActive,
  turboCharge,
  canInteractCar,
  interactPrompt,
  playerKnockedDown,
  onVirtualInput,
  onVirtualJoystick,
  onClearInputs,
  onEnterExitCar,
  onTurboBoost,
  onToggleSkiMode,
  onFireLaser,
  onToggleSpmMode,
  onToggleScanMode,
  onSummonKitt,
  onJump,
  onPlayerAction,
}: TouchControlsProps) {
  useEffect(() => {
    onClearInputs();
    return () => {
      onClearInputs();
    };
  }, [controlMode, onClearInputs]);

  if (controlMode === 'driving') {
    return (
      <div className="pointer-events-none absolute inset-0 z-20">
        {/* Bottom-Left: Multi-Touch Steering Pads */}
        <div
          className="pointer-events-auto absolute flex items-center gap-3"
          style={{
            left: 'max(1rem, env(safe-area-inset-left))',
            bottom: 'max(1rem, env(safe-area-inset-bottom))',
          }}
        >
          <HoldButton
            code="KeyA"
            label="Steer Left"
            onVirtualInput={onVirtualInput}
            className="h-16 w-16 rounded-full sm:h-18 sm:w-18"
          >
            <ChevronLeft className="h-8 w-8" />
          </HoldButton>
          <HoldButton
            code="KeyD"
            label="Steer Right"
            onVirtualInput={onVirtualInput}
            className="h-16 w-16 rounded-full sm:h-18 sm:w-18"
          >
            <ChevronRight className="h-8 w-8" />
          </HoldButton>
        </div>

        {/* Bottom-Right: K.I.T.T. Powers, Exit, Drift, Brake & Gas Pedals */}
        <div
          className="pointer-events-auto absolute flex flex-col items-end gap-2.5"
          style={{
            right: 'max(1rem, env(safe-area-inset-right))',
            bottom: 'max(1rem, env(safe-area-inset-bottom))',
          }}
        >
          <div className="flex flex-wrap justify-end items-center gap-1.5">
            <ActionTapButton
              label="Toggle Scanner"
              onPress={onToggleScanMode}
              className={`h-11 gap-1 rounded-md px-2.5 font-display text-[10px] font-semibold tracking-wider uppercase ${
                scanMode
                  ? 'border-red-300 bg-red-600/90 text-white'
                  : 'border-red-500/50 bg-[#121016]/80 text-red-300'
              }`}
            >
              <Radar className="h-3.5 w-3.5" />
              <span>SCN</span>
            </ActionTapButton>
            {isDrivingKitt && (
              <>
                <ActionTapButton
                  label="Fire Laser"
                  onPress={onFireLaser}
                  className={`h-11 gap-1 rounded-md px-2.5 font-display text-[10px] font-semibold tracking-wider uppercase ${
                    laserActive
                      ? 'border-red-300 bg-red-500 text-white'
                      : laserCharge >= 0.35
                        ? 'border-red-500/65 bg-[#121016]/80 text-red-300'
                        : 'border-white/12 bg-[#121016]/58 text-stone-500'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>LSR</span>
                </ActionTapButton>
                <ActionTapButton
                  label="Super Pursuit Mode"
                  onPress={onToggleSpmMode}
                  className={`h-11 gap-1 rounded-md px-2.5 font-display text-[10px] font-semibold tracking-wider uppercase ${
                    spmMode
                      ? 'border-amber-300 bg-amber-500/85 text-stone-950'
                      : 'border-white/20 bg-[#121016]/76 text-amber-200'
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5" />
                  <span>SPM</span>
                </ActionTapButton>
                <ActionTapButton
                  label="Toggle Ski Mode"
                  onPress={onToggleSkiMode}
                  className={`h-11 rounded-md px-2.5 font-display text-[10px] font-semibold tracking-wider uppercase ${
                    skiMode
                      ? 'border-red-400 bg-red-600/85 text-white'
                      : 'border-white/20 bg-[#121016]/76 text-red-300'
                  }`}
                >
                  SKI
                </ActionTapButton>
                <ActionTapButton
                  label="Turbo Boost"
                  onPress={onTurboBoost}
                  className={`h-11 gap-1 rounded-md px-2.5 font-display text-[10px] font-semibold tracking-wider uppercase ${
                    turboActive
                      ? 'border-cyan-300 bg-cyan-500/85 text-stone-950'
                      : turboCharge >= 0.35
                        ? 'border-amber-400/70 bg-[#121016]/82 text-amber-300'
                        : 'border-white/12 bg-[#121016]/58 text-stone-500'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>BOOST</span>
                </ActionTapButton>
              </>
            )}
            <ActionTapButton
              label="Exit Vehicle"
              onPress={onEnterExitCar}
              className="h-11 w-11 rounded-full text-stone-200"
            >
              <LogOut className="h-4 w-4" />
            </ActionTapButton>
          </div>

          <div className="flex items-end gap-2.5">
            <HoldButton
              code="Space"
              label="Drift Handbrake"
              onVirtualInput={onVirtualInput}
              activeClassName="border-red-400 bg-red-600/45 text-red-100"
              className="h-13 w-13 rounded-full font-display text-[10px] font-semibold tracking-wider uppercase"
            >
              DRIFT
            </HoldButton>
            <HoldButton
              code="KeyS"
              label="Brake or Reverse"
              onVirtualInput={onVirtualInput}
              activeClassName="border-red-400 bg-red-500/45 text-white"
              className="h-16 w-14 rounded-xl font-display text-[11px] font-semibold tracking-wider uppercase"
            >
              BRK
            </HoldButton>
            <HoldButton
              code="KeyW"
              label="Accelerate"
              onVirtualInput={onVirtualInput}
              activeClassName="border-amber-300 bg-amber-500/55 text-stone-950"
              className="h-22 w-16 rounded-xl border-amber-400/45 bg-amber-500/18 font-display text-xs font-bold tracking-wider text-amber-200 uppercase"
            >
              GAS
            </HoldButton>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {/* Bottom-Left: Smooth Analog Thumbstick */}
      <div
        className="pointer-events-auto absolute"
        style={{
          left: 'max(1rem, env(safe-area-inset-left))',
          bottom: 'max(1rem, env(safe-area-inset-bottom))',
        }}
      >
        <VirtualJoystick onChange={onVirtualJoystick} />
      </div>

      {/* Bottom-Right: On-Foot Actions (Enter/Hijack, Summon, Roll, Kick, Wave, Jump) */}
      <div
        className="pointer-events-auto absolute flex flex-col items-end gap-2.5"
        style={{
          right: 'max(1rem, env(safe-area-inset-right))',
          bottom: 'max(1rem, env(safe-area-inset-bottom))',
        }}
      >
        <div className="flex items-center gap-2">
          {canInteractCar && (
            <ActionTapButton
              label={interactPrompt || 'Enter Vehicle'}
              onPress={onEnterExitCar}
              className="h-11 gap-1.5 rounded-full border-amber-400/70 bg-amber-500/24 px-3.5 font-display text-[11px] font-semibold tracking-wide text-amber-200"
            >
              <Car className="h-4 w-4" />
              <span>{interactPrompt?.includes('Hijack') ? 'HIJACK' : 'ENTER'}</span>
            </ActionTapButton>
          )}
          <ActionTapButton
            label="Toggle Scanner"
            onPress={onToggleScanMode}
            className={`h-11 gap-1 rounded-full px-3 font-display text-[10px] font-semibold tracking-wider uppercase ${
              scanMode
                ? 'border-red-300 bg-red-600/90 text-white'
                : 'border-red-500/50 bg-[#121016]/80 text-red-300'
            }`}
          >
            <Radar className="h-3.5 w-3.5" />
            <span>SCN</span>
          </ActionTapButton>
          <ActionTapButton
            label="Summon K.I.T.T."
            onPress={onSummonKitt}
            className="h-11 gap-1 rounded-full border-red-500/50 bg-[#121016]/80 px-3 font-display text-[10px] font-semibold tracking-wider text-red-300 uppercase"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>K.I.T.T.</span>
          </ActionTapButton>
        </div>

        <div className="flex items-end gap-2">
          <ActionTapButton
            label="Wave"
            onPress={() => onPlayerAction('wave')}
            className={`h-11 w-11 rounded-full ${playerKnockedDown ? 'opacity-40' : ''}`}
          >
            <Hand className="h-4 w-4" />
          </ActionTapButton>
          <ActionTapButton
            label="Roll"
            onPress={() => onPlayerAction('roll')}
            className={`h-13 w-13 rounded-full font-display text-[10px] font-semibold tracking-wider uppercase ${
              playerKnockedDown ? 'opacity-40' : ''
            }`}
          >
            <RotateCcw className="h-4 w-4" />
          </ActionTapButton>
          <ActionTapButton
            label="Kick"
            onPress={() => onPlayerAction('kick')}
            className={`h-14 w-14 rounded-full font-display text-[10px] font-semibold tracking-wider uppercase ${
              playerKnockedDown ? 'opacity-40' : ''
            }`}
          >
            KICK
          </ActionTapButton>
          <ActionTapButton
            label="Jump"
            onPress={onJump}
            className={`h-17 w-17 rounded-full border-amber-400/50 bg-amber-500/20 font-display text-[11px] font-bold tracking-wider text-amber-200 uppercase ${
              playerKnockedDown ? 'opacity-40' : ''
            }`}
          >
            <ArrowUp className="h-6 w-6" />
          </ActionTapButton>
        </div>
      </div>
    </div>
  );
}
