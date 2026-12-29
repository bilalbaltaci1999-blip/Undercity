import { useEffect, useState } from 'react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';
import { OPENING_STORY_BEATS } from '../game/systems/voiceover';

interface StoryOverlayProps {
  muted: boolean;
  onSpeakBeat: (text: string, speaker: string) => void;
  onStopVoice: () => void;
  onFinish: () => void;
}

/**
 * Skippable Turkish Story-Narrated Opening Briefing.
 * Plays offline Turkish SpeechSynthesis dubbing synchronized with editorial subtitles
 * over the live city viewport after clicking OYNA.
 */
export function StoryOverlay({ muted, onSpeakBeat, onStopVoice, onFinish }: StoryOverlayProps) {
  const [beatIdx, setBeatIdx] = useState(0);
  const beat = OPENING_STORY_BEATS[beatIdx];

  useEffect(() => {
    if (!beat) {
      onStopVoice();
      onFinish();
      return;
    }
    if (!muted) {
      onSpeakBeat(beat.text, beat.speaker);
    }
    const timer = window.setTimeout(() => {
      if (beatIdx + 1 >= OPENING_STORY_BEATS.length) {
        onStopVoice();
        onFinish();
      } else {
        setBeatIdx((i) => i + 1);
      }
    }, beat.durationMs);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatIdx]);

  if (!beat) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 pointer-events-none px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex justify-center">
      <div className="pointer-events-auto w-full max-w-2xl rounded-xl bg-gradient-to-t from-[#0b0d12]/96 via-[#10141c]/92 to-[#10141c]/82 backdrop-blur-md border border-white/15 shadow-2xl px-5 py-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-red-400">
              {muted ? (
                <VolumeX className="w-3.5 h-3.5 text-zinc-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-red-400" />
              )}
              <span>{beat.title}</span>
            </div>
            <div className="text-xs font-semibold text-amber-300 mt-0.5">{beat.speaker}</div>
          </div>

          <button
            onClick={() => {
              onStopVoice();
              onFinish();
            }}
            className="min-h-[38px] px-3.5 rounded-lg bg-white/10 hover:bg-red-600/85 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            Atla
            <FastForward className="w-3.5 h-3.5" />
          </button>
        </div>

        <p className="text-sm sm:text-[15px] text-zinc-100 leading-relaxed font-medium">
          “{beat.text}”
        </p>

        <div className="flex gap-1.5 pt-0.5">
          {OPENING_STORY_BEATS.map((_, i) => (
            <div
              key={i}
              className="h-1 flex-1 rounded-full bg-white/15 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  i < beatIdx
                    ? 'w-full bg-red-500'
                    : i === beatIdx
                      ? 'w-full bg-amber-400'
                      : 'w-0'
                }`}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
