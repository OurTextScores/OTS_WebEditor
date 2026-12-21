import type { PlaybackTimeline } from '../webmscore-loader';
import { occurrenceAtTime } from './timeline';

/**
 * What a host needs to keep the score in step with external media (a video of
 * a performance): where each measure falls in played time, and where a click
 * in the score landed. See docs/EMBED_CONTRACT.md.
 */

export type HostTimeline = {
  durationMs: number;
  occurrences: Array<{
    occurrenceIndex: number;
    measureIndex: number;
    startMs: number;
    endMs: number;
    beatsMs?: number[];
    downbeat?: boolean;
  }>;
};

export function hostTimeline(timeline: PlaybackTimeline | null): HostTimeline {
  return {
    durationMs: timeline?.durationMs ?? 0,
    occurrences: (timeline?.occurrences ?? []).map((o) => ({
      occurrenceIndex: o.occurrenceIndex,
      measureIndex: o.measureIndex,
      startMs: o.startMs,
      endMs: o.endMs,
      ...(o.beatsMs ? { beatsMs: o.beatsMs } : {}),
      ...(typeof o.downbeat === 'boolean' ? { downbeat: o.downbeat } : {}),
    })),
  };
}

export type SeekedDetail = {
  positionMs: number;
  occurrenceIndex: number | null;
  measureIndex: number | null;
  /** How far through the occurrence the position is, 0 <= f < 1. */
  measureFraction: number | null;
  /** What the user clicked: a note or measure in the score, or the position slider. */
  source: 'score' | 'controls';
};

export function seekedDetail(
  timeline: PlaybackTimeline | null,
  positionMs: number,
  source: SeekedDetail['source'],
): SeekedDetail {
  const occurrence = occurrenceAtTime(timeline, positionMs);
  if (!occurrence) {
    return { positionMs, occurrenceIndex: null, measureIndex: null, measureFraction: null, source };
  }
  const span = occurrence.endMs - occurrence.startMs;
  const fraction = span > 0 ? (positionMs - occurrence.startMs) / span : 0;
  return {
    positionMs,
    occurrenceIndex: occurrence.occurrenceIndex,
    measureIndex: occurrence.measureIndex,
    measureFraction: Math.min(Math.max(fraction, 0), 0.999999),
    source,
  };
}
