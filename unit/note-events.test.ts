import { writeMidi, type MidiData } from 'midi-file';
import { describe, expect, it } from 'vitest';
import type { PlaybackTimeline } from '@/lib/webmscore-loader';
import { noteEventsFromMidi } from '@/lib/playback/note-events';

// 480 ticks per beat; 120 bpm (500 ms a beat) then 60 bpm from tick 960.
const timeline: PlaybackTimeline = {
  schemaVersion: 1,
  durationMs: 4_000,
  renderDurationMs: 4_000,
  occurrences: [
    { occurrenceIndex: 0, measureIndex: 0, startMs: 0, endMs: 1_000 },
    { occurrenceIndex: 1, measureIndex: 0, startMs: 1_000, endMs: 2_000 },
    { occurrenceIndex: 2, measureIndex: 1, startMs: 2_000, endMs: 4_000 },
  ],
};

function midi(): Uint8Array {
  const data: MidiData = {
    header: { format: 1, numTracks: 2, ticksPerBeat: 480 },
    tracks: [
      [
        { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 500_000 },
        { deltaTime: 960, type: 'setTempo', microsecondsPerBeat: 1_000_000 },
        { deltaTime: 0, type: 'endOfTrack' },
      ],
      [
        { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 80 },
        { deltaTime: 0, type: 'noteOn', channel: 9, noteNumber: 36, velocity: 80 },
        { deltaTime: 480, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 },
        { deltaTime: 0, type: 'noteOff', channel: 9, noteNumber: 36, velocity: 0 },
        // Same key twice in a row: note-on with velocity 0 ends the first.
        { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 64, velocity: 80 },
        { deltaTime: 480, type: 'noteOn', channel: 0, noteNumber: 64, velocity: 0 },
        { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 64, velocity: 80 },
        { deltaTime: 480, type: 'noteOff', channel: 0, noteNumber: 64, velocity: 0 },
        { deltaTime: 0, type: 'endOfTrack' },
      ],
    ],
  };
  return Uint8Array.from(writeMidi(data));
}

describe('note events from engine MIDI', () => {
  it('converts ticks through tempo changes and tags timeline occurrences', () => {
    expect(noteEventsFromMidi(midi(), timeline)).toEqual([
      { startMs: 0, endMs: 500, pitch: 60, occurrenceIndex: 0, measureIndex: 0 },
      { startMs: 500, endMs: 1_000, pitch: 64, occurrenceIndex: 0, measureIndex: 0 },
      { startMs: 1_000, endMs: 2_000, pitch: 64, occurrenceIndex: 1, measureIndex: 0 },
    ]);
  });

  it('scales written time by the playback tempo multiplier', () => {
    const notes = noteEventsFromMidi(midi(), timeline, 2);
    expect(notes.map((n) => [n.startMs, n.endMs])).toEqual([
      [0, 250],
      [250, 500],
      [500, 1_000],
    ]);
    expect(() => noteEventsFromMidi(midi(), timeline, 0)).toThrow();
  });

  it('works without a timeline', () => {
    expect(noteEventsFromMidi(midi(), null)[2]).toMatchObject({ occurrenceIndex: 0 });
  });
});
