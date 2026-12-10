import type { InventoryModel } from '@rentflow/types';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';

/** Roles of the current business. Shared by the team and roles pages so they stay in step. */
export function useRoles() {
  return useQuery({
    queryKey: queryKeys.roles,
    queryFn: ({ signal }) => api.roles.list({ signal }),
  });
}

/** The permission catalogue, which only changes when the application is upgraded. */
export function usePermissions() {
  return useQuery({
    queryKey: queryKeys.permissions,
    queryFn: ({ signal }) => api.permissions.list({ signal }),
    staleTime: 10 * 60_000,
  });
}

/** Branches of the current business. Pass `enabled: false` when the user may not read them. */
export function useBranches({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.branches,
    queryFn: ({ signal }) => api.branches.list({ signal }),
    enabled,
  });
}

/** Every subscription plan, including hidden and inactive ones. Platform administrators only. */
export function usePlatformPlans() {
  return useQuery({
    queryKey: queryKeys.platform.plans,
    queryFn: ({ signal }) => api.platform.plans.list({ signal }),
  });
}

/** Every category of the current business, parents and subcategories alike. */
export function useCategories({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.catalog.categories,
    queryFn: ({ signal }) => api.categories.list({ signal }),
    enabled,
  });
}

/** One category with its own and inherited attribute definitions. */
export function useCategory(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.catalog.category(id ?? ''),
    queryFn: ({ signal }) => api.categories.get(id ?? '', { signal }),
    enabled: Boolean(id),
  });
}

/** One product with its variants, links, and attribute definitions. */
export function useProduct(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.catalog.product(id ?? ''),
    queryFn: ({ signal }) => api.products.get(id ?? '', { signal }),
    enabled: Boolean(id),
  });
}

/** Products for a picker: the first hundred of one inventory model, by name. */
export function useProductOptions(
  inventoryModel: InventoryModel,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const query = { inventoryModel, pageSize: 100, sort: 'name' };
  return useQuery({
    queryKey: queryKeys.catalog.products(query),
    queryFn: ({ signal }) => api.products.list(query, { signal }),
    enabled,
  });
}

/** Products of every kind for a picker: the first hundred, by name. */
export function useAllProductOptions({ enabled = true }: { enabled?: boolean } = {}) {
  const query = { pageSize: 100, sort: 'name' };
  return useQuery({
    queryKey: queryKeys.catalog.products(query),
    queryFn: ({ signal }) => api.products.list(query, { signal }),
    enabled,
  });
}

/** Products that can be booked, for a picker: the first hundred active ones, by name. */
export function useActiveProductOptions({ enabled = true }: { enabled?: boolean } = {}) {
  const query = { status: 'ACTIVE' as const, pageSize: 100, sort: 'name' };
  return useQuery({
    queryKey: queryKeys.catalog.products(query),
    queryFn: ({ signal }) => api.products.list(query, { signal }),
    enabled,
  });
}

/** One customer. Pass `enabled: false` when the user may not read customers. */
export function useCustomer(
  id: string | undefined,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.customers.detail(id ?? ''),
    queryFn: ({ signal }) => api.customers.get(id ?? '', { signal }),
    enabled: enabled && Boolean(id),
  });
}
