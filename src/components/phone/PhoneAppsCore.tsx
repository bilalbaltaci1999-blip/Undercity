import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  MessageSquare,
  Navigation,
  Search,
  Send,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Map as MapIcon,
  X,
  ArrowUpRight,
  ArrowDownLeft,
  Building2,
  Star,
} from 'lucide-react';
import { ContactEntry, HudSnapshot } from '../../game/types';
import { CONTACTS, PROPERTIES, SHOPS } from '../../game/systems/economy';
import { DISTRICTS, INTERACTABLE_POIS } from '../../game/world/districts';
import { RoadNetwork } from '../../game/world/roadNetwork';
import {
  PhoneCallRecord,
  PhoneMessage,
  RingtoneStyle,
} from '../../game/systems/phoneStorage';
import { formatDist, formatDuration, formatMoney, formatTimeAgo } from './phoneTypes';

const NPC_AUTO_REPLIES: Record<string, string[]> = {
  'contact-kerem': [
    'Anlaşıldı, yeni iş çıktığında hemen haber veririm.',
    'Merkez çevresindeki teslimatlara İşler uygulamasından başlayabilirsin.',
    'Dikkatli sür, polis devriyesi yoğunlaşıyor.',
  ],
  'contact-selin': [
    'Lojistik hattı açık. Depo bölgesine geldiğinde haber et.',
    'Hızlı rota için GPS üzerinden hedefini işaretle.',
  ],
  'contact-mert': [
    'Garaj açık. Boya veya tuning için doğrudan gelebilirsin.',
    'Lastik ve frenleri yağmurda kontrol etmeyi unutma.',
  ],
  'contact-ayse': [
    'Güvenli ev aldığında aranma seviyen sıfırlanır.',
    'Metropol Emlak sayfasından güncel fiyatları görebilirsin.',
  ],
};

function getInitials(name: string): string {
  return name.slice(0, 2).toUpperCase();
}

