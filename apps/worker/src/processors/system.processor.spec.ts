import { createLogger } from '@rentflow/config/logger';
import { SYSTEM_JOBS } from '@rentflow/types';
import { describe, expect, it } from 'vitest';
import { processSystemJob } from './system.processor.js';

const logger = createLogger({ service: 'worker-test', level: 'silent' });

describe('processSystemJob', () => {
  it('completes a heartbeat with a timestamp', async () => {
    const result = await processSystemJob({ id: '1', name: SYSTEM_JOBS.heartbeat }, logger);
    const processedAt = 'processedAt' in result ? result.processedAt : '';
    expect(Number.isNaN(Date.parse(processedAt))).toBe(false);
  });

  it('fails on an unknown job name', async () => {
    await expect(processSystemJob({ id: '2', name: 'send-everything' }, logger)).rejects.toThrow(
      'Unknown system job "send-everything"',
    );
  });
});
