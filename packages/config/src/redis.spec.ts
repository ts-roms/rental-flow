import { describe, expect, it } from 'vitest';
import { redisConnectionFromUrl } from './redis.js';

describe('redisConnectionFromUrl', () => {
  it('parses host and port', () => {
    expect(redisConnectionFromUrl('redis://localhost:6380')).toEqual({
      host: 'localhost',
      port: 6380,
      maxRetriesPerRequest: null,
    });
  });

  it('defaults the port to 6379', () => {
    expect(redisConnectionFromUrl('redis://cache.internal')).toMatchObject({ port: 6379 });
  });

  it('decodes credentials and reads the database index', () => {
    expect(redisConnectionFromUrl('redis://worker:p%40ss%2Fword@cache:6379/3')).toMatchObject({
      username: 'worker',
      password: 'p@ss/word',
      db: 3,
    });
  });

  it('enables TLS for rediss://', () => {
    expect(redisConnectionFromUrl('rediss://cache:6379')).toMatchObject({ tls: {} });
    expect(redisConnectionFromUrl('redis://cache:6379')).not.toHaveProperty('tls');
  });

  it('rejects other schemes', () => {
    expect(() => redisConnectionFromUrl('http://cache:6379')).toThrow(/redis:\/\//);
  });
});
