import { expect, test } from './helpers/diagnostic-test';

type HostEvent = { event?: string; detail?: Record<string, unknown> };
type Occurrence = { occurrenceIndex: number; measureIndex: number; startMs: number; endMs: number };
type HostWindow = { send: (command: string, extra?: Record<string, unknown>) => void };
type Note = {
  startMs: number;
  endMs: number;
  pitch: number;
  occurrenceIndex: number;
  measureIndex: number;
};

// A pickup, a repeat with first and second endings, and a tempo change (60 -> 120).
test('note events from the real engine agree with the played-time timeline; audio=off is silent and at written tempo', async ({
  page,
}) => {
  await page.route('**/media-sync-host.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Media sync host</title>
        <iframe id="player" title="Player" style="width:90%;height:500px"></iframe>
        <script>
          window.playerEvents = [];
          window.addEventListener('message', event => {
            if (event.origin !== location.origin) return;
            if (document.getElementById('player')?.contentWindow !== event.source) return;
            window.playerEvents.push(event.data);
          });
          window.send = (command, extra) => document.getElementById('player').contentWindow.postMessage(
            { type: 'ots-player:command', version: 1, playerId: 'sync', command, ...extra }, location.origin);
          const query = new URLSearchParams({ score: '/test_scores/playback_timeline.musicxml', embed: 'player',
            playerId: 'sync', parentOrigin: location.origin, audio: 'off', follow: '0' });
          document.getElementById('player').src = '/?' + query;
        </script>`,
    }),
  );
  // Listening preferences from the editor or another player must not change the host's timeline.
  await page.addInitScript(() => {
    window.localStorage.setItem('ots-playback-tempo', '50');
    window.localStorage.setItem('ots-playback-repeats', '0');
  });
  await page.goto('/media-sync-host.html');
  const frame = page.getByTitle('Player').contentFrame();
  await expect(frame.getByTestId('player-svg').locator('svg')).toBeVisible({ timeout: 90_000 });
  await expect(frame.getByRole('button', { name: 'Play' })).toHaveCount(0);
  await expect(frame.getByTestId('player-seek')).toHaveCount(0);

  const answer = (event: string, requestId: string) =>
    expect
      .poll(
        () =>
          page.evaluate(
            ([name, id]) =>
              (window as unknown as { playerEvents: HostEvent[] }).playerEvents.find(
                (e) => e.event === name && e.detail?.requestId === id,
              )?.detail ?? null,
            [event, requestId] as const,
          ),
        { timeout: 30_000 },
      )
      .not.toBeNull();
  const detail = (event: string, requestId: string) =>
    page.evaluate(
      ([name, id]) =>
        (window as unknown as { playerEvents: HostEvent[] }).playerEvents.find(
          (e) => e.event === name && e.detail?.requestId === id,
        )!.detail!,
      [event, requestId] as const,
    );

  // The timeline arrives with the score; ask until it is non-empty.
  await expect
    .poll(
      async () => {
        const id = `t${Date.now()}`;
        await page.evaluate(
          (requestId) => (window as unknown as HostWindow).send('get-timeline', { requestId }),
          id,
        );
        await answer('timeline', id);
        return ((await detail('timeline', id)).occurrences as Occurrence[]).length;
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  const timelineId = 'timeline-final';
  await page.evaluate(
    (requestId) => (window as unknown as HostWindow).send('get-timeline', { requestId }),
    timelineId,
  );
  await answer('timeline', timelineId);
  const timeline = (await detail('timeline', timelineId)) as {
    durationMs: number;
    occurrences: Occurrence[];
  };

  await page.evaluate(() =>
    (window as unknown as HostWindow).send('get-note-events', { requestId: 'n1' }),
  );
  await answer('note-events', 'n1');
  const notes = (await detail('note-events', 'n1')) as {
    error?: string;
    notes: Note[];
    durationMs: number;
  };
  expect(notes.error).toBeUndefined();

  // Played order: pickup C, D, first ending E, D again, second ending F, then the last measure.
  expect(timeline.occurrences.map((o) => o.measureIndex)).toEqual([0, 1, 2, 1, 3, 4]);
  expect(notes.notes.map((n) => n.pitch).slice(0, 5)).toEqual([60, 62, 64, 62, 65]);
  expect(notes.durationMs).toBe(timeline.durationMs);
  // Written tempo (60 then 120 bpm) with repeats: the stored 50% and repeats-off are not applied.
  expect(timeline.durationMs).toBe(17_000);
  expect(notes).toMatchObject({ playRepeats: true, tempoMultiplier: 1 });
  for (const note of notes.notes) {
    const occurrence = timeline.occurrences[note.occurrenceIndex];
    expect(occurrence.measureIndex).toBe(note.measureIndex);
    expect(note.startMs).toBeGreaterThanOrEqual(occurrence.startMs - 1);
    expect(note.startMs).toBeLessThan(occurrence.endMs);
  }
  // Each measure here starts with a note: MIDI and timeline must agree on where it starts.
  for (const occurrence of timeline.occurrences) {
    const first = notes.notes.find((n) => n.occurrenceIndex === occurrence.occurrenceIndex);
    expect(first, `occurrence ${occurrence.occurrenceIndex}`).toBeDefined();
    expect(Math.abs(first!.startMs - occurrence.startMs)).toBeLessThanOrEqual(1);
  }

  // Audio commands are ignored; set-cursor moves silently with no seeked echo.
  await page.evaluate(() => {
    const send = (window as unknown as HostWindow).send;
    send('play');
    send('set-cursor', { value: 1000 });
  });
  await page.waitForTimeout(500);
  const events = await page.evaluate(() =>
    (window as unknown as { playerEvents: HostEvent[] }).playerEvents.map((e) => ({
      event: e.event,
      state: e.detail?.state,
    })),
  );
  expect(events.some((e) => e.event === 'seeked')).toBe(false);
  expect(events.some((e) => e.event === 'statechange' && e.state === 'playing')).toBe(false);
});
