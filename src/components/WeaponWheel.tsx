import { useEffect, useMemo, useState } from 'react';
import { Crosshair, X, Check, ChevronLeft, ChevronRight, Shield, Target } from 'lucide-react';

export type WeaponId =
  | 'unarmed' | 'pistol' | 'combat-pistol' | 'ap-pistol'
  | 'micro-smg' | 'smg' | 'assault-rifle' | 'carbine-rifle'
  | 'special-carbine' | 'pump-shotgun' | 'assault-shotgun'
  | 'sniper-rifle' | 'heavy-sniper' | 'rpg' | 'grenade-launcher';

type Weapon = { id: WeaponId; name: string; category: string; ammo: number; reserve: number; icon: string; detail: string };

const WEAPONS: Weapon[] = [
  { id: 'unarmed', name: 'Yumruk', category: 'Yakın dövüş', ammo: 0, reserve: 0, icon: '✊', detail: 'Yakın mesafe' },
  { id: 'pistol', name: 'Tabanca', category: 'Tabanca', ammo: 12, reserve: 48, icon: '▰', detail: 'Dengeli · Yarı otomatik' },
  { id: 'combat-pistol', name: 'Ağır Tabanca', category: 'Tabanca', ammo: 12, reserve: 48, icon: '◈', detail: 'Yüksek kontrol' },
  { id: 'ap-pistol', name: 'AP Tabanca', category: 'Tabanca', ammo: 18, reserve: 72, icon: '▰', detail: 'Hızlı atış' },
  { id: 'micro-smg', name: 'Micro SMG', category: 'Hafif makineli', ammo: 16, reserve: 96, icon: '▥', detail: 'Yakın mesafe · Seri' },
  { id: 'smg', name: 'Hafif Makineli', category: 'Hafif makineli', ammo: 30, reserve: 120, icon: '▥', detail: 'Hareketli çatışma' },
  { id: 'assault-rifle', name: 'Taarruz Tüfeği', category: 'Taarruz', ammo: 30, reserve: 120, icon: '▤', detail: 'Orta mesafe' },
  { id: 'carbine-rifle', name: 'Karabina', category: 'Taarruz', ammo: 30, reserve: 120, icon: '▤', detail: 'Dengeli · Otomatik' },
  { id: 'special-carbine', name: 'Özel Karabina', category: 'Taarruz', ammo: 30, reserve: 120, icon: '▤', detail: 'Yüksek isabet' },
  { id: 'pump-shotgun', name: 'Pompalı', category: 'Pompalı', ammo: 8, reserve: 32, icon: '▰', detail: 'Çok yakın mesafe' },
  { id: 'assault-shotgun', name: 'Saldırı Pompalısı', category: 'Pompalı', ammo: 8, reserve: 40, icon: '▰', detail: 'Yakın mesafe · Seri' },
  { id: 'sniper-rifle', name: 'Keskin Nişancı', category: 'Keskin nişancı', ammo: 10, reserve: 30, icon: '⌁', detail: 'Uzun mesafe' },
  { id: 'heavy-sniper', name: 'Ağır Keskin Nişancı', category: 'Keskin nişancı', ammo: 6, reserve: 24, icon: '⌁', detail: 'Yüksek güç' },
  { id: 'rpg', name: 'Roketatar', category: 'Ağır silah', ammo: 1, reserve: 5, icon: '➤', detail: 'Patlayıcı mühimmat' },
  { id: 'grenade-launcher', name: 'Bomba Atar', category: 'Ağır silah', ammo: 6, reserve: 24, icon: '◉', detail: 'Patlayıcı mühimmat' },
];

interface WeaponWheelProps {
  onClose: () => void;
  onSelect: (weapon: WeaponId) => void;
  initialWeapon?: WeaponId;
}

