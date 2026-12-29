import { useState } from 'react';
import {
  Globe,
  Car,
  Navigation,
  Wrench,
  Target,
  Zap,
  Heart,
  Send,
  Cloud,
  CloudRain,
  CloudFog,
  CloudLightning,
  Sun,
  Moon,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { HudSnapshot, VEHICLE_SPECS, WeatherMode } from '../../game/types';
import { PROPERTIES, SHOPS } from '../../game/systems/economy';
import { INTERACTABLE_POIS } from '../../game/world/districts';
import { SocialPost } from '../../game/systems/phoneStorage';
import {
  WEATHER_META,
  formatClock,
  formatDist,
  formatMoney,
  formatTimeAgo,
} from './phoneTypes';

export function InternetApp({
  hud,
  onSetGps,
  onOpenGarage,
}: {
  hud: HudSnapshot;
  onSetGps: (x: number, z: number, label: string) => void;
  onOpenGarage: (label: string) => void;
}) {
  const [site, setSite] = useState<'home' | 'auto' | 'emlak' | 'haber' | 'rehber'>('home');
  const url =
    site === 'home'
      ? 'under.city'
      : site === 'auto'
        ? 'korsanauto.under.city'
        : site === 'emlak'
          ? 'metropolemlak.under.city'
          : site === 'haber'
            ? 'haber.under.city'
            : 'rehber.under.city';

  const dealerPoi = INTERACTABLE_POIS.find((p) => p.kind === 'dealership');

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5 rounded-xl bg-white/8 px-2.5 h-9 text-[11px] text-zinc-300">
        {site !== 'home' && (
          <button
            type="button"
            onClick={() => setSite('home')}
            className="text-red-300 font-semibold pr-1 cursor-pointer"
          >
            ←
          </button>
        )}
        <Globe className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span className="truncate font-mono-num text-[10px]">{url}</span>
      </div>

      {site === 'home' && (
        <div className="space-y-2">
          <div className="rounded-2xl bg-gradient-to-br from-sky-600/25 to-zinc-900 p-3 border border-white/10">
            <div className="text-[13px] font-bold text-white">UNDERCITY Web</div>
            <div className="text-[10px] text-zinc-300 mt-0.5">
              Yerel şehir ağı — gerçek zamanlı mülk, araç ve haber sayfaları.
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['auto', 'Korsan Auto', 'Araç kataloğu'],
                ['emlak', 'Metropol Emlak', 'Güvenli evler'],
                ['haber', 'Şehir Haber', 'Canlı durum'],
                ['rehber', 'Dükkanlar', 'Mağaza rehberi'],
              ] as const
            ).map(([id, title, sub]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSite(id)}
                className="rounded-xl bg-white/7 hover:bg-white/12 p-3 text-left active:scale-[0.98] transition-transform cursor-pointer"
              >
                <div className="text-[12px] font-semibold text-white">{title}</div>
                <div className="text-[10px] text-zinc-400 mt-0.5">{sub}</div>
              </button>
            ))}
          </div>
          <div className="text-[10px] text-zinc-500">
            Oyun içi kurgusal yerel ağdır; dış internete bağlanmaz.
          </div>
        </div>
      )}

      {site === 'auto' && (
        <div className="space-y-2">
          <div className="text-[12px] font-bold text-white">Korsan Auto Showroom</div>
          {Object.values(VEHICLE_SPECS).map((spec) => (
            <div key={spec.kind} className="rounded-xl bg-white/7 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-semibold text-white">{spec.name}</div>
                  <div className="text-[10px] text-zinc-400">{spec.subtitle}</div>
                </div>
                <span className="font-mono-num text-[10px] text-sky-300">
                  {Math.round(spec.maxSpeed * 3.6)} km/s
                </span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenGarage('Korsan Auto Garajı')}
                  className="flex-1 h-8 rounded-lg bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
                >
                  Garajda Özelleştir
                </button>
                {dealerPoi && (
                  <button
                    type="button"
                    onClick={() => onSetGps(dealerPoi.x, dealerPoi.z, dealerPoi.label)}
                    className="px-3 h-8 rounded-lg bg-white/10 text-zinc-200 text-[10px] cursor-pointer"
                  >
                    GPS
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {site === 'emlak' && (
        <div className="space-y-2">
          <div className="text-[12px] font-bold text-white">Metropol Emlak</div>
          {PROPERTIES.map((p) => {
            const owned = hud.ownedProperties.includes(p.id);
            const dist = Math.hypot(p.x - hud.x, p.z - hud.z);
            return (
              <div key={p.id} className="rounded-xl bg-white/7 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-white truncate">{p.name}</span>
                  <span className="text-[10px] font-mono-num text-emerald-300 shrink-0">
                    {owned ? 'Sahibisin' : formatMoney(p.price)}
                  </span>
                </div>
                <div className="text-[10px] text-zinc-400">
                  {p.districtName} · {formatDist(dist)}
                </div>
                <button
                  type="button"
                  onClick={() => onSetGps(p.x, p.z, p.name)}
                  className="mt-1 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] text-white cursor-pointer"
                >
                  Konuma GPS Kur
                </button>
              </div>
            );
          })}
        </div>
      )}

      {site === 'haber' && (
        <div className="space-y-2">
          <div className="text-[12px] font-bold text-white">UNDERCITY Günlük</div>
          <div className="rounded-xl bg-white/7 p-2.5 space-y-1">
            <div className="text-[11px] font-semibold text-white">
              Hava ve Trafik Raporu
            </div>
            <div className="text-[10px] text-zinc-300 leading-relaxed">
              Şehir genelinde hava {WEATHER_META[hud.weather].label.toLowerCase()}. Aktif trafikte{' '}
              {hud.trafficActive} araç ve {hud.npcActive} yaya gözlemleniyor.
            </div>
          </div>
          <div className="rounded-xl bg-white/7 p-2.5 space-y-1">
            <div className="text-[11px] font-semibold text-white">Keşif ve Güvenlik</div>
            <div className="text-[10px] text-zinc-300 leading-relaxed">
              Keşfedilen bölge oranı %{hud.discoveredCountPct}. Kayıtlı olay sayısı:{' '}
              {hud.crimeCount}. Aktif polis birimi: {hud.policeUnitCount}.
            </div>
          </div>
          {hud.activeEvent && (
            <div className="rounded-xl bg-amber-500/15 p-2.5 space-y-1">
              <div className="text-[11px] font-semibold text-amber-300">
                Son Dakika: {hud.activeEvent.title}
              </div>
              <div className="text-[10px] text-zinc-200">{hud.activeEvent.description}</div>
            </div>
          )}
        </div>
      )}

      {site === 'rehber' && (
        <div className="space-y-2">
          <div className="text-[12px] font-bold text-white">Dükkanlar Rehberi</div>
          {SHOPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSetGps(s.x, s.z, s.name)}
              className="w-full rounded-xl bg-white/7 hover:bg-white/12 p-2.5 text-left cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-white truncate">{s.name}</span>
                <span className="text-[10px] font-mono-num text-red-300 shrink-0">
                  {formatDist(Math.hypot(s.x - hud.x, s.z - hud.z))}
                </span>
              </div>
              <div className="text-[10px] text-zinc-400 truncate mt-0.5">{s.subtitle}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function VehiclesApp({
  hud,
  onSetGps,
  onOpenGarage,
}: {
  hud: HudSnapshot;
  onSetGps: (x: number, z: number, label: string) => void;
  onOpenGarage: (label: string) => void;
}) {
  const sorted = [...hud.worldVehicles].sort((a, b) => Number(b.active) - Number(a.active) || a.distM - b.distM);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-zinc-400">
          Dünyadaki Araçlar ({sorted.length})
        </span>
        <button
          type="button"
          onClick={() => onOpenGarage('Merkez Garajı')}
          className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Wrench className="w-3 h-3" /> Garaj
        </button>
      </div>

      {sorted.length === 0 ? (
        <div className="py-8 text-center text-[11px] text-zinc-400">
          Kayıtlı araç bulunamadı. Garajdan yeni araç çıkarabilirsin.
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((v) => {
            const spec = VEHICLE_SPECS[v.kind];
            return (
              <div
                key={v.id}
                className={`rounded-xl p-2.5 space-y-1.5 ${
                  v.active ? 'bg-red-500/16 border border-red-400/25' : 'bg-white/7'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Car className="w-4 h-4 text-zinc-200 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-white truncate">
                        {v.name}
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        {v.active ? `Sürüşte · ${v.speedKmh} km/s` : formatDist(v.distM)}
                      </div>
                    </div>
                  </div>
                  {!v.active && (
                    <button
                      type="button"
                      onClick={() => onSetGps(v.x, v.z, v.name)}
                      className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/16 text-[10px] text-white flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" /> GPS
                    </button>
                  )}
                </div>
                <div className="text-[10px] text-zinc-400 font-mono-num">
                  Azami {Math.round(spec.maxSpeed * 3.6)} km/s · Hızlanma {spec.accel.toFixed(1)} ·
                  Fren {spec.brake.toFixed(0)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function JobsApp({
  hud,
  onStartMission,
  onCancelMission,
  onSetGps,
}: {
  hud: HudSnapshot;
  onStartMission: (id: string) => void;
  onCancelMission: () => void;
  onSetGps: (x: number, z: number, label: string) => void;
}) {
  return (
    <div className="space-y-2.5">
      {hud.activeEvent && (
        <div className="rounded-xl bg-amber-500/15 border border-amber-400/20 p-2.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-300">
            <span className="flex items-center gap-1">
              <Zap className="w-3.5 h-3.5" /> {hud.activeEvent.title}
            </span>
            <span className="font-mono-num">{hud.activeEvent.timeLeftSec}s</span>
          </div>
          <div className="text-[10px] text-zinc-300">
            {hud.activeEvent.description} · {formatDist(hud.activeEvent.distanceM)} · +
            {formatMoney(hud.activeEvent.rewardCash)}
          </div>
          <button
            type="button"
            onClick={() => onSetGps(hud.activeEvent!.x, hud.activeEvent!.z, hud.activeEvent!.title)}
            className="h-8 px-3 rounded-lg bg-amber-500/25 text-amber-200 text-[10px] font-semibold cursor-pointer"
          >
            Olaya GPS Kur
          </button>
        </div>
      )}

      {hud.activeMission && (
        <div className="rounded-xl bg-red-500/16 border border-red-400/25 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-red-300">
            <span className="flex items-center gap-1 truncate">
              <Target className="w-3.5 h-3.5 shrink-0" /> {hud.activeMission.title}
            </span>
            <span className="font-mono-num shrink-0">
              {hud.activeMission.stepIndex + 1}/{hud.activeMission.stepCount}
            </span>
          </div>
          <div className="text-[11px] text-white">{hud.activeMission.stepLabel}</div>
          <div className="text-[10px] text-zinc-300 font-mono-num">
            {formatDist(hud.activeMission.distanceM)}
            {hud.activeMission.timeLeftSec !== null ? ` · ${hud.activeMission.timeLeftSec}s` : ''}
          </div>
          <div className="flex gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() =>
                onSetGps(
                  hud.activeMission!.targetX,
                  hud.activeMission!.targetZ,
                  hud.activeMission!.stepLabel
                )
              }
              className="flex-1 h-8 rounded-lg bg-red-600 text-white text-[10px] font-semibold cursor-pointer"
            >
              GPS İşaretle
            </button>
            <button
              type="button"
              onClick={onCancelMission}
              className="px-3 h-8 rounded-lg bg-white/10 text-zinc-200 text-[10px] cursor-pointer"
            >
              İptal
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {hud.missionsSummary.length === 0 ? (
          <div className="py-6 text-center text-[11px] text-zinc-500">
            Şu an listelenecek görev yok.
          </div>
        ) : (
          hud.missionsSummary.map((m) => (
            <div key={m.id} className="rounded-xl bg-white/7 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-white truncate">{m.title}</span>
                {m.status === 'completed' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : m.status === 'locked' ? (
                  <XCircle className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                ) : (
                  <span className="text-[10px] font-mono-num text-emerald-300 shrink-0">
                    +{formatMoney(m.rewardCash)}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-zinc-400 leading-snug">{m.summary}</div>
              {m.status === 'available' || m.status === 'cancelled' || m.status === 'failed' ? (
                <button
                  type="button"
                  onClick={() => onStartMission(m.id)}
                  className="mt-1 h-8 px-3 rounded-lg bg-white/12 hover:bg-red-600 text-white text-[10px] font-semibold transition-colors cursor-pointer"
                >
                  İşi Başlat
                </button>
              ) : m.status === 'locked' ? (
                <div className="text-[9px] text-zinc-500">
                  Kilitli · Daha fazla bölge veya görev tamamla
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function SocialApp({
  hud,
  posts,
  onToggleLike,
  onCreatePost,
}: {
  hud: HudSnapshot;
  posts: SocialPost[];
  onToggleLike: (id: string) => void;
  onCreatePost: (text: string) => void;
}) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    onCreatePost(clean);
    setDraft('');
  };

  return (
    <div className="space-y-2.5">
      <form onSubmit={handleSubmit} className="rounded-xl bg-white/7 p-2.5 space-y-2">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          maxLength={180}
          placeholder={`${hud.districtName} bölgesinden ne haber?`}
          className="w-full bg-transparent text-[11px] text-white placeholder:text-zinc-500 outline-none resize-none"
        />
        <div className="flex items-center justify-between">
          <span className="text-[9px] text-zinc-500">Sokak · Yerel Akış</span>
          <button
            type="submit"
            disabled={!draft.trim()}
            className="h-7 px-3 rounded-full bg-red-600 disabled:bg-zinc-700 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Send className="w-3 h-3" /> Paylaş
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {posts.map((p) => (
          <div key={p.id} className="rounded-xl bg-white/6 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <div className="truncate">
                <span className="font-semibold text-white">{p.author}</span>{' '}
                <span className="text-zinc-500">{p.handle}</span>
              </div>
              <span className="text-zinc-500 shrink-0">{formatTimeAgo(p.timestamp)}</span>
            </div>
            <div className="text-[11px] text-zinc-200 leading-snug">{p.text}</div>
            <div className="flex items-center justify-between pt-0.5 text-[10px] text-zinc-400">
              <span>{p.district}</span>
              <button
                type="button"
                onClick={() => onToggleLike(p.id)}
                className={`flex items-center gap-1 cursor-pointer ${
                  p.likedByMe ? 'text-red-400' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${p.likedByMe ? 'fill-red-400' : ''}`} />
                <span className="font-mono-num">{p.likes}</span>
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="text-[10px] text-zinc-500">
        Gönderiler yalnızca cihazında saklanır; çevrimiçi sosyal ağ değildir.
      </div>
    </div>
  );
}

export function WeatherApp({
  hud,
  onSetWeather,
}: {
  hud: HudSnapshot;
  onSetWeather: (w: WeatherMode) => void;
}) {
  const meta = WEATHER_META[hud.weather];
  const Icon =
    hud.weather === 'rain'
      ? CloudRain
      : hud.weather === 'storm'
        ? CloudLightning
        : hud.weather === 'fog'
          ? CloudFog
          : hud.weather === 'cloudy'
            ? Cloud
            : hud.isNight
              ? Moon
              : Sun;

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-gradient-to-br from-sky-500/20 via-slate-800/40 to-zinc-900 border border-white/10 p-4 text-center space-y-1.5">
        <div className="text-[11px] text-zinc-300">{hud.districtName}</div>
        <Icon className="w-11 h-11 mx-auto text-sky-300 my-1" />
        <div className="text-3xl font-bold font-mono-num text-white">
          {hud.isNight ? meta.tempC - 4 : meta.tempC}°
        </div>
        <div className="text-[13px] font-semibold text-white">{meta.label}</div>
        <div className="text-[10px] text-zinc-300">{formatClock(hud.timeOfDay)} · {meta.desc}</div>
      </div>

      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
          Hava Koşulu Değiştir
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(WEATHER_META) as WeatherMode[]).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => onSetWeather(w)}
              className={`h-9 rounded-xl text-[11px] font-medium cursor-pointer ${
                hud.weather === w
                  ? 'bg-sky-500/30 border border-sky-400/40 text-white'
                  : 'bg-white/7 text-zinc-300 hover:bg-white/12'
              }`}
            >
              {WEATHER_META[w].label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
