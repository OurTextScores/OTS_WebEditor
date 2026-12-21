import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { writeMidi } from 'midi-file';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  search: new URLSearchParams(),
  loadScoreFromUrl: vi.fn(),
  transport: {
    state: 'idle',
    stateRef: { current: 'idle' },
    positionMs: 0,
    positionRef: { current: 0 },
    renderWindowIdle: true,
    fallbackMode: false,
    togglePlayPause: vi.fn(),
    stopAt: vi.fn(),
    seek: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(async () => {}),
    prefetchSoundFont: vi.fn(async () => null),
  },
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => mocks.search }));
vi.mock('@/lib/score-loader', () => ({
  loadScoreFromUrl: mocks.loadScoreFromUrl,
  requestScoreLayoutProgress: vi.fn(),
}));
vi.mock('@/lib/playback/use-score-transport', () => ({
  useScoreTransport: () => mocks.transport,
}));
vi.mock('@/lib/editor-analytics', () => ({ trackEditorAnalyticsEvent: vi.fn() }));

import EmbeddedScorePlayer from '@/components/score-player/EmbeddedScorePlayer';
import { resetVolumePreferenceForTests } from '@/lib/playback/volume-preference';

const timeline = {
  schemaVersion: 1 as const,
  durationMs: 2_000,
  renderDurationMs: 2_000,
  occurrences: [
    { occurrenceIndex: 0, measureIndex: 0, startMs: 0, endMs: 1_000 },
    { occurrenceIndex: 1, measureIndex: 1, startMs: 1_000, endMs: 2_000 },
  ],
};

// One quarter note (500 ms at the default 120 bpm) in each measure.
const midiBytes = Uint8Array.from(
  writeMidi({
    header: { format: 0, numTracks: 1, ticksPerBeat: 480 },
    tracks: [
      [
        { deltaTime: 0, type: 'noteOn', channel: 0, noteNumber: 60, velocity: 80 },
        { deltaTime: 480, type: 'noteOff', channel: 0, noteNumber: 60, velocity: 0 },
        { deltaTime: 480, type: 'noteOn', channel: 0, noteNumber: 62, velocity: 80 },
        { deltaTime: 480, type: 'noteOff', channel: 0, noteNumber: 62, velocity: 0 },
        { deltaTime: 0, type: 'endOfTrack' },
      ],
    ],
  }),
);

const makeScore = () => ({
  destroy: vi.fn(),
  metadata: vi.fn(async () => ({ title: 'Test score', duration: 2 })),
  npages: vi.fn(async () => 1),
  measurePositions: vi.fn(async () => ({
    elements: [{ id: 0, x: 0, y: 0, sx: 100, sy: 40, page: 0 }],
    events: [],
    pageSize: { width: 100, height: 40 },
  })),
  playbackTimeline: vi.fn(async () => timeline),
  saveSvg: vi.fn(async () => '<svg></svg>'),
  saveMidi: vi.fn(async () => midiBytes),
  playbackOptions: vi.fn(async () => ({ tempoMultiplier: 1, playRepeats: true, revision: 3 })),
});

