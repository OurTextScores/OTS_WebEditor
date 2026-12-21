import { parseMidi, type MidiEvent } from 'midi-file';
import type { PlaybackTimeline } from '../webmscore-loader';
import { occurrenceAtTime } from './timeline';

/** One sounding note in played time, for a host that aligns the score to a recording. */
export type PlayerNoteEvent = {
  startMs: number;
  endMs: number;
  /** MIDI pitch, 0..127. */
  pitch: number;
  /** The timeline occurrence (a measure in playback order, repeats unrolled) the note starts in. */
  occurrenceIndex: number;
  measureIndex: number;
};

const GM_PERCUSSION_CHANNEL = 9;
const DEFAULT_TEMPO_US_PER_BEAT = 500_000;

type Timed = { tick: number; order: number; event: MidiEvent };

function absoluteEvents(tracks: MidiEvent[][]): Timed[] {
  const out: Timed[] = [];
  let order = 0;
  for (const track of tracks) {
    let tick = 0;
    for (const event of track) {
      tick += event.deltaTime;
      out.push({ tick, order: order++, event });
    }
  }
  // Stable by tick: within one tick keep file order, so a note-off before a note-on of the same key stays first.
  return out.sort((a, b) => a.tick - b.tick || a.order - b.order);
}

/** Tick -> milliseconds through the file's tempo changes. */
function tickClock(events: Timed[], ticksPerBeat: number) {
  const changes: Array<{ tick: number; ms: number; usPerBeat: number }> = [
    { tick: 0, ms: 0, usPerBeat: DEFAULT_TEMPO_US_PER_BEAT },
  ];
  for (const { tick, event } of events) {
    if (event.type !== 'setTempo') continue;
    const last = changes[changes.length - 1];
    const ms = last.ms + ((tick - last.tick) * last.usPerBeat) / ticksPerBeat / 1000;
    if (tick === last.tick) changes[changes.length - 1] = { tick, ms, usPerBeat: event.microsecondsPerBeat };
    else changes.push({ tick, ms, usPerBeat: event.microsecondsPerBeat });
  }
  return (tick: number) => {
    let i = changes.length - 1;
    while (i > 0 && changes[i].tick > tick) i--;
    const c = changes[i];
    return c.ms + ((tick - c.tick) * c.usPerBeat) / ticksPerBeat / 1000;
  };
}

const round = (ms: number) => Math.round(ms * 10) / 10;

/**
 * Note events from the engine's MIDI export (with repeats expanded, so it is in
 * the same played time as the playback timeline). Percussion (GM channel 10)
 * is left out: it carries no pitch. Each note is tagged with the timeline
 * occurrence it starts in.
 */
export function noteEventsFromMidi(
  bytes: Uint8Array,
  timeline: PlaybackTimeline | null,
  /** The playback tempo multiplier the timeline was made with: MIDI export is at written tempo. */
  tempoMultiplier = 1,
): PlayerNoteEvent[] {
  if (!(tempoMultiplier > 0)) throw new Error('Tempo multiplier must be positive');
  const midi = parseMidi(bytes);
  const ticksPerBeat = midi.header.ticksPerBeat;
  if (!ticksPerBeat) throw new Error('SMPTE-timed MIDI is not supported');
  const events = absoluteEvents(midi.tracks);
  const writtenMs = tickClock(events, ticksPerBeat);
  const toMs = (tick: number) => writtenMs(tick) / tempoMultiplier;

  const open = new Map<string, number[]>();
  const notes: Array<{ startTick: number; endTick: number; pitch: number }> = [];
  for (const { tick, event } of events) {
    if (event.type !== 'noteOn' && event.type !== 'noteOff') continue;
    if (event.channel === GM_PERCUSSION_CHANNEL) continue;
    const key = `${event.channel}:${event.noteNumber}`;
    if (event.type === 'noteOn' && event.velocity > 0) {
      const starts = open.get(key);
      if (starts) starts.push(tick);
      else open.set(key, [tick]);
      continue;
    }
    const start = open.get(key)?.shift();
    if (start !== undefined) notes.push({ startTick: start, endTick: tick, pitch: event.noteNumber });
  }

  return notes
    .map((note) => {
      const startMs = toMs(note.startTick);
      const occurrence = occurrenceAtTime(timeline, startMs);
      return {
        startMs: round(startMs),
        endMs: round(Math.max(toMs(note.endTick), startMs)),
        pitch: note.pitch,
        occurrenceIndex: occurrence?.occurrenceIndex ?? 0,
        measureIndex: occurrence?.measureIndex ?? 0,
      };
    })
    .sort((a, b) => a.startMs - b.startMs || a.pitch - b.pitch);
}
