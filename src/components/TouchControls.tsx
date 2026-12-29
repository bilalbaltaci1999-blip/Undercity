import { useRef, useState } from 'react';
import { Car, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Volume2 } from 'lucide-react';
import { UndercityEngine } from '../game/engine';

interface TouchControlsProps {
  engine: UndercityEngine | null;
  inVehicle: boolean;
  hasPrompt: boolean;
}

export function TouchControls({ engine, inVehicle, hasPrompt }: TouchControlsProps) {
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const baseRef = useRef<HTMLDivElement>(null);
  const lookRef = useRef<{ id: number | null; x: number; y: number }>({ id: null, x: 0, y: 0 });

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
    setStick({ x: 0, y: 0 });
    engine?.setJoystick(0, 0);
  };

  return (
    <>
      {/* Invisible right-side touch camera drag surface */}
      <div
        className="fixed top-20 bottom-44 right-0 w-1/2 z-10 touch-none"
        onTouchStart={(e) => {
          const t = e.changedTouches[0];
          if (!t) return;
          lookRef.current = { id: t.identifier, x: t.clientX, y: t.clientY };
        }}
        onTouchMove={(e) => {
          for (let i = 0; i < e.changedTouches.length; i++) {
            const t = e.changedTouches[i];
            if (t.identifier === lookRef.current.id) {
              const dx = t.clientX - lookRef.current.x;
              const dy = t.clientY - lookRef.current.y;
              lookRef.current.x = t.clientX;
              lookRef.current.y = t.clientY;
              engine?.addCameraDrag(dx * 1.4, dy * 1.2);
            }
          }
        }}
        onTouchEnd={() => {
          lookRef.current.id = null;
        }}
      />

      {/* Left Virtual Controls: Joystick on foot, Steering buttons in vehicle */}
      {!inVehicle ? (
        <div
          ref={baseRef}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) updateStick(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            const t = e.touches[0];
            if (t) updateStick(t.clientX, t.clientY);
          }}
          onTouchEnd={resetStick}
          onTouchCancel={resetStick}
          className="fixed left-4 bottom-4 sm:left-5 sm:bottom-6 z-20 w-24 h-24 sm:w-28 sm:h-28 rounded-full hud-panel flex items-center justify-center touch-none shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
        >
          <div className="absolute inset-2 rounded-full border border-[#AEB5BE]/20 pointer-events-none" />
          <div
            className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#E53945]/90 border-2 border-[#F2F2EE]/65 shadow-[0_2px_10px_rgba(229,57,69,0.5)]"
            style={{ transform: `translate(${stick.x}px, ${stick.y}px)` }}
          />
        </div>
      ) : (
        <div className="fixed left-4 bottom-4 sm:left-5 sm:bottom-6 z-20 flex gap-2.5 sm:gap-3 touch-none">
          <button
            onTouchStart={() => engine?.setTouchControl('left', true)}
            onTouchEnd={() => engine?.setTouchControl('left', false)}
            onMouseDown={() => engine?.setTouchControl('left', true)}
            onMouseUp={() => engine?.setTouchControl('left', false)}
            onMouseLeave={() => engine?.setTouchControl('left', false)}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-md hud-panel flex items-center justify-center text-white active:bg-red-600/60"
            aria-label="Sol"
          >
            <ArrowLeft className="w-6 h-6 sm:w-7 sm:h-7" />
          </button>
          <button
            onTouchStart={() => engine?.setTouchControl('right', true)}
            onTouchEnd={() => engine?.setTouchControl('right', false)}
            onMouseDown={() => engine?.setTouchControl('right', true)}
            onMouseUp={() => engine?.setTouchControl('right', false)}
            onMouseLeave={() => engine?.setTouchControl('right', false)}
            className="w-14 h-14 sm:w-16 sm:h-16 rounded-md hud-panel flex items-center justify-center text-white active:bg-red-600/60"
            aria-label="Sağ"
          >
            <ArrowRight className="w-6 h-6 sm:w-7 sm:h-7" />
          </button>
        </div>
      )}

      {/* Right Action Buttons */}
      <div className="fixed right-4 bottom-4 sm:right-5 sm:bottom-6 z-20 flex flex-col items-end gap-2 touch-none">
        <div className="flex gap-2">
          {(hasPrompt || inVehicle) && (
            <button
              onClick={() => engine?.pressInteract()}
              className="min-h-[48px] px-4 rounded-md bg-[#E53945] text-[#F2F2EE] text-xs font-semibold flex items-center gap-1.5 border border-[#F2F2EE]/30 active:scale-95"
            >
              <Car className="w-4 h-4" />
              {inVehicle ? 'İn' : 'Etkileşim'}
            </button>
          )}
          {inVehicle && (
            <button
              onClick={() => engine?.triggerHorn()}
              className="w-12 h-12 rounded-md hud-panel flex items-center justify-center text-[#F2F2EE] active:bg-[#252B35]"
              aria-label="Korna"
            >
              <Volume2 className="w-5 h-5" />
            </button>
          )}
        </div>

        {!inVehicle ? (
          <div className="flex gap-2.5">
            <button
              onTouchStart={() => engine?.setTouchControl('sprint', true)}
              onTouchEnd={() => engine?.setTouchControl('sprint', false)}
              onMouseDown={() => engine?.setTouchControl('sprint', true)}
              onMouseUp={() => engine?.setTouchControl('sprint', false)}
              className="w-14 h-14 rounded-md hud-panel text-xs font-semibold text-[#F2F2EE] tracking-wide active:bg-[#E53945]/80"
            >
              Koş
            </button>
            <button
              onTouchStart={() => engine?.setTouchControl('jump', true)}
              onTouchEnd={() => engine?.setTouchControl('jump', false)}
              onMouseDown={() => engine?.setTouchControl('jump', true)}
              onMouseUp={() => engine?.setTouchControl('jump', false)}
              className="w-14 h-14 rounded-md hud-panel text-xs font-semibold text-[#F2F2EE] tracking-wide active:bg-[#E53945]/80"
            >
              Zıpla
            </button>
          </div>
        ) : (
          <div className="flex gap-2.5 items-end">
            <button
              onTouchStart={() => engine?.setTouchControl('backward', true)}
              onTouchEnd={() => engine?.setTouchControl('backward', false)}
              onMouseDown={() => engine?.setTouchControl('backward', true)}
              onMouseUp={() => engine?.setTouchControl('backward', false)}
              onMouseLeave={() => engine?.setTouchControl('backward', false)}
              className="w-14 h-16 rounded-md hud-panel flex flex-col items-center justify-center text-[#F2F2EE] active:bg-[#E53945]/75"
            >
              <ArrowDown className="w-5 h-5" />
              <span className="text-[10px] font-semibold">Fren</span>
            </button>
            <button
              onTouchStart={() => engine?.setTouchControl('forward', true)}
              onTouchEnd={() => engine?.setTouchControl('forward', false)}
              onMouseDown={() => engine?.setTouchControl('forward', true)}
              onMouseUp={() => engine?.setTouchControl('forward', false)}
              onMouseLeave={() => engine?.setTouchControl('forward', false)}
              className="w-16 h-20 rounded-md bg-[#E53945]/92 border border-[#F2F2EE]/35 flex flex-col items-center justify-center text-[#F2F2EE] active:bg-[#c82b36]"
            >
              <ArrowUp className="w-6 h-6" />
              <span className="text-[11px] font-semibold">Gaz</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
}
