import {
  QueryClient,
  type InvalidateOptions,
  type InvalidateQueryFilters,
  type QueryKey,
} from '@tanstack/react-query';
import { DASHBOARD_SOURCES, queryKeys } from '@/lib/query-keys';

const startsWith = (key: QueryKey, prefix: readonly unknown[]): boolean =>
  prefix.every((part, index) => key[index] === part);

/**
 * The app's query client. The dashboard summarises bookings, rentals, stock,
 * money, maintenance and customer requests in one query, so it is refreshed
 * whenever any of them is: a change only has to name the data it changed.
 */
export class AppQueryClient extends QueryClient {
  override invalidateQueries<TTaggedQueryKey extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<TTaggedQueryKey>,
    options?: InvalidateOptions,
  ): Promise<void> {
    const invalidated = super.invalidateQueries(filters, options);
    const key = filters?.queryKey;
    // No key, or one above the sources, already reaches the dashboard.
    if (!key || !DASHBOARD_SOURCES.some((source) => startsWith(key, source))) return invalidated;
    return Promise.all([
      invalidated,
      super.invalidateQueries({ queryKey: queryKeys.dashboard.all }, options),
    ]).then(() => undefined);
  }
}
