import { useCallback, useEffect, useLayoutEffect, useRef, type MutableRefObject } from 'react';
import type { PlaybackTimeline, Score } from '@/lib/webmscore-loader';
import {
  parsePlayerCommand,
  PLAYER_MESSAGE_VERSION,
  type HighlightMode,
  type PlayerEventName,
} from '@/lib/playback/player-message-api';
import { hostTimeline, seekedDetail, type SeekedDetail } from '@/lib/playback/media-sync';
import { noteEventsFromMidi, type PlayerNoteEvent } from '@/lib/playback/note-events';

type TransportState = 'idle' | 'preparing' | 'playing' | 'paused' | 'ended' | 'unavailable';

type Options = {
  parentOrigin: string | null;
  playerId: string;
  /** False for `audio=off`: play commands are ignored; the host drives the cursor with `set-cursor`. */
  audioEnabled: boolean;
  scoreRef: MutableRefObject<Score | null>;
  timeline: PlaybackTimeline | null;
  transportStateRef: MutableRefObject<TransportState>;
  startMsRef: MutableRefObject<number>;
  togglePlayPause: () => Promise<unknown> | unknown;
  stopAt: (targetMs: number, nextState?: TransportState) => Promise<unknown> | unknown;
  /** The player's own seek (telemetry plus transport). */
  seek: (targetMs: number) => void;
  setVolume: (volume: number) => void;
  setFollow: (follow: boolean) => void;
  setHighlight: (mode: HighlightMode) => void;
};

/**
 * The player's side of the host message protocol (docs/EMBED_CONTRACT.md):
 * posts events to the configured parent origin and runs the host's commands.
 */
export function useHostMessaging(options: Options) {
  const { parentOrigin, playerId } = options;
  const latest = useRef(options);
  // Commands and callbacks run after commit, so they always see the options of the last render.
  useLayoutEffect(() => {
    latest.current = options;
  });
  // Note events depend on the score and on the playback options the timeline used.
  const noteCacheRef = useRef<{ key: string; notes: Promise<PlayerNoteEvent[]> } | null>(null);

  const postPlayerEvent = useCallback(
    (event: PlayerEventName, detail?: Record<string, unknown>) => {
      if (!parentOrigin || window.parent === window) return;
      window.parent.postMessage(
        {
          type: 'ots-player:event',
          version: PLAYER_MESSAGE_VERSION,
          playerId,
          event,
          ...(detail ? { detail } : {}),
        },
        parentOrigin,
      );
    },
    [parentOrigin, playerId],
  );

  /** A seek the listener made in the player (score click or slider), reported so a host can follow it. */
  const userSeek = useCallback(
    (targetMs: number, source: SeekedDetail['source']) => {
      latest.current.seek(targetMs);
      postPlayerEvent('seeked', { ...seekedDetail(latest.current.timeline, targetMs, source) });
    },
    [postPlayerEvent],
  );

  const replyNoteEvents = useCallback(
    async (requestId: string | undefined) => {
      const { scoreRef, timeline } = latest.current;
      const score = scoreRef.current;
      const reply = (detail: Record<string, unknown>) =>
        postPlayerEvent('note-events', { ...(requestId ? { requestId } : {}), ...detail });
      if (!score?.saveMidi) {
        reply({ error: 'This engine cannot export note events.' });
        return;
      }
      try {
        const accepted = await Promise.resolve(score.playbackOptions?.() ?? null).catch(() => null);
        const playRepeats = accepted?.playRepeats ?? true;
        const tempoMultiplier = accepted?.tempoMultiplier ?? 1;
        const key = `${accepted?.revision ?? 0}:${playRepeats}:${tempoMultiplier}`;
        if (noteCacheRef.current?.key !== key || latest.current.scoreRef.current !== score) {
          noteCacheRef.current = {
            key,
            notes: score
              .saveMidi(playRepeats, false)
              .then((bytes) =>
                noteEventsFromMidi(bytes, latest.current.timeline ?? timeline, tempoMultiplier),
              ),
          };
        }
        const notes = await noteCacheRef.current.notes;
        if (latest.current.scoreRef.current !== score) return;
        reply({
          notes,
          durationMs: latest.current.timeline?.durationMs ?? 0,
          playRepeats,
          tempoMultiplier,
        });
      } catch (error) {
        noteCacheRef.current = null;
        reply({ error: error instanceof Error ? error.message : 'Note events are unavailable.' });
      }
    },
    [postPlayerEvent],
  );

  useEffect(() => {
    if (!parentOrigin) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== parentOrigin) return;
      const o = latest.current;
      const command = parsePlayerCommand(event.data, playerId, o.timeline?.durationMs ?? 0);
      if (!command) return;
      const audioCommand = ['play', 'pause', 'toggle', 'stop', 'set-volume'].includes(
        command.command,
      );
      if (audioCommand && !o.audioEnabled) return;
      switch (command.command) {
        case 'play':
          if (!['playing', 'preparing'].includes(o.transportStateRef.current))
            void o.togglePlayPause();
          break;
        case 'pause':
          if (o.transportStateRef.current === 'playing') void o.togglePlayPause();
          break;
        case 'toggle':
          void o.togglePlayPause();
          break;
        case 'stop':
          void o.stopAt(o.startMsRef.current);
          break;
        case 'seek':
          o.seek(command.value as number);
          break;
        case 'set-cursor':
          // Moves the cursor (and follow) without sound and without a `seeked` echo.
          void o.stopAt(
            command.value as number,
            o.transportStateRef.current === 'paused' ? 'paused' : 'idle',
          );
          break;
        case 'set-volume':
          o.setVolume(command.value as number);
          break;
        case 'set-follow':
          o.setFollow(command.value as boolean);
          break;
        case 'set-highlight':
          o.setHighlight(command.value as HighlightMode);
          break;
        case 'get-timeline':
          postPlayerEvent('timeline', {
            ...(command.requestId ? { requestId: command.requestId } : {}),
            ...hostTimeline(o.timeline),
          });
          break;
        case 'get-note-events':
          void replyNoteEvents(command.requestId);
          break;
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [parentOrigin, playerId, postPlayerEvent, replyNoteEvents]);

  return { postPlayerEvent, userSeek };
}