/** A polished, responsive radial inventory selector. The selected ID is passed back to the app. */
export function WeaponWheel({ onClose, onSelect, initialWeapon = 'unarmed' }: WeaponWheelProps) {
  const [selected, setSelected] = useState<WeaponId>(initialWeapon);
  const [page, setPage] = useState(0);
  const active = WEAPONS.find((w) => w.id === selected) ?? WEAPONS[0];
  const pages = useMemo(() => [
    { title: 'YAKIN DÖVÜŞ', items: WEAPONS.filter(w => w.category === 'Yakın dövüş' || w.category === 'Tabanca') },
    { title: 'OTOMATİK SİLAHLAR', items: WEAPONS.filter(w => w.category === 'Hafif makineli' || w.category === 'Taarruz') },
    { title: 'AĞIR VE UZUN MENZİL', items: WEAPONS.filter(w => w.category === 'Pompalı' || w.category === 'Keskin nişancı' || w.category === 'Ağır silah') },
  ], []);
  const current = pages[page];
  const chosenIndex = current.items.findIndex(w => w.id === selected);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') setPage(p => (p + pages.length - 1) % pages.length);
      if (e.key === 'ArrowRight') setPage(p => (p + 1) % pages.length);
      if (e.key === 'Enter') { onSelect(selected); onClose(); }
      const num = Number(e.key);
      if (num >= 1 && num <= current.items.length) setSelected(current.items[num - 1].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onSelect, selected, pages.length, current.items]);

  const pick = (id: WeaponId) => setSelected(id);
  const confirm = () => { onSelect(selected); onClose(); };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-[#030508]/85 p-3 backdrop-blur-md sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="Silah envanteri" className="uc-weapon-shell relative my-auto w-full max-w-5xl overflow-hidden rounded-2xl border border-white/15 text-[#f5f5f3] shadow-[0_30px_120px_rgba(0,0,0,.8)]">
        <div className="pointer-events-none absolute inset-0 opacity-40" style={{ backgroundImage: 'radial-gradient(circle at 25% 45%, rgba(229,57,69,.16), transparent 34%), linear-gradient(130deg, rgba(255,255,255,.04), transparent 45%)' }} />
        <header className="relative flex items-center justify-between border-b border-white/10 px-4 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e53945]/50 bg-[#e53945]/10 text-[#ff6871]"><Crosshair size={22}/></div>
            <div><div className="text-[9px] font-bold tracking-[.34em] text-[#f05b64]">UNDERCITY / EQUIPMENT</div><h2 className="mt-1 text-lg font-black tracking-[.12em] sm:text-2xl">SİLAH TEKERİ</h2></div>
          </div>
          <button onClick={onClose} className="rounded-lg border border-white/10 bg-white/[.04] p-2.5 text-zinc-300 transition hover:border-white/30 hover:bg-white/10 hover:text-white" aria-label="Kapat"><X size={20}/></button>
        </header>

        <div className="relative grid gap-5 p-4 sm:p-7 lg:grid-cols-[minmax(0,1fr)_290px]">
          <div className="flex min-w-0 flex-col items-center">
            <div className="mb-3 flex w-full items-center justify-between gap-3">
              <div><div className="text-[9px] font-semibold tracking-[.22em] text-zinc-500">ENVANTER KATEGORİSİ</div><div className="mt-1 text-xs font-bold tracking-[.15em] text-zinc-200">{current.title}</div></div>
              <div className="flex items-center gap-2">
                <button onClick={() => setPage(p => (p + pages.length - 1) % pages.length)} className="rounded-md border border-white/10 bg-white/[.04] p-2 hover:bg-white/10" aria-label="Önceki kategori"><ChevronLeft size={16}/></button>
                <div className="flex gap-1.5">{pages.map((p, i) => <button key={p.title} onClick={() => setPage(i)} aria-label={p.title} className={`h-1.5 rounded-full transition-all ${page === i ? 'w-7 bg-[#e53945]' : 'w-2 bg-white/20 hover:bg-white/40'}`}/>)}</div>
                <button onClick={() => setPage(p => (p + 1) % pages.length)} className="rounded-md border border-white/10 bg-white/[.04] p-2 hover:bg-white/10" aria-label="Sonraki kategori"><ChevronRight size={16}/></button>
              </div>
            </div>

            <div className="uc-weapon-wheel relative aspect-square w-full max-w-[470px]">
              <div className="absolute inset-[3%] rounded-full border border-white/[.08]"/>
              <div className="absolute inset-[13%] rounded-full border border-white/[.08]"/>
              <div className="absolute inset-[24%] rounded-full border border-white/[.12] bg-[#080a0e]/90 shadow-[inset_0_0_55px_rgba(0,0,0,.9)]"/>
              <div className="absolute inset-[30%] rounded-full border border-[#e53945]/25" style={{ background: 'radial-gradient(circle, rgba(229,57,69,.10), rgba(10,12,16,.96) 70%)' }}/>
              {current.items.map((w, i) => {
                const angle = (Math.PI * 2 * i / current.items.length) - Math.PI / 2;
                const radius = current.items.length > 9 ? 39 : 38;
                const x = 50 + Math.cos(angle) * radius;
                const y = 50 + Math.sin(angle) * radius;
                const isActive = selected === w.id;
                return <button key={w.id} onClick={() => pick(w.id)} onDoubleClick={confirm} aria-pressed={isActive} title={w.name} style={{ left: `${x}%`, top: `${y}%` }} className={`uc-weapon-slot absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl border transition-all duration-150 ${isActive ? 'active border-[#ff5a64] bg-[#e53945]/25 text-white shadow-[0_0_24px_rgba(229,57,69,.35)]' : 'border-white/10 bg-[#171a20]/95 text-zinc-300 hover:border-white/30 hover:bg-[#292d35]'}`}>
                  <span className={`font-display text-2xl leading-none sm:text-3xl ${isActive ? 'text-[#ff727a]' : 'text-zinc-300'}`}>{w.icon}</span>
                  <span className="mt-1 max-w-full px-1 text-center text-[8px] font-bold leading-tight sm:text-[9px]">{w.name}</span>
                  {isActive && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-[#111318] bg-[#ff5b65]"/>}
                </button>;
              })}
              <div className="pointer-events-none absolute inset-[32%] z-[5] flex flex-col items-center justify-center text-center">
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-[#e53945]/40 bg-[#e53945]/10 text-[#ff6871] sm:h-11 sm:w-11"><Target size={21}/></div>
                <div className="max-w-[90%] text-[10px] font-black leading-tight tracking-wide sm:text-xs">{active.name.toLocaleUpperCase('tr-TR')}</div>
                <div className="mt-1 text-[8px] font-semibold tracking-[.2em] text-zinc-500">SEÇİLİ</div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 text-[9px] tracking-wide text-zinc-500"><span className="rounded border border-white/10 px-1.5 py-1">ESC</span> Kapat <span className="ml-2 rounded border border-white/10 px-1.5 py-1">← →</span> Kategori <span className="ml-2 rounded border border-white/10 px-1.5 py-1">ENTER</span> Onayla</div>
          </div>

          <aside className="flex flex-col rounded-xl border border-white/10 bg-black/25 p-4 sm:p-5">
            <div className="flex items-center justify-between"><span className="text-[9px] font-bold tracking-[.25em] text-zinc-500">SİLAH BİLGİSİ</span><span className="rounded border border-[#e53945]/30 bg-[#e53945]/10 px-2 py-1 text-[8px] font-bold tracking-widest text-[#ff7b82]">LOADOUT</span></div>
            <div className="mt-6 flex h-24 items-center justify-center rounded-xl border border-white/[.07] bg-gradient-to-br from-white/[.05] to-transparent">
              <div className="font-display text-6xl text-[#e8e8e6] drop-shadow-[0_8px_14px_rgba(0,0,0,.7)]">{active.icon}</div>
            </div>
            <div className="mt-5 text-[9px] font-bold tracking-[.24em] text-[#ef5962]">{active.category.toLocaleUpperCase('tr-TR')}</div>
            <h3 className="mt-1 text-xl font-black leading-tight">{active.name}</h3>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">{active.detail}</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-white/[.08] bg-white/[.03] p-3"><div className="text-[8px] font-bold tracking-[.18em] text-zinc-500">ŞARJÖR</div><div className="mt-1 font-display text-2xl font-bold tabular-nums">{active.ammo || '—'}</div></div>
              <div className="rounded-lg border border-white/[.08] bg-white/[.03] p-3"><div className="text-[8px] font-bold tracking-[.18em] text-zinc-500">YEDEK</div><div className="mt-1 font-display text-2xl font-bold tabular-nums">{active.reserve || '—'}</div></div>
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200/10 bg-amber-100/[.03] p-3 text-[10px] leading-relaxed text-zinc-400"><Shield size={14} className="mt-0.5 shrink-0 text-amber-200/70"/> Envanter arayüzü hazır. Gerçek mühimmat ve ateş sistemi oyun motoruna ayrıca bağlanmalıdır.</div>
            <button onClick={confirm} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg border border-[#ff727a]/50 bg-gradient-to-b from-[#ee414c] to-[#b91f2a] px-4 py-3.5 text-xs font-black tracking-[.17em] text-white shadow-[0_8px_25px_rgba(190,30,42,.25)] transition hover:brightness-110 active:scale-[.99]"><Check size={16}/> SİLAHI KUŞAN</button>
            <button onClick={onClose} className="mt-2 rounded-lg px-4 py-2.5 text-[10px] font-bold tracking-widest text-zinc-500 transition hover:bg-white/[.04] hover:text-zinc-200">GERİ DÖN</button>
          </aside>
        </div>
        <footer className="relative flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/20 px-4 py-3 text-[8px] font-semibold tracking-[.18em] text-zinc-600 sm:px-7"><span>UNDERCITY • FIELD EQUIPMENT SYSTEM</span><span>RADIAL SELECTOR / {current.items.length.toString().padStart(2, '0')} ITEMS</span></footer>
      </section>
    </div>
  );
}
