/** A page number from the query string; anything unusable means the first page. */
export function parsePage(value: string | null): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** One of the allowed values from the query string, or undefined. */
export function parseChoice<T extends string>(
  value: string | null,
  allowed: readonly T[],
): T | undefined {
  return allowed.find((option) => option === value);
}

/** Builds a URL for the path, leaving out empty parameters and the first page. */
export function withQuery(
  pathname: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue;
    if (key === 'page' && Number(value) <= 1) continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A record id from the query string, or undefined when it is not one. */
export function parseId(value: string | null): string | undefined {
  return value && UUID.test(value) ? value : undefined;
}

/** A single-column sort ("name" or "-name") from the query string, limited to the allowed fields. */
export function parseSortParam(
  value: string | null,
  allowed: readonly string[],
): string | undefined {
  if (!value) return undefined;
  const field = value.startsWith('-') ? value.slice(1) : value;
  return allowed.includes(field) ? value : undefined;
}
