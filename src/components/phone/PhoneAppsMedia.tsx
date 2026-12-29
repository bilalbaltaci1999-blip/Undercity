import { useState } from 'react';
import {
  Camera,
  Trash2,
  Download,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Plus,
  Bell,
  BellOff,
  Save,
  Sun,
} from 'lucide-react';
import { HudSnapshot } from '../../game/types';
import {
  PhoneNote,
  PhonePhoto,
  PhoneSettings,
  RingtoneStyle,
  WallpaperId,
} from '../../game/systems/phoneStorage';
import { RADIO_STATIONS, WALLPAPERS, formatClock, formatTimeAgo } from './phoneTypes';

export function CameraApp({
  hud,
  onCapturePhoto,
  onOpenGallery,
}: {
  hud: HudSnapshot;
  onCapturePhoto: () => { ok: boolean; trimmed?: boolean };
  onOpenGallery: () => void;
}) {
  const [flash, setFlash] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const takeShot = () => {
    setFlash(true);
    window.setTimeout(() => setFlash(false), 180);
    const res = onCapturePhoto();
    if (res.ok) {
      setStatus(
        res.trimmed
          ? 'Kaydedildi (eski bir fotoğraf yer açmak için silindi).'
          : 'Fotoğraf Galeriye kaydedildi.'
      );
    } else {
      setStatus('Fotoğraf alınamadı veya depolama dolu.');
    }
    window.setTimeout(() => setStatus(null), 2400);
  };

  return (
    <div className="flex flex-col h-full min-h-[340px] justify-between gap-3">
      <div className="relative flex-1 min-h-[210px] rounded-2xl border border-white/15 bg-black/45 overflow-hidden flex flex-col items-center justify-center p-4 text-center">
        {/* Rule-of-thirds viewfinder lines */}
        <div className="pointer-events-none absolute inset-0 opacity-25">
          <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white" />
          <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white" />
          <div className="absolute top-1/3 left-0 right-0 h-px bg-white" />
          <div className="absolute top-2/3 left-0 right-0 h-px bg-white" />
        </div>
        {flash && <div className="pointer-events-none absolute inset-0 bg-white/90" />}
        <Camera className="w-8 h-8 text-white/70 mb-1.5" />
        <div className="text-[11px] font-semibold text-white">Vizör Hazır</div>
        <div className="text-[10px] text-zinc-300 mt-0.5">
          {hud.districtName} · {formatClock(hud.timeOfDay)}
        </div>
        <div className="text-[9px] text-zinc-400 mt-2 max-w-[190px]">
          Deklanşör aktif 3B sahnenin anlık karesini yakalayıp Galeriye kaydeder.
        </div>
      </div>

      {status && (
        <div className="text-[10px] text-emerald-300 text-center bg-emerald-500/12 rounded-lg py-1.5 px-2">
          {status}
        </div>
      )}

      <div className="flex items-center justify-between px-4 pb-1">
        <button
          type="button"
          onClick={onOpenGallery}
          className="h-10 px-3 rounded-xl bg-white/10 text-[11px] text-white cursor-pointer"
        >
          Galeri
        </button>
        <button
          type="button"
          onClick={takeShot}
          aria-label="Fotoğraf çek"
          className="w-14 h-14 rounded-full border-4 border-white/80 bg-red-600 hover:bg-red-500 active:scale-90 transition-transform shadow-lg cursor-pointer"
        />
        <div className="w-14 text-right text-[9px] text-zinc-500 font-mono-num">JPEG</div>
      </div>
    </div>
  );
}

