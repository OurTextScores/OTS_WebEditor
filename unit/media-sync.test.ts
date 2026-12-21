import { describe, expect, it } from 'vitest';
import type { PlaybackTimeline } from '@/lib/webmscore-loader';
import { hostTimeline, seekedDetail } from '@/lib/playback/media-sync';

const timeline: PlaybackTimeline = {
  schemaVersion: 1,
  durationMs: 4_000,
  renderDurationMs: 5_000,
  occurrences: [
    {
      occurrenceIndex: 0,
      measureIndex: 0,
      startMs: 0,
      endMs: 2_000,
      beatsMs: [0, 1_000],
      downbeat: true,
    },
    { occurrenceIndex: 1, measureIndex: 0, startMs: 2_000, endMs: 4_000 },
  ],
};

describe('media sync payloads', () => {
  it('exposes only the played-time occurrences', () => {
    expect(hostTimeline(timeline)).toEqual({
      durationMs: 4_000,
      occurrences: [
        {
          occurrenceIndex: 0,
          measureIndex: 0,
          startMs: 0,
          endMs: 2_000,
          beatsMs: [0, 1_000],
          downbeat: true,
        },
        { occurrenceIndex: 1, measureIndex: 0, startMs: 2_000, endMs: 4_000 },
      ],
    });
    expect(hostTimeline(null)).toEqual({ durationMs: 0, occurrences: [] });
  });

  it('places a seek inside its occurrence, telling repeats apart', () => {
    expect(seekedDetail(timeline, 500, 'score')).toEqual({
      positionMs: 500,
      occurrenceIndex: 0,
      measureIndex: 0,
      measureFraction: 0.25,
      source: 'score',
    });
    expect(seekedDetail(timeline, 3_000, 'controls')).toMatchObject({
      occurrenceIndex: 1,
      measureIndex: 0,
      measureFraction: 0.5,
    });
    expect(seekedDetail(null, 10, 'score')).toMatchObject({
      occurrenceIndex: null,
      measureFraction: null,
    });
  });
});
