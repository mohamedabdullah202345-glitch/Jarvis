import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getDeviceActionLabel,
  isAllowedDeviceAction,
  isValidHttpUrl,
  parseDeviceCommandPayload,
  parseDeviceConfirmationRequest,
} from '../lib/devices/types';

describe('device allowlist & labels', () => {
  it('accepts only explicitly allowlisted actions', () => {
    assert.equal(isAllowedDeviceAction('open_link'), true);
    assert.equal(isAllowedDeviceAction('send_link'), true);
    assert.equal(isAllowedDeviceAction('copy_text'), true);
    assert.equal(isAllowedDeviceAction('shell'), false);
    assert.equal(isAllowedDeviceAction('powershell'), false);
    assert.equal(isAllowedDeviceAction('open_app'), false);
    assert.equal(isAllowedDeviceAction(undefined), false);
  });

  it('returns clear labels for supported actions', () => {
    assert.equal(getDeviceActionLabel('open_link'), 'Open link in browser');
    assert.equal(getDeviceActionLabel('send_link'), 'Send and open link in browser');
    assert.equal(getDeviceActionLabel('copy_text'), 'Copy text to clipboard');
  });
});

describe('isValidHttpUrl', () => {
  it('allows http/https and rejects unsafe schemes or credentials', () => {
    assert.ok(isValidHttpUrl('https://example.com'));
    assert.ok(isValidHttpUrl('http://example.com/path'));
    assert.equal(isValidHttpUrl('javascript:alert(1)'), null);
    assert.equal(isValidHttpUrl('file:///etc/passwd'), null);
    assert.equal(isValidHttpUrl('https://user:pass@example.com'), null);
    assert.equal(isValidHttpUrl('not-a-url'), null);
  });
});

describe('parseDeviceConfirmationRequest', () => {
  const validPayload = {
    request_id: 'req-1',
    challenge: 'chal-1',
    fingerprint: 'fp-1',
    room_name: 'room-1',
    participant_identity: 'user-1',
    device: 'laptop',
    action: 'open_link',
    target: 'https://example.com',
    summary: 'Open link on laptop: example.com',
    expires_at: 9999999999,
  };

  it('parses a valid confirmation request', () => {
    const parsed = parseDeviceConfirmationRequest(JSON.stringify(validPayload));
    assert.ok(parsed);
    assert.equal(parsed.action, 'open_link');
    assert.equal(parsed.participant_identity, 'user-1');
  });

  it('rejects malformed, disallowed, or invalid target requests', () => {
    assert.equal(parseDeviceConfirmationRequest('not-json'), null);
    assert.equal(
      parseDeviceConfirmationRequest(JSON.stringify({ ...validPayload, action: 'shell' })),
      null
    );
    assert.equal(
      parseDeviceConfirmationRequest(
        JSON.stringify({ ...validPayload, target: 'javascript:alert(1)' })
      ),
      null
    );
    assert.equal(
      parseDeviceConfirmationRequest(
        JSON.stringify({
          ...validPayload,
          action: 'copy_text',
          target: 'a'.repeat(501),
        })
      ),
      null
    );
  });
});

describe('parseDeviceCommandPayload', () => {
  it('validates allowed commands and rejects unsafe payloads', () => {
    const okLink = parseDeviceCommandPayload(
      JSON.stringify({ device: 'laptop', action: 'open_link', target: 'https://example.com' })
    );
    assert.equal(okLink.ok, true);

    const okCopy = parseDeviceCommandPayload(
      JSON.stringify({ device: 'phone', action: 'copy_text', target: 'Hello world' })
    );
    assert.equal(okCopy.ok, true);

    const badAction = parseDeviceCommandPayload(
      JSON.stringify({ device: 'laptop', action: 'powershell', target: 'Get-Process' })
    );
    assert.equal(badAction.ok, false);

    const badUrl = parseDeviceCommandPayload(
      JSON.stringify({ device: 'laptop', action: 'open_link', target: 'file:///tmp/x' })
    );
    assert.equal(badUrl.ok, false);

    const oversizedCopy = parseDeviceCommandPayload(
      JSON.stringify({ device: 'laptop', action: 'copy_text', target: 'z'.repeat(501) })
    );
    assert.equal(oversizedCopy.ok, false);
  });
});