export function GalleryApp({
  photos,
  onDeletePhoto,
  onOpenCamera,
}: {
  photos: PhonePhoto[];
  onDeletePhoto: (id: string) => void;
  onOpenCamera: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = photos.find((p) => p.id === selectedId) ?? null;

  if (selected) {
    return (
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={() => setSelectedId(null)}
          className="text-[11px] text-zinc-300 hover:text-white cursor-pointer"
        >
          ← Tüm Fotoğraflar
        </button>
        <div className="rounded-xl overflow-hidden border border-white/10 bg-black">
          <img src={selected.dataUrl} alt={selected.caption} className="w-full h-auto block" />
        </div>
        <div className="text-[11px] text-white font-medium">{selected.districtName}</div>
        <div className="text-[10px] text-zinc-400">
          {selected.timeOfDayLabel} · {formatTimeAgo(selected.createdAt)}
        </div>
        <div className="flex gap-2">
          <a
            href={selected.dataUrl}
            download={`undercity-${selected.id}.jpg`}
            className="flex-1 h-9 rounded-xl bg-white/10 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> İndir
          </a>
          <button
            type="button"
            onClick={() => {
              onDeletePhoto(selected.id);
              setSelectedId(null);
            }}
            className="h-9 px-3 rounded-xl bg-red-600/25 text-red-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Sil
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {photos.length === 0 ? (
        <div className="py-10 text-center space-y-2.5">
          <div className="text-[12px] text-zinc-300 font-medium">Galeri henüz boş</div>
          <div className="text-[10px] text-zinc-500">
            Kamera uygulamasını açıp şehir içi kareler çekebilirsin (maksimum 12 fotoğraf).
          </div>
          <button
            type="button"
            onClick={onOpenCamera}
            className="h-9 px-4 rounded-xl bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
          >
            Kamerayı Aç
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-1.5">
          {photos.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedId(p.id)}
              className="group relative rounded-xl overflow-hidden border border-white/10 bg-black aspect-[4/3] cursor-pointer"
            >
              <img
                src={p.dataUrl}
                alt={p.districtName}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-1.5 text-left">
                <div className="text-[9px] text-white truncate">{p.districtName}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function MusicApp({
  hud,
  onSetRadio,
}: {
  hud: HudSnapshot;
  onSetRadio: (playing: boolean, station: number, volume?: number) => void;
}) {
  const station = RADIO_STATIONS[hud.radioStation] ?? RADIO_STATIONS[0];

  return (
    <div className="space-y-3">
      <div
        className="rounded-2xl p-4 border border-white/10 text-center space-y-2"
        style={{
          background: `radial-gradient(circle at 50% 25%, ${station.accent}44, rgba(12,15,22,0.95) 75%)`,
        }}
      >
        <div className="text-[10px] font-mono-num text-zinc-300 tracking-widest">
          FM {station.freq}
        </div>
        <div className="text-lg font-bold text-white">{station.name}</div>
        <div className="text-[10px] text-zinc-300">{station.genre}</div>

        <div className="flex items-center justify-center gap-4 pt-2">
          <button
            type="button"
            onClick={() => onSetRadio(hud.radioPlaying, hud.radioStation - 1, hud.radioVolume)}
            aria-label="Önceki istasyon"
            className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSetRadio(!hud.radioPlaying, hud.radioStation, hud.radioVolume)}
            aria-label={hud.radioPlaying ? 'Durdur' : 'Çal'}
            className="w-13 h-13 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-lg active:scale-95 transition-transform cursor-pointer"
          >
            {hud.radioPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => onSetRadio(hud.radioPlaying, hud.radioStation + 1, hud.radioVolume)}
            aria-label="Sonraki istasyon"
            className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-white/7 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-zinc-300">
          <span className="flex items-center gap-1">
            {hud.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            Radyo Sesi
          </span>
          <span className="font-mono-num">{Math.round(hud.radioVolume * 100)}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(hud.radioVolume * 100)}
          onChange={(e) => onSetRadio(hud.radioPlaying, hud.radioStation, Number(e.target.value) / 100)}
          className="w-full accent-red-500"
        />
      </div>

      <div className="space-y-1">
        {RADIO_STATIONS.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => onSetRadio(true, st.id, hud.radioVolume)}
            className={`w-full px-3 py-2 rounded-xl flex items-center justify-between text-left cursor-pointer ${
              st.id === hud.radioStation ? 'bg-white/14 text-white' : 'bg-white/5 text-zinc-300'
            }`}
          >
            <div>
              <div className="text-[11px] font-semibold">{st.name}</div>
              <div className="text-[9px] text-zinc-400">{st.genre}</div>
            </div>
            <span className="font-mono-num text-[10px] text-zinc-400">{st.freq}</span>
          </button>
        ))}
      </div>

      <div className="text-[10px] text-zinc-500">
        Telifsiz özgün Web Audio sentez döngüsü kullanılır.
      </div>
    </div>
  );
}

export function NotesApp({
  notes,
  onSaveNote,
  onDeleteNote,
}: {
  notes: PhoneNote[];
  onSaveNote: (note: { id?: string; title: string; body: string }) => void;
  onDeleteNote: (id: string) => void;
}) {
  const [editing, setEditing] = useState<{ id?: string; title: string; body: string } | null>(null);

  if (editing) {
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="text-[11px] text-zinc-300 hover:text-white cursor-pointer"
          >
            ← Vazgeç
          </button>
          <button
            type="button"
            onClick={() => {
              if (!editing.title.trim() && !editing.body.trim()) return;
              onSaveNote({
                id: editing.id,
                title: editing.title.trim() || 'Başlıksız Not',
                body: editing.body.trim(),
              });
              setEditing(null);
            }}
            className="h-8 px-3 rounded-lg bg-amber-500 text-zinc-950 text-[11px] font-bold cursor-pointer"
          >
            Kaydet
          </button>
        </div>

        <input
          type="text"
          value={editing.title}
          onChange={(e) => setEditing({ ...editing, title: e.target.value })}
          placeholder="Not başlığı..."
          className="w-full h-10 px-3 rounded-xl bg-white/8 text-[12px] font-semibold text-white placeholder:text-zinc-500 outline-none"
        />
        <textarea
          value={editing.body}
          onChange={(e) => setEditing({ ...editing, body: e.target.value })}
          rows={9}
          placeholder="Notunu buraya yaz..."
          className="w-full p-3 rounded-xl bg-white/8 text-[12px] text-zinc-100 placeholder:text-zinc-500 outline-none resize-none"
        />
        {editing.id && (
          <button
            type="button"
            onClick={() => {
              onDeleteNote(editing.id!);
              setEditing(null);
            }}
            className="w-full h-9 rounded-xl bg-red-600/20 text-red-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Notu Sil
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => setEditing({ title: '', body: '' })}
        className="w-full h-10 rounded-xl bg-amber-500/20 border border-amber-400/25 text-amber-200 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Plus className="w-4 h-4" /> Yeni Not
      </button>

      {notes.length === 0 ? (
        <div className="py-8 text-center text-[11px] text-zinc-500">Henüz kayıtlı not yok.</div>
      ) : (
        <div className="space-y-2">
          {notes.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => setEditing({ id: n.id, title: n.title, body: n.body })}
              className="w-full rounded-xl bg-white/7 hover:bg-white/12 p-2.5 text-left cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-white truncate">{n.title}</span>
                <span className="text-[9px] text-zinc-500 shrink-0">
                  {formatTimeAgo(n.updatedAt)}
                </span>
              </div>
              <div className="text-[10px] text-zinc-400 line-clamp-2 mt-0.5">{n.body}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function PhoneSettingsApp({
  hud,
  settings,
  onUpdateSettings,
  onTestRing,
  onToggleMute,
  onManualSave,
}: {
  hud: HudSnapshot;
  settings: PhoneSettings;
  onUpdateSettings: (patch: Partial<PhoneSettings>) => void;
  onTestRing: (style: RingtoneStyle) => void;
  onToggleMute: () => void;
  onManualSave: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white/7 p-2.5 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Duvar Kâğıdı
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {WALLPAPERS.map((wp) => (
            <button
              key={wp.id}
              type="button"
              onClick={() => onUpdateSettings({ wallpaper: wp.id as WallpaperId })}
              title={wp.label}
              aria-label={wp.label}
              className={`h-10 rounded-lg border-2 cursor-pointer ${
                settings.wallpaper === wp.id ? 'border-white' : 'border-transparent'
              }`}
              style={{ background: wp.background }}
            />
          ))}
        </div>
      </div>

      <div className="rounded-xl bg-white/7 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-zinc-200">
          <span className="flex items-center gap-1.5">
            <Sun className="w-3.5 h-3.5" /> Parlaklık
          </span>
          <span className="font-mono-num text-[10px] text-zinc-400">
            {Math.round(settings.brightness * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={45}
          max={100}
          value={Math.round(settings.brightness * 100)}
          onChange={(e) => onUpdateSettings({ brightness: Number(e.target.value) / 100 })}
          className="w-full accent-red-500"
        />
      </div>

      <div className="rounded-xl bg-white/7 p-2.5 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
          Zil Sesi
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {(['modern', 'klasik', 'sessiz'] as RingtoneStyle[]).map((style) => (
            <button
              key={style}
              type="button"
              onClick={() => {
                onUpdateSettings({ ringtoneStyle: style });
                onTestRing(style);
              }}
              className={`h-9 rounded-lg text-[11px] font-medium capitalize cursor-pointer ${
                settings.ringtoneStyle === style
                  ? 'bg-red-600 text-white'
                  : 'bg-white/8 text-zinc-300'
              }`}
            >
              {style}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled })}
        className="w-full h-10 px-3 rounded-xl bg-white/7 flex items-center justify-between text-[11px] text-white cursor-pointer"
      >
        <span className="flex items-center gap-2">
          {settings.notificationsEnabled ? (
            <Bell className="w-4 h-4 text-emerald-400" />
          ) : (
            <BellOff className="w-4 h-4 text-zinc-500" />
          )}
          Bildirim Kartları
        </span>
        <span className="text-[10px] text-zinc-400">
          {settings.notificationsEnabled ? 'Açık' : 'Kapalı'}
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleMute}
        className="w-full h-10 px-3 rounded-xl bg-white/7 flex items-center justify-between text-[11px] text-white cursor-pointer"
      >
        <span className="flex items-center gap-2">
          {hud.muted ? (
            <VolumeX className="w-4 h-4 text-zinc-500" />
          ) : (
            <Volume2 className="w-4 h-4 text-sky-400" />
          )}
          Oyun Sesi
        </span>
        <span className="text-[10px] text-zinc-400">{hud.muted ? 'Sessiz' : 'Açık'}</span>
      </button>

      <button
        type="button"
        onClick={onManualSave}
        className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
      >
        <Save className="w-4 h-4" /> Oyunu Şimdi Kaydet
      </button>
    </div>
  );
}
