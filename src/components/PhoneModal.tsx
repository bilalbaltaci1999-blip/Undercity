import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  MessageSquare,
  Phone,
  Map as MapIcon,
  Navigation,
  Globe,
  Landmark,
  Car,
  Image as ImageIcon,
  Camera,
  Settings,
  Briefcase,
  Radio,
  CloudSun,
  StickyNote,
  Sparkles,
  ChevronLeft,
  X,
  Wifi,
  BatteryFull,
  Signal,
  Home,
} from 'lucide-react';
import { ContactEntry, HudSnapshot, WeatherMode } from '../game/types';
import { RoadNetwork } from '../game/world/roadNetwork';
import {
  PhonePersistData,
  PhoneSettings,
  RingtoneStyle,
  loadPhoneData,
  savePhoneData,
} from '../game/systems/phoneStorage';
import {
  APP_TITLES,
  PhoneAppId,
  WALLPAPERS,
  WEATHER_META,
  formatClock,
} from './phone/phoneTypes';
import {
  BankApp,
  CallsApp,
  ContactsApp,
  GpsApp,
  MessagesApp,
  PhoneMapApp,
} from './phone/PhoneAppsCore';
import {
  InternetApp,
  JobsApp,
  SocialApp,
  VehiclesApp,
  WeatherApp,
} from './phone/PhoneAppsCity';
import {
  CameraApp,
  GalleryApp,
  MusicApp,
  NotesApp,
  PhoneSettingsApp,
} from './phone/PhoneAppsMedia';

interface PhoneModalProps {
  hud: HudSnapshot;
  roads: RoadNetwork | null;
  closing?: boolean;
  backSignal: number;
  onClose: () => void;
  onStartMission: (id: string) => void;
  onCancelMission: () => void;
  onSetGps: (x: number, z: number, label: string) => void;
  onClearGps: () => void;
  onOpenMap: () => void;
  onOpenGarage: (label: string) => void;
  onMarkAlertsRead: () => void;
  onManualSave: () => void;
  onSetWeather: (w: WeatherMode) => void;
  onToggleMute: () => void;
  onSetRadio: (playing: boolean, station: number, volume?: number) => void;
  onCapturePhoto: () => string | null;
  onPlayRing: (style: RingtoneStyle) => void;
  onPlayMessagePing: () => void;
}

const APP_GRID: Array<{
  id: PhoneAppId;
  label: string;
  bg: string;
  icon: typeof Users;
}> = [
  { id: 'contacts', label: 'Kişiler', bg: 'from-zinc-600 to-zinc-800', icon: Users },
  { id: 'messages', label: 'Mesajlar', bg: 'from-emerald-500 to-emerald-700', icon: MessageSquare },
  { id: 'calls', label: 'Aramalar', bg: 'from-green-500 to-teal-700', icon: Phone },
  { id: 'map', label: 'Harita', bg: 'from-sky-500 to-blue-700', icon: MapIcon },
  { id: 'gps', label: 'GPS', bg: 'from-red-500 to-rose-700', icon: Navigation },
  { id: 'internet', label: 'İnternet', bg: 'from-cyan-500 to-sky-700', icon: Globe },
  { id: 'bank', label: 'Banka', bg: 'from-emerald-600 to-green-800', icon: Landmark },
  { id: 'vehicles', label: 'Araçlar', bg: 'from-slate-500 to-slate-800', icon: Car },
  { id: 'gallery', label: 'Galeri', bg: 'from-violet-500 to-purple-700', icon: ImageIcon },
  { id: 'camera', label: 'Kamera', bg: 'from-neutral-600 to-neutral-900', icon: Camera },
  { id: 'jobs', label: 'İşler', bg: 'from-amber-500 to-orange-700', icon: Briefcase },
  { id: 'social', label: 'Sokak', bg: 'from-rose-500 to-pink-700', icon: Sparkles },
  { id: 'music', label: 'Müzik', bg: 'from-indigo-500 to-blue-800', icon: Radio },
  { id: 'weather', label: 'Hava', bg: 'from-sky-400 to-indigo-600', icon: CloudSun },
  { id: 'notes', label: 'Notlar', bg: 'from-yellow-500 to-amber-700', icon: StickyNote },
  { id: 'settings', label: 'Ayarlar', bg: 'from-zinc-500 to-zinc-700', icon: Settings },
];