describe('EmbeddedScorePlayer host sync', () => {
  let host: HTMLIFrameElement;
  let hostWindow: Window;
  let posted: ReturnType<typeof vi.fn>;
  let score: ReturnType<typeof makeScore>;

  const send = (command: string, extra: Record<string, unknown> = {}) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'ots-player:command', version: 1, playerId: 'sync', command, ...extra },
        origin: window.location.origin,
        source: hostWindow,
      }),
    );
  const events = (name: string) =>
    posted.mock.calls.map(([message]) => message).filter((message) => message.event === name);

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    resetVolumePreferenceForTests();
    mocks.transport.stateRef.current = 'idle';
    // The player posts to window.parent; stand a same-origin frame in for the host page.
    host = document.createElement('iframe');
    document.body.appendChild(host);
    hostWindow = host.contentWindow as Window;
    posted = vi.fn();
    hostWindow.postMessage = posted as unknown as Window['postMessage'];
    vi.spyOn(window, 'parent', 'get').mockReturnValue(hostWindow as Window & typeof globalThis);
    score = makeScore();
    mocks.loadScoreFromUrl.mockResolvedValue({ loadedScore: score, progressivePaging: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    host.remove();
  });

  const renderPlayer = async (params: Record<string, string> = {}) => {
    mocks.search = new URLSearchParams({
      score: '/score.musicxml',
      follow: '0',
      playerId: 'sync',
      parentOrigin: window.location.origin,
      ...params,
    });
    render(<EmbeddedScorePlayer />);
    await screen.findByTestId('player-svg');
    await waitFor(() => expect(score.playbackTimeline).toHaveBeenCalled());
  };

  it('answers timeline queries with the request id', async () => {
    await renderPlayer();
    await waitFor(() => {
      send('get-timeline', { requestId: 't1' });
      expect(events('timeline').at(-1)?.detail.occurrences).toHaveLength(2);
    });
    expect(events('timeline').at(-1)).toMatchObject({
      type: 'ots-player:event',
      playerId: 'sync',
      detail: { requestId: 't1', durationMs: 2_000 },
    });
  });

  it('answers note-event queries from the engine MIDI, once per options revision', async () => {
    await renderPlayer();
    send('get-note-events', { requestId: 'n1' });
    await waitFor(() => expect(events('note-events')).toHaveLength(1));
    expect(events('note-events')[0].detail).toEqual({
      requestId: 'n1',
      notes: [
        { startMs: 0, endMs: 500, pitch: 60, occurrenceIndex: 0, measureIndex: 0 },
        { startMs: 1_000, endMs: 1_500, pitch: 62, occurrenceIndex: 1, measureIndex: 1 },
      ],
      durationMs: 2_000,
      playRepeats: true,
      tempoMultiplier: 1,
    });
    expect(score.saveMidi).toHaveBeenCalledWith(true, false);
    send('get-note-events');
    await waitFor(() => expect(events('note-events')).toHaveLength(2));
    expect(score.saveMidi).toHaveBeenCalledOnce();
  });

  it('reports note-event failures as an error detail', async () => {
    score.saveMidi.mockRejectedValueOnce(new Error('export failed'));
    await renderPlayer();
    send('get-note-events', { requestId: 'n2' });
    await waitFor(() => expect(events('note-events')).toHaveLength(1));
    expect(events('note-events')[0].detail).toEqual({ requestId: 'n2', error: 'export failed' });
  });

  it('moves the cursor silently on set-cursor', async () => {
    await renderPlayer();
    send('set-cursor', { value: 1_250 });
    expect(mocks.transport.stopAt).toHaveBeenCalledWith(1_250, 'idle');
    expect(mocks.transport.seek).not.toHaveBeenCalled();
    expect(events('seeked')).toHaveLength(0);
  });

  it('reports seeks the listener makes with the slider', async () => {
    await renderPlayer();
    const slider = screen.getByRole('slider', { name: /position|seek/i });
    slider.focus();
    fireEvent.change(slider, { target: { value: '1500' } });
    fireEvent.pointerUp(slider);
    fireEvent.keyUp(slider, { key: 'ArrowRight' });
    await waitFor(() => expect(events('seeked').length).toBeGreaterThan(0));
    expect(events('seeked').at(-1)?.detail).toMatchObject({
      positionMs: 1_500,
      occurrenceIndex: 1,
      measureIndex: 1,
      measureFraction: 0.5,
      source: 'controls',
    });
  });

  it('with audio=off hides the transport and ignores audio commands', async () => {
    await renderPlayer({ audio: 'off' });
    expect(screen.queryByRole('button', { name: /^play$/i })).toBeNull();
    expect(screen.queryByRole('slider', { name: /volume/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Metronome' })).toBeNull();
    expect(mocks.transport.prefetchSoundFont).not.toHaveBeenCalled();
    send('play');
    send('toggle');
    send('set-volume', { value: 0.5 });
    expect(mocks.transport.togglePlayPause).not.toHaveBeenCalled();
    send('set-cursor', { value: 500 });
    expect(mocks.transport.stopAt).toHaveBeenCalledWith(500, 'idle');
  });
});
