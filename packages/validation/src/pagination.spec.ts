import { describe, expect, it } from 'vitest';
import { paginationQuerySchema, parseSort, totalPages } from './pagination.js';

describe('paginationQuerySchema', () => {
  it('defaults page and pageSize', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('coerces query-string values', () => {
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toMatchObject({
      page: 3,
      pageSize: 50,
    });
  });

  it.each([{ page: '0' }, { pageSize: '0' }, { pageSize: '101' }, { page: '1.5' }])(
    'rejects %o',
    (query) => {
      expect(paginationQuerySchema.safeParse(query).success).toBe(false);
    },
  );

  it('rejects sort expressions that are not plain field lists', () => {
    expect(paginationQuerySchema.safeParse({ sort: 'name; DROP TABLE users' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ sort: '-createdAt,name' }).success).toBe(true);
  });
});

describe('parseSort', () => {
  it('parses direction and drops fields that are not allowed', () => {
    expect(parseSort('-createdAt,name,passwordHash', ['createdAt', 'name'])).toEqual([
      { field: 'createdAt', direction: 'desc' },
      { field: 'name', direction: 'asc' },
    ]);
  });

  it('returns an empty list when no sort is given', () => {
    expect(parseSort(undefined, ['name'])).toEqual([]);
  });
});

describe('totalPages', () => {
  it.each([
    [0, 20, 0],
    [1, 20, 1],
    [20, 20, 1],
    [21, 20, 2],
  ])('total %i with page size %i gives %i pages', (total, pageSize, expected) => {
    expect(totalPages(total, pageSize)).toBe(expected);
  });
});