export function ContactsApp({
  hud,
  onSetGps,
  onOpenChat,
  onCallContact,
}: {
  hud: HudSnapshot;
  onSetGps: (x: number, z: number, label: string) => void;
  onOpenChat: (contactId: string) => void;
  onCallContact: (contact: ContactEntry) => void;
}) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CONTACTS;
    return CONTACTS.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.district.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kişi ara..."
          className="w-full h-10 pl-8 pr-3 rounded-xl bg-white/8 text-[12px] text-white placeholder:text-zinc-500 outline-none focus:bg-white/12"
        />
      </div>

      <div className="divide-y divide-white/8">
        {filtered.map((c) => {
          const dist = Math.hypot(c.x - hud.x, c.z - hud.z);
          return (
            <div key={c.id} className="py-2.5 flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-zinc-800 border border-white/10 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                {getInitials(c.name)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[12px] font-semibold text-white truncate">{c.name}</div>
                <div className="text-[10px] text-zinc-400 truncate">
                  {c.role} · {formatDist(dist)}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onCallContact(c)}
                  aria-label={`${c.name} ara`}
                  className="w-9 h-9 rounded-full bg-emerald-500/18 text-emerald-300 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChat(c.id)}
                  aria-label={`${c.name} mesaj`}
                  className="w-9 h-9 rounded-full bg-sky-500/18 text-sky-300 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onSetGps(c.x, c.z, c.name)}
                  aria-label={`${c.name} GPS`}
                  className="w-9 h-9 rounded-full bg-red-500/18 text-red-300 flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="text-[10px] text-zinc-500 pt-1">
        Kişiler yerel oyun içi NPC rehberidir; çok oyunculu kullanıcı araması desteklenmez.
      </div>
    </div>
  );
}

export function MessagesApp({
  hud,
  messages,
  activeContactId,
  onSelectContact,
  onSendMessage,
  onMarkThreadRead,
  onMarkAlertsRead,
}: {
  hud: HudSnapshot;
  messages: PhoneMessage[];
  activeContactId: string | null;
  onSelectContact: (id: string | null) => void;
  onSendMessage: (contactId: string, text: string, autoReply: string) => void;
  onMarkThreadRead: (contactId: string) => void;
  onMarkAlertsRead: () => void;
}) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeContactId) {
      onMarkThreadRead(activeContactId);
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeContactId, messages.length, onMarkThreadRead]);

  if (activeContactId === '__alerts__') {
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onSelectContact(null)}
            className="text-[11px] text-zinc-300 hover:text-white cursor-pointer"
          >
            ← Tüm Mesajlar
          </button>
          <button
            type="button"
            onClick={onMarkAlertsRead}
            className="text-[10px] text-red-300 hover:text-red-200 cursor-pointer"
          >
            Okundu say
          </button>
        </div>
        {hud.notifications.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-zinc-400">
            Henüz şehir bildirimi yok.
          </div>
        ) : (
          <div className="space-y-2">
            {hud.notifications.map((n) => (
              <div key={n.id} className="rounded-xl bg-white/6 p-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
                  <span className="truncate">{n.title}</span>
                  <span className="text-[9px] text-zinc-500 shrink-0">
                    {formatTimeAgo(n.createdAt)}
                  </span>
                </div>
                <div className="text-[11px] text-zinc-300 leading-snug">{n.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeContactId) {
    const contact = CONTACTS.find((c) => c.id === activeContactId);
    const thread = messages.filter((m) => m.contactId === activeContactId);
    const handleSend = (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const pool = NPC_AUTO_REPLIES[activeContactId] ?? [
        'Mesajını aldım. Şehirde dikkatli ol.',
      ];
      const reply = pool[Math.floor(Math.random() * pool.length)];
      onSendMessage(activeContactId, clean, reply);
      setDraft('');
    };

    return (
      <div className="flex flex-col h-full min-h-[340px]">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <button
            type="button"
            onClick={() => onSelectContact(null)}
            className="text-[11px] text-zinc-300 hover:text-white cursor-pointer"
          >
            ← Geri
          </button>
          <span className="text-[12px] font-semibold text-white">
            {contact?.name ?? 'Kişi'}
          </span>
          <span className="text-[10px] text-zinc-500">{contact?.district ?? ''}</span>
        </div>

        <div className="flex-1 overflow-y-auto py-2.5 space-y-2 pr-0.5">
          {thread.length === 0 ? (
            <div className="text-[11px] text-zinc-500 text-center py-6">
              İlk mesajını göndererek sohbet başlat.
            </div>
          ) : (
            thread.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.sender === 'player' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-3 py-2 text-[11px] leading-snug ${
                    m.sender === 'player'
                      ? 'bg-red-600 text-white rounded-br-sm'
                      : 'bg-white/10 text-zinc-100 rounded-bl-sm'
                  }`}
                >
                  <div>{m.text}</div>
                  <div
                    className={`text-[9px] mt-1 ${
                      m.sender === 'player' ? 'text-red-100/75 text-right' : 'text-zinc-400'
                    }`}
                  >
                    {formatTimeAgo(m.timestamp)}
                  </div>
                </div>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <div className="flex gap-1 overflow-x-auto py-1.5 no-scrollbar">
          {['Yoldayım', 'İş var mı?', 'Konum at'].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => handleSend(q)}
              className="px-2.5 py-1 rounded-full bg-white/8 hover:bg-white/14 text-[10px] text-zinc-200 shrink-0 cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend(draft);
          }}
          className="flex items-center gap-1.5 pt-1"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Mesaj yaz..."
            className="flex-1 h-10 px-3 rounded-full bg-white/10 text-[12px] text-white placeholder:text-zinc-500 outline-none"
          />
          <button
            type="submit"
            aria-label="Gönder"
            className="w-10 h-10 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shrink-0 active:scale-95 transition-transform cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    );
  }

  const unreadAlerts = hud.notifications.filter((n) => !n.read).length;

  return (
    <div className="divide-y divide-white/8">
      <button
        type="button"
        onClick={() => onSelectContact('__alerts__')}
        className="w-full py-2.5 flex items-center gap-2.5 text-left hover:bg-white/5 rounded-lg px-1 cursor-pointer"
      >
        <div className="w-9 h-9 rounded-full bg-red-500/20 text-red-300 flex items-center justify-center text-[11px] font-bold shrink-0">
          UC
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-white">Şehir Bildirimleri</span>
            {unreadAlerts > 0 && (
              <span className="text-[10px] font-mono-num font-bold text-red-400">
                {unreadAlerts}
              </span>
            )}
          </div>
          <div className="text-[10px] text-zinc-400 truncate">
            {hud.notifications[0]?.message ?? 'Yeni sistem bildirimi yok.'}
          </div>
        </div>
      </button>

      {CONTACTS.map((c) => {
        const thread = messages.filter((m) => m.contactId === c.id);
        const last = thread[thread.length - 1];
        const unread = thread.filter((m) => m.sender !== 'player' && !m.read).length;
        return (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelectContact(c.id)}
            className="w-full py-2.5 flex items-center gap-2.5 text-left hover:bg-white/5 rounded-lg px-1 cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-zinc-800 border border-white/10 text-white flex items-center justify-center text-[11px] font-bold shrink-0">
              {getInitials(c.name)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-white truncate">{c.name}</span>
                {unread > 0 ? (
                  <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
                ) : (
                  last && (
                    <span className="text-[9px] text-zinc-500 shrink-0">
                      {formatTimeAgo(last.timestamp)}
                    </span>
                  )
                )}
              </div>
              <div className="text-[10px] text-zinc-400 truncate">
                {last?.text ?? c.message}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function CallsApp({
  callLog,
  activeCallContact,
  ringtoneStyle,
  onStartCall,
  onEndCall,
  onPlayRing,
  onSetGps,
}: {
  callLog: PhoneCallRecord[];
  activeCallContact: ContactEntry | null;
  ringtoneStyle: RingtoneStyle;
  onStartCall: (contact: ContactEntry) => void;
  onEndCall: (contact: ContactEntry, durationSec: number) => void;
  onPlayRing: (style: RingtoneStyle) => void;
  onSetGps: (x: number, z: number, label: string) => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  const [connected, setConnected] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);

  useEffect(() => {
    if (!activeCallContact) {
      setElapsed(0);
      setConnected(false);
      return;
    }
    onPlayRing(ringtoneStyle);
    const connectTimer = window.setTimeout(() => setConnected(true), 1600);
    return () => window.clearTimeout(connectTimer);
  }, [activeCallContact, onPlayRing, ringtoneStyle]);

  useEffect(() => {
    if (!activeCallContact || !connected) return;
    const id = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeCallContact, connected]);

  if (activeCallContact) {
    return (
      <div className="flex flex-col items-center justify-between h-full min-h-[340px] py-4 text-center">
        <div className="space-y-2 mt-4">
          <div className="w-20 h-20 mx-auto rounded-full bg-zinc-800 border border-white/15 flex items-center justify-center text-xl font-bold text-white shadow-lg">
            {getInitials(activeCallContact.name)}
          </div>
          <div className="text-base font-bold text-white">{activeCallContact.name}</div>
          <div className="text-[11px] text-zinc-400">{activeCallContact.role}</div>
          <div className="text-[12px] font-mono-num text-emerald-300 pt-1">
            {connected ? formatDuration(elapsed) : 'Aranıyor...'}
          </div>
          {connected && (
            <div className="max-w-[220px] mx-auto text-[11px] text-zinc-300 bg-white/8 rounded-xl px-3 py-2 mt-2">
              “{activeCallContact.message}”
            </div>
          )}
        </div>

        <div className="w-full space-y-3">
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setMuted((v) => !v)}
              className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${
                muted ? 'bg-white text-zinc-900' : 'bg-white/10 text-zinc-200'
              }`}
              aria-label="Mikrofon"
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSpeaker((v) => !v)}
              className={`w-11 h-11 rounded-full flex items-center justify-center cursor-pointer ${
                speaker ? 'bg-white text-zinc-900' : 'bg-white/10 text-zinc-200'
              }`}
              aria-label="Hoparlör"
            >
              {speaker ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                onSetGps(activeCallContact.x, activeCallContact.z, activeCallContact.name);
              }}
              className="w-11 h-11 rounded-full bg-red-500/20 text-red-300 flex items-center justify-center cursor-pointer"
              aria-label="GPS Konumu"
            >
              <Navigation className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onEndCall(activeCallContact, connected ? elapsed : 0)}
            className="w-14 h-14 mx-auto rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform cursor-pointer"
            aria-label="Aramayı kapat"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
          Hızlı Arama
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {CONTACTS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onStartCall(c)}
              className="p-2.5 rounded-xl bg-white/7 hover:bg-white/12 flex items-center gap-2 text-left active:scale-[0.98] transition-transform cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-white truncate">{c.name}</div>
                <div className="text-[9px] text-zinc-400 truncate">{c.district}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
          Arama Geçmişi
        </div>
        {callLog.length === 0 ? (
          <div className="text-[11px] text-zinc-500 py-5 text-center">
            Henüz arama kaydı yok.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {callLog.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-2 min-w-0">
                  {r.direction === 'outgoing' ? (
                    <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <ArrowDownLeft className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-white font-medium truncate">{r.contactName}</div>
                    <div className="text-[9px] text-zinc-500">{formatTimeAgo(r.timestamp)}</div>
                  </div>
                </div>
                <span className="font-mono-num text-[10px] text-zinc-400">
                  {r.durationSec > 0 ? formatDuration(r.durationSec) : 'Cevapsız'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="text-[10px] text-zinc-500">
        Aramalar oyun içi NPC simülasyonudur. Gerçek sesli çok oyunculu arama mevcut değildir.
      </div>
    </div>
  );
}

export function PhoneMapApp({
  hud,
  roads,
  onOpenFullMap,
  onClearGps,
}: {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  onOpenFullMap: () => void;
  onClearGps: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 264;
    const halfWorld = 4800;
    const toX = (wx: number) => ((wx + halfWorld) / (halfWorld * 2)) * size;
    const toY = (wz: number) => ((wz + halfWorld) / (halfWorld * 2)) * size;

    ctx.fillStyle = '#0e1726';
    ctx.fillRect(0, 0, size, size);

    // Island landmass hint
    ctx.fillStyle = '#1e242c';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.43, 0, Math.PI * 2);
    ctx.fill();

    // Real road segments
    if (roads) {
      ctx.strokeStyle = '#525b68';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const seg of roads.segments) {
        ctx.moveTo(toX(seg.ax), toY(seg.az));
        ctx.lineTo(toX(seg.bx), toY(seg.bz));
      }
      ctx.stroke();
    }

    // Active GPS Route
    if (hud.gpsRoute.length > 1) {
      ctx.strokeStyle = '#e53945';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      hud.gpsRoute.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(toX(pt.x), toY(pt.z));
        else ctx.lineTo(toX(pt.x), toY(pt.z));
      });
      ctx.stroke();
    }

    // Vehicles
    ctx.fillStyle = '#38bdf8';
    for (const v of hud.nearbyVehicles) {
      ctx.fillRect(toX(v.x) - 1.5, toY(v.z) - 1.5, 3, 3);
    }

    // Police units
    ctx.fillStyle = '#f59e0b';
    for (const p of hud.policeUnitPositions) {
      ctx.beginPath();
      ctx.arc(toX(p.x), toY(p.z), 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // GPS Target pin
    if (hud.gpsTargetPos) {
      ctx.fillStyle = '#e53945';
      ctx.beginPath();
      ctx.arc(toX(hud.gpsTargetPos.x), toY(hud.gpsTargetPos.z), 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Player marker
    const px = toX(hud.x);
    const py = toY(hud.z);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e53945';
    ctx.lineWidth = 2;
    ctx.stroke();
  }, [hud, roads]);

  return (
    <div className="space-y-2.5">
      <div className="rounded-2xl overflow-hidden border border-white/10 bg-[#0e1726]">
        <canvas ref={canvasRef} width={264} height={264} className="w-full aspect-square block" />
      </div>

      <div className="text-[11px] text-zinc-300 flex items-center justify-between">
        <span className="font-medium text-white truncate">{hud.districtName}</span>
        <span className="font-mono-num text-zinc-400">
          {hud.discoveredCount}/{hud.totalDistricts}
        </span>
      </div>

      {hud.gpsTargetName && (
        <div className="rounded-xl bg-red-500/12 p-2.5 flex items-center justify-between gap-2 text-[11px]">
          <div className="min-w-0">
            <div className="text-red-300 font-semibold truncate">{hud.gpsTargetName}</div>
            <div className="text-[10px] text-zinc-300 font-mono-num">
              {hud.gpsDistanceM !== null ? formatDist(hud.gpsDistanceM) : ''}
              {hud.gpsEtaSec !== null ? ` · ~${hud.gpsEtaSec} sn` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearGps}
            aria-label="Rotayı temizle"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-zinc-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={onOpenFullMap}
        className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-500 text-white text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
      >
        <MapIcon className="w-4 h-4" />
        Tam Ekran Haritayı Aç
      </button>
    </div>
  );
}

export function GpsApp({
  hud,
  onSetGps,
  onClearGps,
}: {
  hud: HudSnapshot;
  onSetGps: (x: number, z: number, label: string) => void;
  onClearGps: () => void;
}) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'districts' | 'places' | 'contacts'>('all');

  const items = useMemo(() => {
    const list: Array<{ id: string; group: string; label: string; x: number; z: number; dist: number }> = [];
    if (hud.activeMission) {
      list.push({
        id: 'gps-mission',
        group: 'Görev',
        label: hud.activeMission.stepLabel,
        x: hud.activeMission.targetX,
        z: hud.activeMission.targetZ,
        dist: hud.activeMission.distanceM,
      });
    }
    if (hud.activeEvent) {
      list.push({
        id: 'gps-event',
        group: 'Olay',
        label: hud.activeEvent.title,
        x: hud.activeEvent.x,
        z: hud.activeEvent.z,
        dist: hud.activeEvent.distanceM,
      });
    }
    if (tab === 'all' || tab === 'places') {
      INTERACTABLE_POIS.forEach((p) => {
        list.push({
          id: `poi-${p.id}`,
          group: 'Mekân',
          label: p.label,
          x: p.x,
          z: p.z,
          dist: Math.hypot(p.x - hud.x, p.z - hud.z),
        });
      });
      SHOPS.forEach((s) => {
        list.push({
          id: `shop-${s.id}`,
          group: 'Mağaza',
          label: s.name,
          x: s.x,
          z: s.z,
          dist: Math.hypot(s.x - hud.x, s.z - hud.z),
        });
      });
      PROPERTIES.forEach((pr) => {
        list.push({
          id: `prop-${pr.id}`,
          group: 'Emlak',
          label: pr.name,
          x: pr.x,
          z: pr.z,
          dist: Math.hypot(pr.x - hud.x, pr.z - hud.z),
        });
      });
    }
    if (tab === 'all' || tab === 'contacts') {
      CONTACTS.forEach((c) => {
        list.push({
          id: `ct-${c.id}`,
          group: 'Kişi',
          label: c.name,
          x: c.x,
          z: c.z,
          dist: Math.hypot(c.x - hud.x, c.z - hud.z),
        });
      });
    }
    if (tab === 'all' || tab === 'districts') {
      DISTRICTS.forEach((d) => {
        list.push({
          id: `dist-${d.id}`,
          group: 'Bölge',
          label: d.name,
          x: d.x,
          z: d.z,
          dist: Math.hypot(d.x - hud.x, d.z - hud.z),
        });
      });
    }

    const q = query.trim().toLowerCase();
    return list
      .filter((it) => !q || it.label.toLowerCase().includes(q) || it.group.toLowerCase().includes(q))
      .sort((a, b) => a.dist - b.dist);
  }, [hud.activeEvent, hud.activeMission, hud.x, hud.z, query, tab]);

  return (
    <div className="space-y-2.5">
      {hud.gpsTargetName && (
        <div className="rounded-xl bg-red-500/14 p-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-white truncate">
              Aktif: {hud.gpsTargetName}
            </div>
            <div className="text-[10px] font-mono-num text-red-300">
              {hud.gpsDistanceM !== null ? formatDist(hud.gpsDistanceM) : ''}
              {hud.gpsEtaSec !== null ? ` · ~${hud.gpsEtaSec} sn` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={onClearGps}
            className="px-2.5 h-8 rounded-lg bg-white/10 text-[10px] text-white cursor-pointer"
          >
            Temizle
          </button>
        </div>
      )}

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Hedef veya bölge ara..."
          className="w-full h-10 pl-8 pr-3 rounded-xl bg-white/8 text-[12px] text-white placeholder:text-zinc-500 outline-none"
        />
      </div>

      <div className="grid grid-cols-4 gap-1">
        {(
          [
            ['all', 'Tümü'],
            ['districts', 'Bölge'],
            ['places', 'Mekân'],
            ['contacts', 'Kişi'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`h-8 rounded-lg text-[10px] font-semibold cursor-pointer ${
              tab === id ? 'bg-red-600 text-white' : 'bg-white/6 text-zinc-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="divide-y divide-white/8">
        {items.slice(0, 28).map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onSetGps(it.x, it.z, it.label)}
            className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 px-1 rounded cursor-pointer"
          >
            <div className="min-w-0">
              <div className="text-[12px] text-white font-medium truncate">{it.label}</div>
              <div className="text-[10px] text-zinc-500">{it.group}</div>
            </div>
            <span className="font-mono-num text-[10px] text-red-300 shrink-0">
              {formatDist(it.dist)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function BankApp({ hud }: { hud: HudSnapshot }) {
  const ownedProps = PROPERTIES.filter((p) => hud.ownedProperties.includes(p.id));
  const propertyValue = ownedProps.reduce((sum, p) => sum + p.price, 0);

  return (
    <div className="space-y-3">
      <div className="rounded-2xl p-3.5 bg-gradient-to-br from-emerald-600/30 via-emerald-900/25 to-zinc-900 border border-emerald-400/20 space-y-2">
        <div className="text-[10px] uppercase tracking-wider text-emerald-200/80">
          UNDERCITY Bank · Ana Hesap
        </div>
        <div className="text-2xl font-bold font-mono-num text-white">
          {formatMoney(hud.cash)}
        </div>
        <div className="flex items-center gap-3 text-[10px] text-emerald-100/80 pt-1">
          <span className="flex items-center gap-1">
            <Star className="w-3 h-3" /> {hud.reputation} İtibar
          </span>
          <span className="flex items-center gap-1">
            <Building2 className="w-3 h-3" /> {formatMoney(propertyValue)} Mülk
          </span>
        </div>
      </div>

      <div>
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
          Hesap Hareketleri
        </div>
        {hud.ledger.length === 0 ? (
          <div className="text-[11px] text-zinc-500 py-6 text-center">
            Henüz kayıtlı işlem yok. Görev tamamlayarak veya alışveriş yaparak işlem oluştur.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {hud.ledger.map((tx) => (
              <div key={tx.id} className="py-2 flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <div className="text-zinc-100 truncate">{tx.reason}</div>
                  <div className="text-[9px] text-zinc-500">{formatTimeAgo(tx.timestamp)}</div>
                </div>
                <span
                  className={`font-mono-num font-semibold shrink-0 ${
                    tx.delta >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {tx.delta >= 0 ? '+' : ''}
                  {formatMoney(tx.delta)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
