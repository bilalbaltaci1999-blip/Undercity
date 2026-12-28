import { useState } from 'react';
import { X } from 'lucide-react';
import { PAINT_SWATCHES, VEHICLE_SPECS, VehicleKind } from '../game/types';

interface GarageModalProps {
  title: string;
  currentKind: VehicleKind | null;
  onClose: () => void;
  onApply: (kind: VehicleKind, colorHex: number) => void;
}

export function GarageModal({ title, currentKind, onClose, onApply }: GarageModalProps) {
  const [selectedKind, setSelectedKind] = useState<VehicleKind>(currentKind ?? 'coupe');
  const [selectedColor, setSelectedColor] = useState<number>(PAINT_SWATCHES[0].hex);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="hud-panel-solid w-full max-w-md rounded-md overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="font-display text-lg font-semibold text-white">{title}</h2>
          <button
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-white rounded hover:bg-white/10 cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div>
            <div className="text-xs font-medium text-zinc-400 mb-2">Araç Seçimi</div>
            <div className="space-y-2">
              {(['coupe', 'sedan', 'moto'] as VehicleKind[]).map((kind) => {
                const spec = VEHICLE_SPECS[kind];
                const active = selectedKind === kind;
                return (
                  <button
                    key={kind}
                    onClick={() => setSelectedKind(kind)}
                    className={`w-full text-left px-4 py-3 rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-red-600/15 border-red-500 text-white'
                        : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-sm font-semibold">{spec.name}</span>
                      <span className="text-[11px] font-mono-num text-zinc-400">
                        {Math.round(spec.maxSpeed * 3.6)} km/s
                      </span>
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5">{spec.subtitle}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-zinc-400 mb-2">Boya Rengi</div>
            <div className="grid grid-cols-4 gap-2">
              {PAINT_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  onClick={() => setSelectedColor(s.hex)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded border text-xs cursor-pointer ${
                    selectedColor === s.hex
                      ? 'border-red-500 bg-white/10 text-white'
                      : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-sm shrink-0 border border-white/25"
                    style={{ backgroundColor: `#${s.hex.toString(16).padStart(6, '0')}` }}
                  />
                  <span className="truncate">{s.name}</span>
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => {
              onApply(selectedKind, selectedColor);
              onClose();
            }}
            className="w-full py-3 bg-red-600 hover:bg-red-700 text-white font-semibold text-sm rounded cursor-pointer"
          >
            Aracı Hazırla ve Sür
          </button>
        </div>
      </div>
    </div>
  );
}
