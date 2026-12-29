import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Car,
  Footprints,
  Hand,
  Volume2,
} from 'lucide-react';
import { UndercityEngine } from '../game/engine';

interface TouchControlsProps {
  engine: UndercityEngine | null;
  inVehicle: boolean;
  hasPrompt: boolean;
  promptAction?: string | null;
}

type HeldControl = 'left' | 'right' | 'forward' | 'backward' | 'handbrake' | 'jump' | 'sprint';

/**
 * Multi-touch hardened mobile controls:
 * - Tracks touch identifiers independently so joystick + camera drag + buttons never steal fingers.
 * - Includes Handbrake/Drift button in vehicles, Sprint toggle/hold on foot, and contextual action label.
 * - Clears all active controls on unmount, mode switch (on-foot <-> vehicle), or touchCancel.
 * - Respects safe-area-inset-* on notched/gesture-bar phones and tablets.
 */
export function TouchControls({ engine, inVehicle, hasPrompt, promptAction }: TouchControlsProps) {
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const [sprintLocked, setSprintLocked] = useState(false);
  const [pressed, setPressed] = useState<Partial<Record<HeldControl, boolean>>>({});
  const baseRef = useRef<HTMLDivElement>(null);
  const stickTouchIdRef = useRef<number | null>(null);
  const lookRef = useRef<{ id: number | null; x: number; y: number }>({ id: null, x: 0, y: 0 });

  const setControl = (ctrl: HeldControl, active: boolean) => {
    engine?.setTouchControl(ctrl, active);
    setPressed((prev) => (prev[ctrl] === active ? prev : { ...prev, [ctrl]: active }));
  };

  const releaseAll = () => {
    stickTouchIdRef.current = null;
    lookRef.current.id = null;
    setStick({ x: 0, y: 0 });
    engine?.setJoystick(0, 0);
    const all: HeldControl[] = ['left', 'right', 'forward', 'backward', 'handbrake', 'jump', 'sprint'];
    for (let i = 0; i < all.length; i++) {
      engine?.setTouchControl(all[i], false);
    }
    setPressed({});
    setSprintLocked(false);
  };

  // Prevent stuck gas/steering/sprint when switching between on-foot and vehicle or unmounting
  useEffect(() => {
    releaseAll();
    return () => releaseAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inVehicle, engine]);

  const updateStick = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el || !engine) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    setStick({ x: dx, y: dy });
    engine.setJoystick(dx / maxR, -dy / maxR);
  };

  const resetStick = () => {
    stickTouchIdRef.current = null;
    setStick({ x: 0, y: 0 });
    engine?.setJoystick(0, 0);
  };

  const bindHold = (ctrl: HeldControl) => ({
    onTouchStart: (e: React.TouchEvent) => {
      e.preventDefault();
      setControl(ctrl, true);
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault();
      setControl(ctrl, false);
    },
    onTouchCancel: () => setControl(ctrl, false),
    onMouseDown: () => setControl(ctrl, true),
    onMouseUp: () => setControl(ctrl, false),
    onMouseLeave: () => {
      if (pressed[ctrl]) setControl(ctrl, false);
    },
  });

  return (
    <div className="select-none">
      {/* Invisible right-side touch camera drag surface (tracks its own touch identifier) */}
      <div
        className="fixed top-20 bottom-48 right-0 w-1/2 z-10 touch-none"
        onTouchStart={(e) => {
          if (lookRef.current.id !== null) return;
          const t = e.changedTouches[0];
          if (!t) return;
          lookRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
        }}
        onTouchMove={(e) => {
          if (lookRef.current.id === null) return;
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier === lookRef.current.id) {
              const dx = t.clientX - lookRef.current.x;
              const dy = t.clientY - lookRef.current.y;
              lookRef.current.x = t.clientX;
              lookRef.current.y = t.clientY;
              engine?.addCameraDrag(dx * 1.35, dy * 1.15);
              break;
            }
          }
        }}
        onTouchEnd={(e) => {
          for (let i = 0; i < e.changedTouches.length; i++) {
            if (e.changedTouches[i].identifier === lookRef.current.id) {
              lookRef.current.id = null;
              break;
            }
          }
        }}
        onTouchCancel={() => {
          lookRef.current.id = null;
        }}
      />

      {/* Left Virtual Controls: Multi-touch Joystick on foot, Steering buttons in vehicle */}
      {!inVehicle ? (
        <div
          ref={baseRef}
          onTouchStart={(e) => {
            if (stickTouchIdRef.current !== null) return;
            const t = e.changedTouches[0];
            if (!t) return;
            stickTouchIdRef.current = t.identifier;
            updateStick(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            if (stickTouchIdRef.current === null) return;
            for (let i = 0; i < e.changedTouches.length; i++) {
              const t = e.changedTouches[i];
              if (t.identifier === stickTouchIdRef.current) {
                updateStick(t.clientX, t.clientY);
                break;
              }
            }
          }}
          onTouchEnd={(e) => {
            for (let i = 0; i < e.changedTouches.length; i++) {
              if (e.changedTouches[i].identifier === stickTouchIdRef.current) {
                resetStick();
                break;
              }
            }
          }}
          onTouchCancel={resetStick}
          className="fixed left-[max(1rem,env(safe-area-inset-left))] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:left-5 sm:bottom-6 z-20 w-28 h-28 sm:w-32 sm:h-32 rounded-full hud-panel flex items-center justify-center touch-none shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
        >
          <div className="absolute inset-2.5 rounded-full border border-[#AEB5BE]/20 pointer-events-none" />
          <div
            className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-[#E53945]/90 border-2 border-[#F2F2EE]/70 shadow-[0_2px_12px_rgba(229,57,69,0.5)] pointer-events-none"
            style={{ transform: `translate(${stick.x}px, ${stick.y}px)` }}
          />
        </div>
      ) : (
        <div className="fixed left-[max(1rem,env(safe-area-inset-left))] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:left-5 sm:bottom-6 z-20 flex gap-3 touch-none">
          <button
            {...bindHold('left')}
            className={`w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-lg hud-panel flex items-center justify-center text-white transition-transform ${
              pressed.left ? 'bg-[#E53945]/75 scale-95' : ''
            }`}
            aria-label="Sol"
          >
            <ArrowLeft className="w-7 h-7" />
          </button>
          <button
            {...bindHold('right')}
            className={`w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-lg hud-panel flex items-center justify-center text-white transition-transform ${
              pressed.right ? 'bg-[#E53945]/75 scale-95' : ''
            }`}
            aria-label="Sağ"
          >
            <ArrowRight className="w-7 h-7" />
          </button>
        </div>
      )}

      {/* Right Action Buttons */}
      <div className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] sm:right-5 sm:bottom-6 z-20 flex flex-col items-end gap-2.5 touch-none">
        <div className="flex gap-2 items-center">
          {(hasPrompt || inVehicle) && (
            <button
              onClick={() => engine?.pressInteract()}
              className="min-h-[48px] px-4 rounded-lg bg-[#E53945] text-[#F2F2EE] text-xs font-semibold flex items-center gap-1.5 border border-[#F2F2EE]/35 active:scale-95 shadow-lg"
            >
              <Car className="w-4 h-4 shrink-0" />
              <span className="max-w-[120px] truncate">
                {inVehicle ? 'İn' : promptAction || 'Etkileşim'}
              </span>
            </button>
          )}
          {inVehicle && (
            <button
              onClick={() => engine?.triggerHorn()}
              className="w-12 h-12 rounded-lg hud-panel flex items-center justify-center text-[#F2F2EE] active:bg-[#252B35] active:scale-95"
              aria-label="Korna"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          )}
        </div>

        {!inVehicle ? (
          <div className="flex gap-2.5 items-end">
            <button
              onClick={() => {
                const next = !sprintLocked;
                setSprintLocked(next);
                setControl('sprint', next);
              }}
              className={`w-15 h-15 min-w-[60px] min-h-[60px] rounded-lg flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold tracking-wide transition-transform active:scale-95 ${
                sprintLocked
                  ? 'bg-[#E53945]/90 text-white border border-[#F2F2EE]/55'
                  : 'hud-panel text-[#F2F2EE]'
              }`}
              aria-pressed={sprintLocked}
              aria-label="Koşuyu Aç/Kapat"
            >
              <Footprints className="w-4 h-4" />
              Koş
            </button>
            <button
              {...bindHold('jump')}
              className={`w-16 h-16 min-w-[64px] min-h-[64px] rounded-lg hud-panel text-xs font-semibold text-[#F2F2EE] tracking-wide transition-transform ${
                pressed.jump ? 'bg-[#E53945]/85 scale-95' : ''
              }`}
              aria-label="Zıpla"
            >
              Zıpla
            </button>
          </div>
        ) : (
          <div className="flex gap-2.5 items-end">
            <button
              {...bindHold('handbrake')}
              className={`w-14 h-14 rounded-lg hud-panel flex flex-col items-center justify-center gap-0.5 text-[#F2F2EE] transition-transform ${
                pressed.handbrake ? 'bg-amber-500/80 scale-95' : ''
              }`}
              aria-label="El Freni / Drift"
            >
              <Hand className="w-4 h-4" />
              <span className="text-[10px] font-semibold">Drift</span>
            </button>
            <button
              {...bindHold('backward')}
              className={`w-14 h-16 rounded-lg hud-panel flex flex-col items-center justify-center text-[#F2F2EE] transition-transform ${
                pressed.backward ? 'bg-[#E53945]/80 scale-95' : ''
              }`}
              aria-label="Fren / Geri"
            >
              <ArrowDown className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Fren</span>
            </button>
            <button
              {...bindHold('forward')}
              className={`w-16 h-20 rounded-lg border border-[#F2F2EE]/40 flex flex-col items-center justify-center text-[#F2F2EE] transition-transform ${
                pressed.forward ? 'bg-[#b91c1c] scale-95' : 'bg-[#E53945]/92'
              }`}
              aria-label="Gaz"
            >
              <ArrowUp className="w-6 h-6" />
              <span className="text-[11px] font-semibold">Gaz</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
