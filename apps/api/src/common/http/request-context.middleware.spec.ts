import { describe, expect, it } from 'vitest';
import { resolveRequestId } from './request-context.middleware.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('resolveRequestId', () => {
  it('keeps a short, plain upstream ID', () => {
    expect(resolveRequestId('edge-7f3a9c21.b4')).toBe('edge-7f3a9c21.b4');
  });

  it.each([
    ['missing', undefined],
    ['too short', 'abc'],
    ['too long', 'a'.repeat(65)],
    ['log injection', 'abcdefgh\n{"level":"error"}'],
    ['markup', '<script>alert(1)</script>'],
    ['repeated header', ['aaaaaaaa', 'bbbbbbbb']],
  ])('replaces an unsafe upstream ID (%s) with a UUID', (_label, incoming) => {
    expect(resolveRequestId(incoming)).toMatch(UUID);
  });
});
