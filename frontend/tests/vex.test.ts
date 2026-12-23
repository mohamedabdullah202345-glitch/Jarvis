import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { openExternalLinkSafely } from '../lib/devices/types';
import {
  createChessGame,
  getChessSnapshot,
  getLegalDestinations,
  tryMakeChessMove,
} from '../lib/games/chess';
import { getMemoryOperationLabel, parseMemoryConfirmationRequest } from '../lib/memory/types';
import { createResource } from '../lib/resources/store';
import { DEFAULT_VEX_PREFERENCES, sanitizePreferences } from '../lib/vex/preferences';
import {
  isExcludedFile,
  isSupportedTextFile,
  parseProjectRootsEnv,
  resolveWithinRoot,
} from '../lib/workspace/policy';

describe('openExternalLinkSafely', () => {
  it('returns ok when window.open returns a window handle', () => {
    const res = openExternalLinkSafely('https://example.com', 'laptop', () => ({}));
    assert.equal(res.status, 'ok');
    assert.match(res.message, /Opened link on laptop/);
  });

  it('returns error when browser blocks popup (returns null)', () => {
    const res = openExternalLinkSafely('https://example.com', 'laptop', () => null);
    assert.equal(res.status, 'error');
    assert.match(res.message, /blocked/i);
  });
});

describe('memory confirmation parsing', () => {
  const valid = {
    request_id: 'mem-1',
    challenge: 'chal-1',
    fingerprint: 'fp-1',
    operation: 'remember_fact',
    details: { content: 'Prefers concise answers', category: 'preference' },
    expires_at: 9999999999,
  };

  it('parses valid memory confirmation payloads and labels', () => {
    const parsed = parseMemoryConfirmationRequest(JSON.stringify(valid));
    assert.ok(parsed);
    assert.equal(parsed.operation, 'remember_fact');
    assert.match(getMemoryOperationLabel(parsed.operation), /save/i);
    assert.match(getMemoryOperationLabel('update_memory'), /update/i);
    assert.match(getMemoryOperationLabel('forget_memory'), /delete/i);
  });

  it('rejects malformed or unknown memory operations', () => {
    assert.equal(parseMemoryConfirmationRequest('bad-json'), null);
    assert.equal(
      parseMemoryConfirmationRequest(JSON.stringify({ ...valid, operation: 'drop_table' })),
      null
    );
    assert.equal(
      parseMemoryConfirmationRequest(JSON.stringify({ ...valid, details: 'not-an-object' })),
      null
    );
  });
});

describe('sanitizePreferences', () => {
  it('keeps valid preferences and falls back for invalid fields', () => {
    assert.deepEqual(sanitizePreferences(null), DEFAULT_VEX_PREFERENCES);
    const sanitized = sanitizePreferences({
      presenceMode: 'orb',
      vrmModelUrl: ' /models/custom.vrm ',
      visualizerStyle: 'wave',
      visualizerColor: '#2563EB',
    });
    assert.equal(sanitized.presenceMode, 'orb');
    assert.equal(sanitized.vrmModelUrl, '/models/custom.vrm');
    assert.equal(sanitized.visualizerStyle, 'wave');
    assert.equal(sanitized.visualizerColor, '#2563EB');

    const bad = sanitizePreferences({
      presenceMode: 'hologram',
      visualizerStyle: 'fire',
      visualizerColor: 'not-a-hex',
    });
    assert.deepEqual(bad, DEFAULT_VEX_PREFERENCES);
  });
});

describe('workspace read-only policy', () => {
  it('parses roots and enforces exclusion rules', () => {
    assert.deepEqual(parseProjectRootsEnv(''), []);
    assert.equal(isExcludedFile('.env.local'), true);
    assert.equal(isExcludedFile('memory.db'), true);
    assert.equal(isSupportedTextFile('src/agent.py'), true);
    assert.equal(isSupportedTextFile('.env'), false);
    assert.equal(isSupportedTextFile('binary.exe'), false);
  });

  it('blocks path traversal and absolute paths', () => {
    const root = path.join(os.tmpdir(), 'vex-ws-test');
    assert.throws(() => resolveWithinRoot(root, '../secret.txt'), /denied/i);
    assert.throws(() => resolveWithinRoot(root, '/etc/passwd'), /Absolute/i);
    assert.throws(() => resolveWithinRoot(root, 'C:\\Windows\\System32'), /Absolute/i);
    assert.equal(resolveWithinRoot(root, 'src/index.ts'), path.join(root, 'src', 'index.ts'));
  });
});

describe('chess rules wrapper (chess.js)', () => {
  it('validates legal and illegal moves and resets cleanly', () => {
    const game = createChessGame();
    const initial = getChessSnapshot(game);
    assert.equal(initial.status, 'playing');
    assert.equal(initial.turn, 'w');

    const e2Moves = getLegalDestinations(game, 'e2');
    assert.ok(e2Moves.includes('e3') && e2Moves.includes('e4'));
    assert.equal(tryMakeChessMove(game, 'e2', 'e5'), false);
    assert.equal(tryMakeChessMove(game, 'e2', 'e4'), true);
    assert.equal(getChessSnapshot(game).turn, 'b');
  });

  it('detects checkmate (Fools Mate) and stalemate', () => {
    const mateGame = createChessGame();
    assert.equal(tryMakeChessMove(mateGame, 'f2', 'f3'), true);
    assert.equal(tryMakeChessMove(mateGame, 'e7', 'e5'), true);
    assert.equal(tryMakeChessMove(mateGame, 'g2', 'g4'), true);
    assert.equal(tryMakeChessMove(mateGame, 'd8', 'h4'), true);
    const mateSnap = getChessSnapshot(mateGame);
    assert.equal(mateSnap.status, 'checkmate');
    assert.equal(mateSnap.winner, 'Black');

    const stalemateGame = createChessGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    assert.equal(getChessSnapshot(stalemateGame).status, 'stalemate');
  });
});

describe('createResource', () => {
  it('accepts valid links and rejects unsafe URLs or empty titles', () => {
    const ok = createResource('Docs', 'https://docs.livekit.io', 'LiveKit');
    assert.equal(ok.ok, true);

    assert.equal(createResource('   ', 'https://example.com').ok, false);
    assert.equal(createResource('Bad', 'javascript:alert(1)').ok, false);
    assert.equal(createResource('Creds', 'https://u:p@example.com').ok, false);
  });
});
