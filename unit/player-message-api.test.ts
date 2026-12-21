import { describe, expect, it } from 'vitest';
import {
  parsePlayerCommand,
  resolveAudioEnabled,
  resolveParentOrigin,
  resolvePlayerId,
} from '@/lib/playback/player-message-api';

describe('player message API', () => {
  it('accepts exact web origins and rejects wildcard or URL-shaped variants', () => {
    expect(resolveParentOrigin(null, 'https://scores.example')).toBe('https://scores.example');
    expect(resolveParentOrigin('https://host.example', 'https://scores.example')).toBe(
      'https://host.example',
    );
    expect(resolveParentOrigin('*', 'https://scores.example')).toBeNull();
    expect(resolveParentOrigin('https://host.example/path', 'https://scores.example')).toBeNull();
    expect(resolveParentOrigin('https://user@host.example', 'https://scores.example')).toBeNull();
    expect(resolveParentOrigin('javascript:alert(1)', 'https://scores.example')).toBeNull();
  });

  it('bounds player identifiers and falls back for invalid input', () => {
    expect(resolvePlayerId('score-player_1', 'generated')).toBe('score-player_1');
    expect(resolvePlayerId('not allowed', 'generated')).toBe('generated');
    expect(resolvePlayerId('x'.repeat(65), 'generated')).toBe('generated');
  });

  it('rejects malformed envelopes and validates every command value', () => {
    const base = { type: 'ots-player:command', version: 1, playerId: 'p1' };
    for (const value of [null, [], {}, 'play'])
      expect(parsePlayerCommand(value, 'p1', 2_000)).toBeNull();
    for (const command of ['play', 'pause', 'toggle', 'stop']) {
      expect(parsePlayerCommand({ ...base, command }, 'p1', 2_000)?.command).toBe(command);
      expect(parsePlayerCommand({ ...base, command, value: false }, 'p1', 2_000)).toBeNull();
    }
    for (const value of [-1, 2_001, Number.NaN, Infinity, '500', null]) {
      expect(parsePlayerCommand({ ...base, command: 'seek', value }, 'p1', 2_000)).toBeNull();
    }
    for (const value of [0, 2_000])
      expect(parsePlayerCommand({ ...base, command: 'seek', value }, 'p1', 2_000)).not.toBeNull();
    for (const value of [-1, 1.1, Number.NaN, '0.5'])
      expect(parsePlayerCommand({ ...base, command: 'set-volume', value }, 'p1', 2_000)).toBeNull();
    for (const value of [0, 1])
      expect(
        parsePlayerCommand({ ...base, command: 'set-volume', value }, 'p1', 2_000),
      ).not.toBeNull();
    expect(
      parsePlayerCommand({ ...base, command: 'set-follow', value: 'true' }, 'p1', 2_000),
    ).toBeNull();
    expect(parsePlayerCommand({ ...base, command: 'unknown' }, 'p1', 2_000)).toBeNull();
  });

  it('validates command version, target and value ranges', () => {
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'seek',
          value: 4_000,
        },
        'p1',
        10_000,
      ),
    ).toMatchObject({ command: 'seek', value: 4_000 });
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'seek',
          value: 10_001,
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 2,
          playerId: 'p1',
          command: 'play',
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'other',
          command: 'play',
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-volume',
          value: 1.1,
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-follow',
          value: false,
        },
        'p1',
        10_000,
      ),
    ).toMatchObject({ command: 'set-follow', value: false });
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-highlight',
          value: 'note',
        },
        'p1',
        10_000,
      ),
    ).toMatchObject({ command: 'set-highlight', value: 'note' });
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-highlight',
          value: 'measure',
        },
        'p1',
        10_000,
      ),
    ).toMatchObject({ command: 'set-highlight', value: 'measure' });
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-highlight',
          value: 'chord',
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
    expect(
      parsePlayerCommand(
        {
          type: 'ots-player:command',
          version: 1,
          playerId: 'p1',
          command: 'set-highlight',
        },
        'p1',
        10_000,
      ),
    ).toBeNull();
  });
});

describe('player message API: host sync queries', () => {
  const base = { type: 'ots-player:command', version: 1, playerId: 'p1' };

  it('accepts timeline and note-event queries with an optional bounded request id', () => {
    for (const command of ['get-timeline', 'get-note-events']) {
      expect(parsePlayerCommand({ ...base, command }, 'p1', 2_000)).toMatchObject({ command });
      expect(
        parsePlayerCommand({ ...base, command, requestId: 'req-1.a:b_c' }, 'p1', 2_000),
      ).toMatchObject({ command, requestId: 'req-1.a:b_c' });
      for (const requestId of ['', 'has space', 'x'.repeat(65), 7, null])
        expect(parsePlayerCommand({ ...base, command, requestId }, 'p1', 2_000)).toBeNull();
      expect(parsePlayerCommand({ ...base, command, value: 1 }, 'p1', 2_000)).toBeNull();
    }
  });

  it('validates set-cursor like seek', () => {
    expect(
      parsePlayerCommand({ ...base, command: 'set-cursor', value: 1_500 }, 'p1', 2_000),
    ).toMatchObject({ command: 'set-cursor', value: 1_500 });
    for (const value of [-1, 2_001, Number.NaN, '5', undefined])
      expect(parsePlayerCommand({ ...base, command: 'set-cursor', value }, 'p1', 2_000)).toBeNull();
  });

  it('turns audio off only for the exact value off', () => {
    expect(resolveAudioEnabled('off')).toBe(false);
    expect(resolveAudioEnabled(null)).toBe(true);
    expect(resolveAudioEnabled('on')).toBe(true);
    expect(resolveAudioEnabled('OFF')).toBe(true);
  });
});