export function PhoneModal({
  hud,
  roads,
  closing = false,
  backSignal,
  onClose,
  onStartMission,
  onCancelMission,
  onSetGps,
  onClearGps,
  onOpenMap,
  onOpenGarage,
  onMarkAlertsRead,
  onManualSave,
  onSetWeather,
  onToggleMute,
  onSetRadio,
  onCapturePhoto,
  onPlayRing,
  onPlayMessagePing,
}: PhoneModalProps) {
  const [phoneData, setPhoneData] = useState<PhonePersistData>(() => loadPhoneData());
  const [activeApp, setActiveApp] = useState<PhoneAppId>('home');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeCallContact, setActiveCallContact] = useState<ContactEntry | null>(null);
  const [entered, setEntered] = useState(false);
  const [dismissedBannerId, setDismissedBannerId] = useState<string | null>(null);
  const prevBackRef = useRef(backSignal);
  const replyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setEntered(true));
    return () => {
      cancelAnimationFrame(raf);
      if (replyTimerRef.current !== null) {
        window.clearTimeout(replyTimerRef.current);
      }
    };
  }, []);

  const persist = useCallback((updater: (prev: PhonePersistData) => PhonePersistData) => {
    let result: { ok: boolean; trimmed?: boolean } = { ok: true };
    setPhoneData((prev) => {
      const next = updater(prev);
      result = savePhoneData(next);
      return next;
    });
    return result;
  }, []);

  const handleBack = useCallback(() => {
    if (activeCallContact) {
      setActiveCallContact(null);
      return;
    }
    if (activeApp === 'messages' && activeChatId) {
      setActiveChatId(null);
      return;
    }
    if (activeApp !== 'home') {
      setActiveApp('home');
      return;
    }
    onClose();
  }, [activeApp, activeCallContact, activeChatId, onClose]);

  // Honor Escape / external back button cleanly: chat/call -> home -> close
  useEffect(() => {
    if (backSignal !== prevBackRef.current) {
      prevBackRef.current = backSignal;
      handleBack();
    }
  }, [backSignal, handleBack]);

  const wallpaper = useMemo(
    () =>
      WALLPAPERS.find((w) => w.id === phoneData.settings.wallpaper) ?? WALLPAPERS[0],
    [phoneData.settings.wallpaper]
  );

  const unreadMsgCount = useMemo(
    () =>
      phoneData.messages.filter((m) => m.sender !== 'player' && !m.read).length +
      hud.notifications.filter((n) => !n.read).length,
    [hud.notifications, phoneData.messages]
  );

  const jobBadgeCount = useMemo(
    () =>
      (hud.activeEvent ? 1 : 0) +
      hud.missionsSummary.filter((m) => m.status === 'available').length,
    [hud.activeEvent, hud.missionsSummary]
  );

  const latestUnreadAlert = hud.notifications.find((n) => !n.read && n.id !== dismissedBannerId);

  const handleUpdateSettings = (patch: Partial<PhoneSettings>) => {
    persist((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleSendMessage = (contactId: string, text: string, autoReply: string) => {
    persist((prev) => ({
      ...prev,
      messages: [
        ...prev.messages,
        {
          id: `m-${Date.now()}`,
          contactId,
          sender: 'player',
          text,
          timestamp: Date.now(),
          read: true,
        },
      ],
    }));

    if (replyTimerRef.current !== null) window.clearTimeout(replyTimerRef.current);
    replyTimerRef.current = window.setTimeout(() => {
      onPlayMessagePing();
      persist((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `mr-${Date.now()}`,
            contactId,
            sender: 'npc',
            text: autoReply,
            timestamp: Date.now(),
            read: false,
          },
        ],
      }));
    }, 950);
  };

  const handleMarkThreadRead = useCallback(
    (contactId: string) => {
      setPhoneData((prev) => {
        const hasUnread = prev.messages.some(
          (m) => m.contactId === contactId && m.sender !== 'player' && !m.read
        );
        if (!hasUnread) return prev;
        const next: PhonePersistData = {
          ...prev,
          messages: prev.messages.map((m) =>
            m.contactId === contactId ? { ...m, read: true } : m
          ),
        };
        savePhoneData(next);
        return next;
      });
    },
    []
  );

  const handleEndCall = (contact: ContactEntry, durationSec: number) => {
    persist((prev) => ({
      ...prev,
      callLog: [
        {
          id: `call-${Date.now()}`,
          contactId: contact.id,
          contactName: contact.name,
          direction: 'outgoing' as const,
          durationSec,
          timestamp: Date.now(),
        },
        ...prev.callLog,
      ].slice(0, 30),
    }));
    setActiveCallContact(null);
  };

  const handleCapturePhoto = () => {
    const dataUrl = onCapturePhoto();
    if (!dataUrl) return { ok: false };
    const photoId = `ph-${Date.now()}`;
    return persist((prev) => ({
      ...prev,
      gallery: [
        {
          id: photoId,
          dataUrl,
          caption: hud.districtName,
          districtName: hud.districtName,
          timeOfDayLabel: `${formatClock(hud.timeOfDay)} · ${WEATHER_META[hud.weather].label}`,
          createdAt: Date.now(),
        },
        ...prev.gallery,
      ].slice(0, 12),
    }));
  };

  const handleSaveNote = (note: { id?: string; title: string; body: string }) => {
    persist((prev) => {
      if (note.id) {
        return {
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === note.id
              ? { ...n, title: note.title, body: note.body, updatedAt: Date.now() }
              : n
          ),
        };
      }
      return {
        ...prev,
        notes: [
          {
            id: `note-${Date.now()}`,
            title: note.title,
            body: note.body,
            updatedAt: Date.now(),
          },
          ...prev.notes,
        ],
      };
    });
  };

  const handleDeleteNote = (id: string) => {
    persist((prev) => ({ ...prev, notes: prev.notes.filter((n) => n.id !== id) }));
  };

  const handleToggleLike = (postId: string) => {
    persist((prev) => ({
      ...prev,
      socialPosts: prev.socialPosts.map((p) =>
        p.id === postId
          ? {
              ...p,
              likedByMe: !p.likedByMe,
              likes: p.likedByMe ? Math.max(0, p.likes - 1) : p.likes + 1,
            }
          : p
      ),
    }));
  };

  const handleCreatePost = (text: string) => {
    persist((prev) => ({
      ...prev,
      socialPosts: [
        {
          id: `sp-${Date.now()}`,
          author: 'Sen',
          handle: '@oyuncu',
          district: hud.districtName,
          text,
          timestamp: Date.now(),
          likes: 0,
          likedByMe: false,
          isUser: true,
        },
        ...prev.socialPosts,
      ],
    }));
  };

  const handleSetGpsAndHint = (x: number, z: number, label: string) => {
    onSetGps(x, z, label);
    onPlayMessagePing();
  };

  const visibleSlide = entered && !closing;

  return (
    <div
      className="fixed inset-0 z-40 pointer-events-none flex items-end justify-center sm:justify-end p-2 sm:p-5"
      aria-label="Akıllı Telefon"
    >
      {/* Smartphone Hardware Frame (Vertical GTA 5-style placement bottom-right on desktop) */}
      <div
        className={`pointer-events-auto relative w-[min(310px,92vw)] h-[min(600px,88vh)] rounded-[38px] bg-[#08090c] p-[9px] border border-zinc-700/80 shadow-[0_28px_70px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.06)_inset] transition-all duration-200 ease-out will-change-transform ${
          visibleSlide ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-12 opacity-0 scale-95'
        }`}
      >
        {/* Subtle side buttons */}
        <div className="pointer-events-none absolute -left-[3px] top-24 w-[3px] h-9 rounded-l bg-zinc-700/90" />
        <div className="pointer-events-none absolute -left-[3px] top-36 w-[3px] h-12 rounded-l bg-zinc-700/90" />
        <div className="pointer-events-none absolute -right-[3px] top-28 w-[3px] h-14 rounded-r bg-zinc-700/90" />

        {/* Screen Glass */}
        <div
          className="relative w-full h-full rounded-[30px] overflow-hidden flex flex-col text-white"
          style={{
            background: wallpaper.background,
            filter: `brightness(${phoneData.settings.brightness})`,
          }}
        >
          {/* Subtle glass reflection sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(125deg,rgba(255,255,255,0.09)_0%,rgba(255,255,255,0.02)_28%,transparent_52%)] z-20"
          />

          {/* Top Notch / Speaker + Status Bar */}
          <div className="relative z-30 shrink-0 px-4 pt-2.5 pb-1.5 flex items-center justify-between text-[10px] font-mono-num text-zinc-100">
            <span className="font-semibold tracking-tight">{formatClock(hud.timeOfDay)}</span>
            <div className="w-16 h-4 rounded-full bg-black/90 flex items-center justify-center gap-1.5 border border-white/10">
              <div className="w-6 h-1 rounded-full bg-zinc-800" />
              <div className="w-1.5 h-1.5 rounded-full bg-sky-900/90 ring-1 ring-white/10" />
            </div>
            <div className="flex items-center gap-1 text-zinc-200">
              <Signal className="w-3 h-3" />
              <Wifi className="w-3 h-3" />
              <BatteryFull className="w-3.5 h-3.5" />
            </div>
          </div>

          {/* Incoming Notification Banner */}
          {phoneData.settings.notificationsEnabled &&
            latestUnreadAlert &&
            activeApp === 'home' && (
              <button
                type="button"
                onClick={() => {
                  setDismissedBannerId(latestUnreadAlert.id);
                  setActiveChatId('__alerts__');
                  setActiveApp('messages');
                }}
                className="relative z-30 mx-2.5 mb-1.5 rounded-2xl bg-black/70 border border-white/15 px-3 py-2 text-left flex items-start justify-between gap-2 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold text-red-300 truncate">
                    {latestUnreadAlert.title}
                  </div>
                  <div className="text-[10px] text-zinc-200 truncate">
                    {latestUnreadAlert.message}
                  </div>
                </div>
                <span className="text-[9px] text-zinc-400 shrink-0">Aç</span>
              </button>
            )}

          {/* Active App Header */}
          {activeApp !== 'home' && (
            <div className="relative z-30 shrink-0 px-3 py-2 flex items-center justify-between border-b border-white/10 bg-black/30">
              <button
                type="button"
                onClick={handleBack}
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 cursor-pointer"
                aria-label="Geri"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-[13px] font-semibold tracking-tight text-white">
                {APP_TITLES[activeApp]}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
                aria-label="Telefonu kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Main Screen Content */}
          <div className="relative z-10 flex-1 overflow-y-auto px-3.5 py-2.5 no-scrollbar">
            {activeApp === 'home' && (
              <div className="flex flex-col justify-between h-full gap-3">
                {/* Home Clock & City Header */}
                <div className="pt-2 pb-1 text-center">
                  <div className="text-3xl font-bold font-mono-num tracking-tight text-white drop-shadow">
                    {formatClock(hud.timeOfDay)}
                  </div>
                  <div className="text-[10px] text-zinc-300 mt-0.5">
                    {hud.districtName} · {WEATHER_META[hud.weather].label}
                    {hud.inVehicle ? ' · Sürüş' : ''}
                  </div>
                </div>

                {/* 4x4 App Icon Grid (All 16 Requested Apps) */}
                <div className="grid grid-cols-4 gap-x-2 gap-y-3 pb-1">
                  {APP_GRID.map((app) => {
                    const Icon = app.icon;
                    const badge =
                      app.id === 'messages'
                        ? unreadMsgCount
                        : app.id === 'jobs'
                          ? jobBadgeCount
                          : 0;
                    return (
                      <button
                        key={app.id}
                        type="button"
                        onClick={() => setActiveApp(app.id)}
                        className="flex flex-col items-center gap-1 group cursor-pointer active:scale-92 transition-transform"
                      >
                        <div
                          className={`relative w-12 h-12 rounded-2xl bg-gradient-to-br ${app.bg} shadow-[0_6px_14px_rgba(0,0,0,0.45)] border border-white/15 flex items-center justify-center`}
                        >
                          <Icon className="w-5 h-5 text-white" />
                          {badge > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 border border-black text-[9px] font-bold font-mono-num text-white flex items-center justify-center">
                              {badge > 9 ? '9+' : badge}
                            </span>
                          )}
                        </div>
                        <span className="text-[9.5px] font-medium text-zinc-100 leading-none truncate max-w-full drop-shadow">
                          {app.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Compact Home Footer Hint */}
                <div className="flex items-center justify-between text-[9px] text-zinc-400 px-1">
                  <span>UC-OS</span>
                  <span>{hud.radioPlaying ? 'Radyo Açık' : 'P / ESC'}</span>
                </div>
              </div>
            )}

            {activeApp === 'contacts' && (
              <ContactsApp
                hud={hud}
                onSetGps={handleSetGpsAndHint}
                onOpenChat={(id) => {
                  setActiveChatId(id);
                  setActiveApp('messages');
                }}
                onCallContact={(c) => {
                  setActiveCallContact(c);
                  setActiveApp('calls');
                }}
              />
            )}

            {activeApp === 'messages' && (
              <MessagesApp
                hud={hud}
                messages={phoneData.messages}
                activeContactId={activeChatId}
                onSelectContact={setActiveChatId}
                onSendMessage={handleSendMessage}
                onMarkThreadRead={handleMarkThreadRead}
                onMarkAlertsRead={onMarkAlertsRead}
              />
            )}

            {activeApp === 'calls' && (
              <CallsApp
                callLog={phoneData.callLog}
                activeCallContact={activeCallContact}
                ringtoneStyle={phoneData.settings.ringtoneStyle}
                onStartCall={(c) => setActiveCallContact(c)}
                onEndCall={handleEndCall}
                onPlayRing={onPlayRing}
                onSetGps={handleSetGpsAndHint}
              />
            )}

            {activeApp === 'map' && (
              <PhoneMapApp
                hud={hud}
                roads={roads}
                onOpenFullMap={onOpenMap}
                onClearGps={onClearGps}
              />
            )}

            {activeApp === 'gps' && (
              <GpsApp hud={hud} onSetGps={handleSetGpsAndHint} onClearGps={onClearGps} />
            )}

            {activeApp === 'internet' && (
              <InternetApp
                hud={hud}
                onSetGps={handleSetGpsAndHint}
                onOpenGarage={onOpenGarage}
              />
            )}

            {activeApp === 'bank' && <BankApp hud={hud} />}

            {activeApp === 'vehicles' && (
              <VehiclesApp
                hud={hud}
                onSetGps={handleSetGpsAndHint}
                onOpenGarage={onOpenGarage}
              />
            )}

            {activeApp === 'gallery' && (
              <GalleryApp
                photos={phoneData.gallery}
                onDeletePhoto={(id) =>
                  persist((prev) => ({
                    ...prev,
                    gallery: prev.gallery.filter((p) => p.id !== id),
                  }))
                }
                onOpenCamera={() => setActiveApp('camera')}
              />
            )}

            {activeApp === 'camera' && (
              <CameraApp
                hud={hud}
                onCapturePhoto={handleCapturePhoto}
                onOpenGallery={() => setActiveApp('gallery')}
              />
            )}

            {activeApp === 'jobs' && (
              <JobsApp
                hud={hud}
                onStartMission={onStartMission}
                onCancelMission={onCancelMission}
                onSetGps={handleSetGpsAndHint}
              />
            )}

            {activeApp === 'social' && (
              <SocialApp
                hud={hud}
                posts={phoneData.socialPosts}
                onToggleLike={handleToggleLike}
                onCreatePost={handleCreatePost}
              />
            )}

            {activeApp === 'music' && <MusicApp hud={hud} onSetRadio={onSetRadio} />}

            {activeApp === 'weather' && (
              <WeatherApp hud={hud} onSetWeather={onSetWeather} />
            )}

            {activeApp === 'notes' && (
              <NotesApp
                notes={phoneData.notes}
                onSaveNote={handleSaveNote}
                onDeleteNote={handleDeleteNote}
              />
            )}

            {activeApp === 'settings' && (
              <PhoneSettingsApp
                hud={hud}
                settings={phoneData.settings}
                onUpdateSettings={handleUpdateSettings}
                onTestRing={onPlayRing}
                onToggleMute={onToggleMute}
                onManualSave={onManualSave}
              />
            )}
          </div>

          {/* Bottom Home / Navigation Bar (Thumb Zone) */}
          <div className="relative z-30 shrink-0 px-5 pt-1.5 pb-2.5 flex items-center justify-between bg-black/35 border-t border-white/8">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Geri"
              className="w-10 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveCallContact(null);
                setActiveChatId(null);
                setActiveApp('home');
              }}
              aria-label="Ana ekran"
              className="w-24 h-8 flex items-center justify-center cursor-pointer group"
            >
              {activeApp === 'home' ? (
                <span className="w-20 h-1 rounded-full bg-white/80 group-hover:bg-white" />
              ) : (
                <Home className="w-4 h-4 text-zinc-200 group-hover:text-white" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="w-10 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
