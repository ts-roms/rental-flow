import { describe, expect, it } from 'vitest';
import { dashboardStatsQuerySchema } from './reports.js';

const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : [...new Set(result.error!.issues.map((issue) => issue.path.join('.')))];

describe('dashboard statistics query', () => {
  it('takes a period, with or without the one to compare it with', () => {
    expect(dashboardStatsQuerySchema.parse({ from: '2026-12-01', to: '2026-12-10' })).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
    });
    const both = {
      from: '2026-12-01',
      to: '2026-12-10',
      prevFrom: '2026-11-01',
      prevTo: '2026-11-10',
    };
    expect(dashboardStatsQuerySchema.parse(both)).toEqual(both);
  });

  it('drops anything else, a business included', () => {
    expect(
      dashboardStatsQuerySchema.parse({
        from: '2026-12-01',
        to: '2026-12-10',
        tenantId: '01a2589b-5a14-7598-afdf-e67df8d0a33d',
      }),
    ).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });

  it('refuses periods that are backwards, longer than a year, or not dates', () => {
    expect(
      paths(dashboardStatsQuerySchema.safeParse({ from: '2026-12-10', to: '2026-12-01' })),
    ).toEqual(['to']);
    expect(
      paths(dashboardStatsQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-01' })),
    ).toEqual(['to']);
    expect(
      paths(dashboardStatsQuerySchema.safeParse({ from: '2026-02-30', to: '2026-03-01' })),
    ).toContain('from');
    expect(
      paths(
        dashboardStatsQuerySchema.safeParse({
          from: '2026-12-01',
          to: '2026-12-10',
          prevFrom: '2026-11-10',
          prevTo: '2026-11-01',
        }),
      ),
    ).toEqual(['prevTo']);
  });

  it('wants both ends of the previous period, or neither', () => {
    const period = { from: '2026-12-01', to: '2026-12-10' };
    expect(
      paths(dashboardStatsQuerySchema.safeParse({ ...period, prevFrom: '2026-11-01' })),
    ).toEqual(['prevTo']);
    expect(paths(dashboardStatsQuerySchema.safeParse({ ...period, prevTo: '2026-11-10' }))).toEqual(
      ['prevFrom'],
    );
  });
});
