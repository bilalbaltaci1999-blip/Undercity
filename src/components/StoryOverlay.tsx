import { useCallback, useEffect, useRef, useState } from 'react';
import { FastForward, Loader2, Volume2, VolumeX } from 'lucide-react';
import { OPENING_STORY_BEATS } from '../game/systems/voiceover';
import { VoiceEmotion, VoiceRole, VoiceStateHud } from '../game/types';

interface StoryOverlayProps {
  muted: boolean;
  voiceEnabled: boolean;
  subtitlesEnabled: boolean;
  voiceState: VoiceStateHud;
  onSpeakBeat: (
    text: string,
    speaker: string,
    role: VoiceRole,
    emotion: VoiceEmotion,
    onDone?: () => void
  ) => void;
  onStopVoice: () => void;
  onFinish: () => void;
}

/**
 * Skippable Turkish Story-Narrated Opening Briefing.
 * Waits for each beat's full dubbing playback to complete before advancing,
 * never chopping sentences mid-speech during TTS synthesis or narration.
 */
export function StoryOverlay({
  muted,
  voiceEnabled,
  subtitlesEnabled,
  voiceState,
  onSpeakBeat,
  onStopVoice,
  onFinish,
}: StoryOverlayProps) {
  const [beatIdx, setBeatIdx] = useState(0);
  const beat = OPENING_STORY_BEATS[beatIdx];

  const advancedRef = useRef(false);
  const beatStartedAtRef = useRef(0);
  const sawActiveVoiceRef = useRef(false);
  const lastActivityRef = useRef(0);
  const lastProgressRef = useRef(-1);
  const pauseTimerRef = useRef<number | null>(null);

  const onSpeakBeatRef = useRef(onSpeakBeat);
  onSpeakBeatRef.current = onSpeakBeat;
  const onStopVoiceRef = useRef(onStopVoice);
  onStopVoiceRef.current = onStopVoice;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;
  const beatIdxRef = useRef(beatIdx);
  beatIdxRef.current = beatIdx;

  const clearPauseTimer = useCallback(() => {
    if (pauseTimerRef.current !== null) {
      window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
  }, []);

  const advanceBeat = useCallback(() => {
    if (advancedRef.current) return;
    advancedRef.current = true;
    clearPauseTimer();
    const cur = beatIdxRef.current;
    if (cur + 1 >= OPENING_STORY_BEATS.length) {
      onStopVoiceRef.current();
      onFinishRef.current();
    } else {
      setBeatIdx(cur + 1);
    }
  }, [clearPauseTimer]);

  // Start speaking current beat (or reading timer when muted/voice off)
  useEffect(() => {
    advancedRef.current = false;
    sawActiveVoiceRef.current = false;
    lastProgressRef.current = -1;
    const now = performance.now();
    beatStartedAtRef.current = now;
    lastActivityRef.current = now;
    clearPauseTimer();

    if (!beat) {
      onStopVoiceRef.current();
      onFinishRef.current();
      return;
    }

    if (!mutedRef.current && voiceEnabledRef.current) {
      onSpeakBeatRef.current(beat.text, beat.speaker, beat.role, beat.emotion, () => {
        if (advancedRef.current) return;
        clearPauseTimer();
        // Comfortable natural pause between story chapters after narration completes
        pauseTimerRef.current = window.setTimeout(advanceBeat, 700);
      });
      return () => {
        clearPauseTimer();
      };
    }

    // Muted or voice disabled: comfortable full reading window
    pauseTimerRef.current = window.setTimeout(advanceBeat, beat.durationMs);
    return () => {
      clearPauseTimer();
    };
  }, [beat, beatIdx, advanceBeat, clearPauseTimer]);

  // Track real playback activity so the stall watchdog never interrupts live speech
  useEffect(() => {
    if (voiceState.channel === 'story' && (voiceState.status === 'loading' || voiceState.status === 'speaking')) {
      sawActiveVoiceRef.current = true;
      if (voiceState.status === 'loading' || voiceState.progress !== lastProgressRef.current) {
        lastProgressRef.current = voiceState.progress;
        lastActivityRef.current = performance.now();
      }
    }
  }, [voiceState.channel, voiceState.status, voiceState.progress]);

  // Stall-only recovery watchdog: never interrupts active narration or TTS loading
  useEffect(() => {
    if (!beat) return;
    if (muted || !voiceEnabled) return;

    const id = window.setInterval(() => {
      if (advancedRef.current || pauseTimerRef.current !== null) return;
      const now = performance.now();
      const sinceStart = now - beatStartedAtRef.current;
      const sinceActivity = now - lastActivityRef.current;
      const storyActive =
        voiceState.channel === 'story' && (voiceState.status === 'loading' || voiceState.status === 'speaking');

      // Wait patiently while story TTS is loading or speaking (only recover if completely frozen for 25s)
      if (storyActive) {
        if (sinceActivity > 25_000) advanceBeat();
        return;
      }

      // Audio finished cleanly but callback was missed, or voice system stayed idle unexpectedly
      const idleGraceMs = sawActiveVoiceRef.current ? 1800 : Math.max(beat.durationMs + 4000, 12_000);
      if (sinceStart > idleGraceMs && sinceActivity > (sawActiveVoiceRef.current ? 1600 : 8000)) {
        advanceBeat();
      }
    }, 350);

    return () => window.clearInterval(id);
  }, [beat, beatIdx, muted, voiceEnabled, voiceState.channel, voiceState.status, advanceBeat]);

  // If user toggles mute/voice-off mid-chapter, let them finish reading before advancing
  useEffect(() => {
    if (!beat || advancedRef.current) return;
    if ((muted || !voiceEnabled) && pauseTimerRef.current === null) {
      pauseTimerRef.current = window.setTimeout(advanceBeat, beat.durationMs);
    }
  }, [muted, voiceEnabled, beat, advanceBeat]);

  if (!beat) return null;

  const isLoading = !muted && voiceEnabled && voiceState.status === 'loading' && voiceState.channel === 'story';
  const isSpeaking = !muted && voiceEnabled && voiceState.status === 'speaking' && voiceState.channel === 'story';
  const activeBarPct = isSpeaking ? Math.max(4, Math.min(100, Math.round(voiceState.progress * 100))) : isLoading ? 18 : 100;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 pointer-events-none px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex justify-center">
      <div className="pointer-events-auto w-full max-w-2xl rounded-xl bg-gradient-to-t from-[#0b0d12]/96 via-[#10141c]/92 to-[#10141c]/82 backdrop-blur-md border border-white/15 shadow-2xl px-5 py-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-red-400">
              {muted || !voiceEnabled ? (
                <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
              ) : isLoading ? (
                <Loader2 className="w-3.5 h-3.5 text-amber-300 animate-spin" />
              ) : (
                <Volume2 className={`w-3.5 h-3.5 ${isSpeaking ? 'text-emerald-400' : 'text-red-400'}`} />
              )}
              <span>{beat.title}</span>
              {isSpeaking && voiceState.source === 'gemini' && (
                <span className="text-[9px] tracking-wider text-emerald-400">· DUBLAJ</span>
              )}
            </div>
            <div className="text-xs font-semibold text-amber-300 mt-0.5">{beat.speaker}</div>
          </div>

          <button
            onClick={() => {
              clearPauseTimer();
              onStopVoice();
              onFinish();
            }}
            className="min-h-[38px] px-3.5 rounded-lg bg-white/10 hover:bg-red-600/85 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            Atla
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {(subtitlesEnabled || muted || !voiceEnabled) && (
          <p className="text-sm sm:text-[15px] text-zinc-100 leading-relaxed font-medium">
            “{beat.text}”
          </p>
        )}

        <div className="flex gap-1.5 pt-0.5">
          {OPENING_STORY_BEATS.map((_, i) => (
            <div
              key={i}
              className="h-1 flex-1 rounded-full bg-white/15 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  i < beatIdx
                    ? 'bg-red-500'
                    : i === beatIdx
                      ? 'bg-amber-400'
                      : 'bg-transparent'
                }`}
                style={{ width: i < beatIdx ? '100%' : i === beatIdx ? `${activeBarPct}%` : '0%' }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
