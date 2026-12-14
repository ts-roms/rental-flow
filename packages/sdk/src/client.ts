import type {
  AddOnInfo,
  AiChatReply,
  AiTranscript,
  AiConversationDetail,
  AiConversationSummary,
  AiMessageInfo,
  AiRecommendationInfo,
  AiStatus,
  AnalyticsReport,
  ApiSuccess,
  AuditLogEntry,
  AuthContext,
  AvailabilityInfo,
  BillingCycleResult,
  BillingOverview,
  BusinessTypeAllowance,
  BusinessTypeInfo,
  BlackoutInfo,
  BlockInfo,
  BookingDetail,
  BookingSummary,
  BookingsReport,
  BranchInfo,
  BusinessProfile,
  SignInRules,
  CustomerInfo,
  CustomersReport,
  DashboardMetrics,
  DaySlots,
  DiscountCodeInfo,
  EffectiveRentalRules,
  FinancialReport,
  HolidayInfo,
  InventoryDashboard,
  InventoryReport,
  InvitationInfo,
  InvitationPreview,
  InvoiceInfo,
  LivenessReport,
  MaintenanceReport,
  MemberInfo,
  PaginationMeta,
  PermissionInfo,
  PlanInfo,
  PricingNotice,
  PlatformDashboard,
  PlatformSettings,
  DeploymentMode,
  LicenceStatus,
  PlatformTenantDetail,
  PlatformTenantSummary,
  PricingRuleInfo,
  QuoteInfo,
  RateInfo,
  ReadinessReport,
  RentalRuleSetInfo,
  RentalsReport,
  RoleInfo,
  SessionInfo,
  TimelineInfo,
} from '@rentflow/types';
import {
  apiErrorBodySchema,
  type AcceptInvitationInput,
  type AdminSubscriptionInput,
  type AiChatInput,
  type AiTranscribeInput,
  type AiFeedbackBody,
  type AiRecommendationResolveInput,
  type AuditQuery,
  type BranchInput,
  type ChangePasswordInput,
  type ChangePlanInput,
  ExtraCategoriesInput,
  type CreateHolidayInput,
  type CreateInvitationInput,
  type CreateRoleInput,
  type ForgotPasswordInput,
  type LoginInput,
  type PlanInput,
  type PlatformAuditQuery,
  type PlatformInvoiceQuery,
  type PlatformSettingsInput,
  type PlatformTenantQuery,
  type RecordPaymentInput,
  type RegisterInput,
  type ReportExportQuery,
  type ReportQuery,
  type ResetPasswordInput,
  type InstallLicenceInput,
  type SuspendTenantInput,
  type UpdateBranchStatusInput,
  type UpdateBusinessProfileInput,
  type SignInRulesInput,
  type UpdateMemberBranchesInput,
  type UpdateMemberRolesInput,
  type UpdateMemberStatusInput,
  type UpdateProfileInput,
  type UpdateRoleInput,
  type UpdateRolePermissionsInput,
  type VoidInvoiceInput,
} from '@rentflow/validation';
import type {
  AssetDetail,
  AssetInfo,
  BalanceInfo,
  CategoryDetail,
  CategoryInfo,
  CategoryTemplateInfo,
  ImportResult,
  MovementInfo,
  ProductDetail,
  ProductSummary,
  ResourceDetail,
  ResourceInfo,
} from '@rentflow/types';
import type {
  AssetConditionInput,
  AssetQuery,
  AssetRetireInput,
  AssetStatusInput,
  AssetTransferInput,
  BalanceQuery,
  CatalogStatusInput,
  CategoryFromTemplateInput,
  CategoryInput,
  CreateAssetInput,
  CreateAttributeInput,
  CreateResourceInput,
  CsvImportInput,
  MovementQuery,
  ProductInput,
  ProductLinksInput,
  ProductQuery,
  ProductStatusInput,
  ResourceQuery,
  ResourceScheduleInput,
  ResourceStatusInput,
  StockAdjustInput,
  StockAvailabilityInput,
  StockReceiveInput,
  StockTransferInput,
  StockWriteOffInput,
  UpdateAssetInput,
  UpdateAttributeInput,
  UpdateResourceInput,
  VariantInput,
  AvailabilityQuery,
  BlockBody,
  BookingCreateBody,
  BookingDecisionBody,
  BookingQuery,
  BookingRescheduleBody,
  CustomerBody,
  CustomerQuery,
  TimelineQueryInput,
  AddOnBody,
  AddOnQuery,
  BlackoutBody,
  DiscountCodeBody,
  PricingRuleBody,
  PricingRuleQuery,
  ProductRatesBody,
  QuoteBody,
  RentalRuleSetBody,
} from '@rentflow/validation';
import type {
  CheckOutReadiness,
  ContractFieldKey,
  ContractInfo,
  ContractTemplateInfo,
  CustomerDocumentInfo,
  DocumentDownloadInfo,
  DocumentInfo,
  DownloadLink,
  RentalDetail,
  RentalSummary,
  ReturnPreview,
  UploadTicket,
} from '@rentflow/types';
import type {
  ChargeWaiveBody,
  CheckInBody,
  CheckOutBody,
  ContractAcknowledgeBody,
  ContractIssueBody,
  ContractTemplateBody,
  CustomerDocumentBody,
  RentalChargeBody,
  RentalExtendBody,
  RentalQuery,
  UploadRequestBody,
} from '@rentflow/validation';
import type {
  BookingFinance,
  DashboardStats,
  FinanceSummary,
  LedgerEntryInfo,
  OutstandingRow,
  PaymentConfig,
  PaymentInfo,
  ReceiptInfo,
  RefundInfo,
  TrialBalance,
} from '@rentflow/types';
import type {
  DashboardStatsQueryInput,
  DepositDeductBody,
  FinanceSummaryQuery,
  LedgerQuery,
  OutstandingQuery,
  PaymentCreateBody,
  PaymentQuery,
  PaymentVerifyBody,
  RefundCreateBody,
  RefundQuery,
} from '@rentflow/validation';
import type {
  CustomerRequestInfo,
  DownloadLink as PortalDownloadLink,
  PortalBookingDetail,
  PortalBookingSummary,
  PortalCheckout,
  PortalDashboard,
  PortalProfile,
  PortalRequest,
  PortalSession,
  StoreAvailability,
  StoreCalendar,
  StoreDaySlots,
  StoreImageInfo,
  StoreImageTicket,
  StoreInfo,
  StoreProductCard,
  StoreProductDetail,
  StoreQuote,
  StorefrontSettings,
  TenantDomainInfo,
} from '@rentflow/types';
import type {
  CustomerJoinInput,
  CustomerRegisterInput,
  CustomerRequestAnswerInput,
  CustomerRequestQuery,
  OnlineBookingBody,
  PortalAddressBody,
  PortalBookingQuery,
  PortalProfileInput,
  PortalRequestBody,
  StoreAvailabilityQuery,
  StoreCalendarQuery,
  StoreImageUpdateInput,
  StoreImageUploadBody,
  StoreProductQuery,
  StoreQuoteBody,
  StoreSlotsQuery,
  StorefrontSettingsBody,
} from '@rentflow/validation';
import { ApiError } from './errors.js';

/**
 * A key for one attempt at moving money. Make one when the person opens the
 * form and send the same one on every retry of that attempt, so a request
 * that is sent twice takes or returns the money once.
 */
export const newIdempotencyKey = (): string => globalThis.crypto.randomUUID();
const keyed = (idempotencyKey: string) => ({ 'Idempotency-Key': idempotencyKey });

export interface ApiClientOptions {
  /** API origin, for example http://localhost:4100 */
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  /**
   * Called when the session can no longer be refreshed, so the app can send the
   * user to sign in. `code` says why when the API said, for example
   * SIGNED_IN_ELSEWHERE or IDLE_TIMEOUT.
   */
  onSessionExpired?: (code?: string) => void;
}

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface InternalOptions extends RequestOptions {
  /** Set for the auth endpoints themselves, which must never trigger a refresh. */
  skipRefresh?: boolean;
}

import type {
  DownloadLink as MaintenanceDownloadLink,
  InboxNotification,
  InboxSummary,
  MaintenanceOverview,
  MaintenancePhotoTicket,
  MaintenanceRequestInfo,
  MaintenanceScheduleInfo,
  MyNotificationPreference,
  NotificationDelivery,
  NotificationDeliveryDetail,
  NotificationPreview,
  NotificationSettings,
  UnitMaintenanceHistory,
  WorkOrderDetail,
  WorkOrderSummary,
} from '@rentflow/types';
import type {
  CustomerNotificationChoiceInput,
  MaintenanceCostInput,
  MaintenancePhotoInput,
  MaintenanceRequestBody,
  MaintenanceRequestCloseInput,
  MaintenanceRequestQuery,
  MaintenanceScheduleBody,
  MaintenanceScheduleUpdateInput,
  NotificationDeliveryQuery,
  NotificationSwitchesInput,
  NotificationTarget,
  NotificationTemplateInput,
  ReminderSettingsInput,
  WorkOrderBody,
  WorkOrderCancelInput,
  WorkOrderCompleteInput,
  WorkOrderUpdateInput,
} from '@rentflow/validation';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
type Signal = Pick<RequestOptions, 'signal'>;

export interface Paginated<T> {
  items: T[];
  pagination: PaginationMeta;
}

const V1 = '/api/v1';

export function createApiClient(options: ApiClientOptions) {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  // Held in memory only. It is useless without the session cookie, and the
  // cookie is unreadable by scripts.
  let csrfToken: string | undefined;
  /** Resolves to true, or to the error code the refresh was refused with (undefined if none). */
  let refreshInFlight: Promise<true | string | undefined> | undefined;

  async function send<T>(
    method: HttpMethod,
    path: string,
    init: InternalOptions,
  ): Promise<ApiSuccess<T>> {
    const url = new URL(baseUrl + path);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await fetchImpl(url, {
        method,
        credentials: 'include',
        signal: init.signal,
        headers: {
          Accept: 'application/json',
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(method !== 'GET' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          ...init.headers,
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') throw cause;
      throw new ApiError(0, 'NETWORK_ERROR', 'The API could not be reached.');
    }

    if (response.status === 204) return { data: undefined as T };

    const payload: unknown = await response.json().catch(() => undefined);

    if (!response.ok) {
      const parsed = apiErrorBodySchema.safeParse(payload);
      if (parsed.success) {
        const { code, message, details, requestId } = parsed.data.error;
        throw new ApiError(response.status, code, message, details ?? [], requestId);
      }
      throw new ApiError(
        response.status,
        'UNEXPECTED_RESPONSE',
        `Request failed with status ${response.status}.`,
      );
    }

    if (typeof payload !== 'object' || payload === null || !('data' in payload)) {
      throw new ApiError(
        response.status,
        'UNEXPECTED_RESPONSE',
        'The API returned a malformed body.',
      );
    }
    return payload as ApiSuccess<T>;
  }

  /** Exchanges the refresh cookie for a new session. Concurrent callers share one attempt. */
  function refreshSession(): Promise<true | string | undefined> {
    refreshInFlight ??= send<AuthContext>('POST', `${V1}/auth/refresh`, { skipRefresh: true })
      .then((result): true => {
        csrfToken = result.data.csrfToken;
        return true;
      })
      .catch((error: unknown) => (error instanceof ApiError ? error.code : undefined))
      .finally(() => {
        refreshInFlight = undefined;
      });
    return refreshInFlight;
  }

  async function request<T>(
    method: HttpMethod,
    path: string,
    init: InternalOptions = {},
  ): Promise<ApiSuccess<T>> {
    try {
      return await send<T>(method, path, init);
    } catch (error) {
      const expired = error instanceof ApiError && error.status === 401 && !init.skipRefresh;
      if (!expired) throw error;
      const refreshed = await refreshSession();
      if (refreshed === true) return send<T>(method, path, init);
      csrfToken = undefined;
      options.onSessionExpired?.(refreshed);
      throw error;
    }
  }

  async function data<T>(method: HttpMethod, path: string, init?: InternalOptions): Promise<T> {
    return (await request<T>(method, path, init)).data;
  }

  async function page<T>(path: string, init?: InternalOptions): Promise<Paginated<T>> {
    const result = await request<T[]>('GET', path, init);
    const pagination = (result.meta as { pagination?: PaginationMeta } | undefined)?.pagination;
    if (!pagination) {
      throw new ApiError(200, 'UNEXPECTED_RESPONSE', 'The API returned no pagination.');
    }
    return { items: result.data, pagination };
  }

  /** Calls an endpoint that returns the session, and remembers its CSRF token. */
  async function session(
    method: HttpMethod,
    path: string,
    init: InternalOptions = {},
  ): Promise<AuthContext> {
    const context = await data<AuthContext>(method, path, init);
    csrfToken = context.csrfToken;
    return context;
  }

  const auth = `${V1}/auth`;

  return {
    request,

    health: {
      live: (init?: Signal) => data<LivenessReport>('GET', '/health/live', init),
      ready: (init?: Signal) => data<ReadinessReport>('GET', '/health/ready', init),
    },

    auth: {
      register: (body: RegisterInput) =>
        session('POST', `${auth}/register`, { body, skipRefresh: true }),
      login: (body: LoginInput) => session('POST', `${auth}/login`, { body, skipRefresh: true }),
      /** The current session. Rejects with status 401 when nobody is signed in. */
      me: (init?: Signal) => session('GET', `${auth}/me`, init),
      /** Changes the signed-in person's own name. Resolves to the updated session. */
      updateProfile: (body: UpdateProfileInput) => session('PATCH', `${auth}/me`, { body }),
      /**
       * Tells the API the person is using the app, which restarts the business's
       * idle time-out. Call it for real use only (typing, clicking), never on a timer.
       */
      activity: () => data<void>('POST', `${auth}/activity`),
      logout: async () => {
        await data<void>('POST', `${auth}/logout`, { skipRefresh: true });
        csrfToken = undefined;
      },
      switchTenant: (tenantId: string) =>
        session('POST', `${auth}/switch-tenant`, { body: { tenantId } }),
      verifyEmail: (token: string) =>
        data<void>('POST', `${auth}/verify-email`, { body: { token }, skipRefresh: true }),
      resendVerification: () => data<void>('POST', `${auth}/resend-verification`),
      forgotPassword: (body: ForgotPasswordInput) =>
        data<void>('POST', `${auth}/forgot-password`, { body, skipRefresh: true }),
      resetPassword: (body: ResetPasswordInput) =>
        data<void>('POST', `${auth}/reset-password`, { body, skipRefresh: true }),
      changePassword: (body: ChangePasswordInput) =>
        data<void>('POST', `${auth}/change-password`, { body }),
      sessions: {
        list: (init?: Signal) => data<SessionInfo[]>('GET', `${auth}/sessions`, init),
        revoke: (id: string) => data<void>('DELETE', `${auth}/sessions/${id}`),
        /** Signs out every other device. Returns how many sessions were ended. */
        revokeOthers: () => data<{ revoked: number }>('DELETE', `${auth}/sessions`),
      },
      invitationPreview: (token: string, init?: Signal) =>
        data<InvitationPreview>('GET', `${auth}/invitations/${token}`, {
          ...init,
          skipRefresh: true,
        }),
      acceptInvitation: (body: AcceptInvitationInput) =>
        session('POST', `${auth}/invitations/accept`, { body, skipRefresh: true }),
    },

    members: {
      list: (init?: Signal) => data<MemberInfo[]>('GET', `${V1}/members`, init),
      updateRoles: (id: string, body: UpdateMemberRolesInput) =>
        data<MemberInfo>('PUT', `${V1}/members/${id}/roles`, { body }),
      updateStatus: (id: string, body: UpdateMemberStatusInput) =>
        data<MemberInfo>('PATCH', `${V1}/members/${id}/status`, { body }),
      updateBranches: (id: string, body: UpdateMemberBranchesInput) =>
        data<MemberInfo>('PUT', `${V1}/members/${id}/branches`, { body }),
      remove: (id: string) => data<void>('DELETE', `${V1}/members/${id}`),
    },

    invitations: {
      list: (init?: Signal) => data<InvitationInfo[]>('GET', `${V1}/invitations`, init),
      create: (body: CreateInvitationInput) =>
        data<InvitationInfo>('POST', `${V1}/invitations`, { body }),
      revoke: (id: string) => data<void>('DELETE', `${V1}/invitations/${id}`),
    },

    roles: {
      list: (init?: Signal) => data<RoleInfo[]>('GET', `${V1}/roles`, init),
      create: (body: CreateRoleInput) => data<RoleInfo>('POST', `${V1}/roles`, { body }),
      update: (id: string, body: UpdateRoleInput) =>
        data<RoleInfo>('PUT', `${V1}/roles/${id}`, { body }),
      remove: (id: string) => data<void>('DELETE', `${V1}/roles/${id}`),
      /** Changes what a built-in role may do. */
      updatePermissions: (id: string, body: UpdateRolePermissionsInput) =>
        data<RoleInfo>('PUT', `${V1}/roles/${id}/permissions`, { body }),
      /** Puts a built-in role back to its default permissions. */
      resetPermissions: (id: string) => data<RoleInfo>('POST', `${V1}/roles/${id}/reset`),
    },

    permissions: {
      list: (init?: Signal) => data<PermissionInfo[]>('GET', `${V1}/permissions`, init),
    },

    audit: {
      list: (query: Partial<AuditQuery> = {}, init?: Signal) =>
        page<AuditLogEntry>(`${V1}/audit-logs`, { ...init, query }),
    },

    business: {
      get: (init?: Signal) => data<BusinessProfile>('GET', `${V1}/business`, init),
      update: (body: UpdateBusinessProfileInput) =>
        data<BusinessProfile>('PUT', `${V1}/business`, { body }),
      signInRules: {
        get: (init?: Signal) => data<SignInRules>('GET', `${V1}/business/sign-in-rules`, init),
        update: (body: SignInRulesInput) =>
          data<SignInRules>('PUT', `${V1}/business/sign-in-rules`, { body }),
      },
      holidays: {
        list: (init?: Signal) => data<HolidayInfo[]>('GET', `${V1}/business/holidays`, init),
        create: (body: CreateHolidayInput) =>
          data<HolidayInfo>('POST', `${V1}/business/holidays`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/business/holidays/${id}`),
      },
    },

    branches: {
      list: (init?: Signal) => data<BranchInfo[]>('GET', `${V1}/branches`, init),
      create: (body: BranchInput) => data<BranchInfo>('POST', `${V1}/branches`, { body }),
      update: (id: string, body: BranchInput) =>
        data<BranchInfo>('PUT', `${V1}/branches/${id}`, { body }),
      updateStatus: (id: string, body: UpdateBranchStatusInput) =>
        data<BranchInfo>('PATCH', `${V1}/branches/${id}/status`, { body }),
      /** Makes this the default branch; the previous default stops being one. */
      makeDefault: (id: string) => data<BranchInfo>('POST', `${V1}/branches/${id}/default`),
    },

    /** Hosted service or self-hosted installation. Needs no session. */
    deployment: (init?: Signal) => data<{ mode: DeploymentMode }>('GET', `${V1}/deployment`, init),

    /** The kinds of rental business the sign-up form offers. Needs no session. */
    businessTypes: (init?: Signal) =>
      data<BusinessTypeInfo[]>('GET', `${V1}/public/business-types`, init),

    /** The plans offered to new businesses. Needs no session. */
    publicPlans: (init?: Signal) => data<PlanInfo[]>('GET', `${V1}/public/plans`, init),
    /** Whether the plan prices shown are demo prices. Needs no session. */
    pricingNotice: (init?: Signal) => data<PricingNotice>('GET', `${V1}/public/plans/notice`, init),

    billing: {
      overview: (init?: Signal) => data<BillingOverview>('GET', `${V1}/billing`, init),
      /** Plans a business can choose for itself. */
      plans: (init?: Signal) => data<PlanInfo[]>('GET', `${V1}/billing/plans`, init),
      invoices: (init?: Signal) => data<InvoiceInfo[]>('GET', `${V1}/billing/invoices`, init),
      /**
       * An upgrade applies now and issues an invoice. A downgrade waits for the
       * end of the current period.
       */
      changePlan: (body: ChangePlanInput) =>
        data<BillingOverview>('POST', `${V1}/billing/change-plan`, { body }),
      /** Sets how many extra main categories are paid for; adding may issue an invoice. */
      setExtraCategories: (body: ExtraCategoriesInput) =>
        data<BillingOverview>('POST', `${V1}/billing/extra-categories`, { body }),
      /** Drops a downgrade that has not taken effect yet. */
      cancelPendingChange: () =>
        data<BillingOverview>('POST', `${V1}/billing/cancel-pending-change`),
      /** Stops renewal; the business keeps working until the period ends. */
      cancel: () => data<BillingOverview>('POST', `${V1}/billing/cancel`),
      resume: () => data<BillingOverview>('POST', `${V1}/billing/resume`),
    },

    categories: {
      list: (init?: Signal) => data<CategoryInfo[]>('GET', `${V1}/categories`, init),
      /** Ready-made categories that can be added in one step. */
      templates: (init?: Signal) =>
        data<CategoryTemplateInfo[]>('GET', `${V1}/categories/templates`, init),
      /** Main categories in use, how many are allowed, and what one more costs. */
      businessTypeAllowance: (init?: Signal) =>
        data<BusinessTypeAllowance>('GET', `${V1}/categories/business-type-allowance`, init),
      get: (id: string, init?: Signal) =>
        data<CategoryDetail>('GET', `${V1}/categories/${id}`, init),
      create: (body: CategoryInput) => data<CategoryDetail>('POST', `${V1}/categories`, { body }),
      createFromTemplate: (body: CategoryFromTemplateInput) =>
        data<CategoryDetail>('POST', `${V1}/categories/from-template`, { body }),
      update: (id: string, body: CategoryInput) =>
        data<CategoryDetail>('PUT', `${V1}/categories/${id}`, { body }),
      updateStatus: (id: string, body: CatalogStatusInput) =>
        data<CategoryDetail>('PATCH', `${V1}/categories/${id}/status`, { body }),
      /** Only a category with no products and no subcategories can be deleted. */
      remove: (id: string) => data<void>('DELETE', `${V1}/categories/${id}`),
      attributes: {
        create: (categoryId: string, body: CreateAttributeInput) =>
          data<CategoryDetail>('POST', `${V1}/categories/${categoryId}/attributes`, { body }),
        update: (categoryId: string, attributeId: string, body: UpdateAttributeInput) =>
          data<CategoryDetail>('PUT', `${V1}/categories/${categoryId}/attributes/${attributeId}`, {
            body,
          }),
        remove: (categoryId: string, attributeId: string) =>
          data<CategoryDetail>(
            'DELETE',
            `${V1}/categories/${categoryId}/attributes/${attributeId}`,
          ),
      },
    },

    products: {
      list: (query: Partial<ProductQuery> = {}, init?: Signal) =>
        page<ProductSummary>(`${V1}/products`, { ...init, query }),
      get: (id: string, init?: Signal) => data<ProductDetail>('GET', `${V1}/products/${id}`, init),
      create: (body: ProductInput) => data<ProductDetail>('POST', `${V1}/products`, { body }),
      update: (id: string, body: ProductInput) =>
        data<ProductDetail>('PUT', `${V1}/products/${id}`, { body }),
      updateStatus: (id: string, body: ProductStatusInput) =>
        data<ProductDetail>('PATCH', `${V1}/products/${id}/status`, { body }),
      /** Only a product with no stock, assets, or resources can be deleted. */
      remove: (id: string) => data<void>('DELETE', `${V1}/products/${id}`),
      variants: {
        create: (productId: string, body: VariantInput) =>
          data<ProductDetail>('POST', `${V1}/products/${productId}/variants`, { body }),
        update: (productId: string, variantId: string, body: VariantInput) =>
          data<ProductDetail>('PUT', `${V1}/products/${productId}/variants/${variantId}`, {
            body,
          }),
        remove: (productId: string, variantId: string) =>
          data<ProductDetail>('DELETE', `${V1}/products/${productId}/variants/${variantId}`),
      },
      /** Replaces the product's bundle components, accessories, and add-ons. */
      setLinks: (productId: string, body: ProductLinksInput) =>
        data<ProductDetail>('PUT', `${V1}/products/${productId}/links`, { body }),
      exportCsv: (init?: Signal) =>
        data<{ filename: string; csv: string }>('GET', `${V1}/products/export`, init),
      importCsv: (body: CsvImportInput) =>
        data<ImportResult>('POST', `${V1}/products/import`, { body }),
    },

    assets: {
      list: (query: Partial<AssetQuery> = {}, init?: Signal) =>
        page<AssetInfo>(`${V1}/assets`, { ...init, query }),
      get: (id: string, init?: Signal) => data<AssetDetail>('GET', `${V1}/assets/${id}`, init),
      create: (body: CreateAssetInput) => data<AssetDetail>('POST', `${V1}/assets`, { body }),
      update: (id: string, body: UpdateAssetInput) =>
        data<AssetDetail>('PUT', `${V1}/assets/${id}`, { body }),
      setStatus: (id: string, body: AssetStatusInput) =>
        data<AssetDetail>('POST', `${V1}/assets/${id}/status`, { body }),
      recordCondition: (id: string, body: AssetConditionInput) =>
        data<AssetDetail>('POST', `${V1}/assets/${id}/condition`, { body }),
      transfer: (id: string, body: AssetTransferInput) =>
        data<AssetDetail>('POST', `${V1}/assets/${id}/transfer`, { body }),
      /** Final: a retired asset cannot be brought back. */
      retire: (id: string, body: AssetRetireInput) =>
        data<AssetDetail>('POST', `${V1}/assets/${id}/retire`, { body }),
      exportCsv: (init?: Signal) =>
        data<{ filename: string; csv: string }>('GET', `${V1}/assets/export`, init),
      importCsv: (body: CsvImportInput) =>
        data<ImportResult>('POST', `${V1}/assets/import`, { body }),
    },

    inventory: {
      dashboard: (query: { months?: number } = {}, init?: Signal) =>
        data<InventoryDashboard>('GET', `${V1}/inventory/dashboard`, { ...init, query }),
      balances: (query: Partial<BalanceQuery> = {}, init?: Signal) =>
        page<BalanceInfo>(`${V1}/inventory/balances`, { ...init, query }),
      movements: (query: Partial<MovementQuery> = {}, init?: Signal) =>
        page<MovementInfo>(`${V1}/inventory/movements`, { ...init, query }),
      receive: (body: StockReceiveInput) =>
        data<BalanceInfo>('POST', `${V1}/inventory/receive`, { body }),
      adjust: (body: StockAdjustInput) =>
        data<BalanceInfo>('POST', `${V1}/inventory/adjust`, { body }),
      writeOff: (body: StockWriteOffInput) =>
        data<BalanceInfo>('POST', `${V1}/inventory/write-off`, { body }),
      /** Returns the balance of the branch the stock left. */
      transfer: (body: StockTransferInput) =>
        data<BalanceInfo>('POST', `${V1}/inventory/transfer`, { body }),
      setAvailability: (body: StockAvailabilityInput) =>
        data<BalanceInfo>('POST', `${V1}/inventory/availability`, { body }),
    },

    resources: {
      list: (query: Partial<ResourceQuery> = {}, init?: Signal) =>
        page<ResourceInfo>(`${V1}/resources`, { ...init, query }),
      get: (id: string, init?: Signal) =>
        data<ResourceDetail>('GET', `${V1}/resources/${id}`, init),
      create: (body: CreateResourceInput) =>
        data<ResourceDetail>('POST', `${V1}/resources`, { body }),
      update: (id: string, body: UpdateResourceInput) =>
        data<ResourceDetail>('PUT', `${V1}/resources/${id}`, { body }),
      updateStatus: (id: string, body: ResourceStatusInput) =>
        data<ResourceDetail>('PATCH', `${V1}/resources/${id}/status`, { body }),
      setSchedule: (id: string, body: ResourceScheduleInput) =>
        data<ResourceDetail>('PUT', `${V1}/resources/${id}/schedule`, { body }),
      remove: (id: string) => data<void>('DELETE', `${V1}/resources/${id}`),
    },

    /** Rates, pricing rules, add-ons, discount codes, and price quotes. */
    pricing: {
      rates: (productId: string, init?: Signal) =>
        data<RateInfo[]>('GET', `${V1}/products/${productId}/rates`, init),
      replaceRates: (productId: string, body: ProductRatesBody) =>
        data<RateInfo[]>('PUT', `${V1}/products/${productId}/rates`, { body }),
      rules: {
        list: (query: PricingRuleQuery = {}, init?: Signal) =>
          data<PricingRuleInfo[]>('GET', `${V1}/pricing-rules`, { ...init, query }),
        create: (body: PricingRuleBody) =>
          data<PricingRuleInfo>('POST', `${V1}/pricing-rules`, { body }),
        update: (id: string, body: PricingRuleBody) =>
          data<PricingRuleInfo>('PUT', `${V1}/pricing-rules/${id}`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/pricing-rules/${id}`),
      },
      addOns: {
        list: (query: AddOnQuery = {}, init?: Signal) =>
          data<AddOnInfo[]>('GET', `${V1}/add-ons`, { ...init, query }),
        create: (body: AddOnBody) => data<AddOnInfo>('POST', `${V1}/add-ons`, { body }),
        update: (id: string, body: AddOnBody) =>
          data<AddOnInfo>('PUT', `${V1}/add-ons/${id}`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/add-ons/${id}`),
      },
      discountCodes: {
        list: (init?: Signal) => data<DiscountCodeInfo[]>('GET', `${V1}/discount-codes`, init),
        create: (body: DiscountCodeBody) =>
          data<DiscountCodeInfo>('POST', `${V1}/discount-codes`, { body }),
        update: (id: string, body: DiscountCodeBody) =>
          data<DiscountCodeInfo>('PUT', `${V1}/discount-codes/${id}`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/discount-codes/${id}`),
      },
      quote: (body: QuoteBody, init?: Signal) =>
        data<QuoteInfo>('POST', `${V1}/quotes`, { ...init, body }),
    },

    /** When and how things can be rented. */
    rentalRules: {
      list: (init?: Signal) => data<RentalRuleSetInfo[]>('GET', `${V1}/rental-rules`, init),
      effective: (productId: string, init?: Signal) =>
        data<EffectiveRentalRules>('GET', `${V1}/rental-rules/effective`, {
          ...init,
          query: { productId },
        }),
      save: (body: RentalRuleSetBody) =>
        data<RentalRuleSetInfo>('PUT', `${V1}/rental-rules`, { body }),
      remove: (id: string) => data<void>('DELETE', `${V1}/rental-rules/${id}`),
      blackouts: {
        list: (init?: Signal) => data<BlackoutInfo[]>('GET', `${V1}/blackout-dates`, init),
        create: (body: BlackoutBody) =>
          data<BlackoutInfo>('POST', `${V1}/blackout-dates`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/blackout-dates/${id}`),
      },
    },

    customers: {
      list: (query: Partial<CustomerQuery> = {}, init?: Signal) =>
        page<CustomerInfo>(`${V1}/customers`, { ...init, query }),
      get: (id: string, init?: Signal) => data<CustomerInfo>('GET', `${V1}/customers/${id}`, init),
      create: (body: CustomerBody) => data<CustomerInfo>('POST', `${V1}/customers`, { body }),
      update: (id: string, body: CustomerBody) =>
        data<CustomerInfo>('PUT', `${V1}/customers/${id}`, { body }),
      remove: (id: string) => data<void>('DELETE', `${V1}/customers/${id}`),
    },

    bookings: {
      /** Give `from` and `to` for a calendar window; results then come oldest first. */
      list: (query: Partial<BookingQuery> = {}, init?: Signal) =>
        page<BookingSummary>(`${V1}/bookings`, { ...init, query }),
      get: (id: string, init?: Signal) => data<BookingDetail>('GET', `${V1}/bookings/${id}`, init),
      create: (body: BookingCreateBody) => data<BookingDetail>('POST', `${V1}/bookings`, { body }),
      confirm: (id: string, body: BookingDecisionBody = {}) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/confirm`, { body }),
      reject: (id: string, body: BookingDecisionBody = {}) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/reject`, { body }),
      cancel: (id: string, body: BookingDecisionBody = {}) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/cancel`, { body }),
      noShow: (id: string, body: BookingDecisionBody = {}) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/no-show`, { body }),
      reschedule: (id: string, body: BookingRescheduleBody) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/reschedule`, { body }),
      addNote: (id: string, body: { body: string }) =>
        data<BookingDetail>('POST', `${V1}/bookings/${id}/notes`, { body }),
    },

    availability: {
      check: (query: Omit<AvailabilityQuery, 'quantity'> & { quantity?: number }, init?: Signal) =>
        data<AvailabilityInfo>('GET', `${V1}/availability`, { ...init, query }),
      slots: (query: { productId: string; branchId: string; date: string }, init?: Signal) =>
        data<DaySlots>('GET', `${V1}/availability/slots`, { ...init, query }),
      timeline: (query: TimelineQueryInput, init?: Signal) =>
        data<TimelineInfo>('GET', `${V1}/availability/timeline`, { ...init, query }),
      blocks: {
        list: (query: { branchId?: string; after?: string } = {}, init?: Signal) =>
          data<BlockInfo[]>('GET', `${V1}/availability/blocks`, { ...init, query }),
        create: (body: BlockBody) => data<BlockInfo>('POST', `${V1}/availability/blocks`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/availability/blocks/${id}`),
      },
    },

    documents: {
      /** Files of one booking. */
      list: (query: { bookingId: string; kind?: string }, init?: Signal) =>
        data<DocumentInfo[]>('GET', `${V1}/documents`, { ...init, query }),
      /** Reserves the file. Send the bytes to `upload.url`, then call `complete`. */
      requestUpload: (body: UploadRequestBody) =>
        data<UploadTicket>('POST', `${V1}/documents/uploads`, { body }),
      complete: (id: string) => data<DocumentInfo>('POST', `${V1}/documents/${id}/complete`),
      /** A link that opens the file for a short time. Each call is recorded. */
      download: (id: string) => data<DownloadLink>('GET', `${V1}/documents/${id}/download`),
      downloads: (id: string, init?: Signal) =>
        data<DocumentDownloadInfo[]>('GET', `${V1}/documents/${id}/downloads`, init),
      remove: (id: string) => data<void>('DELETE', `${V1}/documents/${id}`),
    },

    customerDocuments: {
      list: (customerId: string, init?: Signal) =>
        data<CustomerDocumentInfo[]>('GET', `${V1}/customers/${customerId}/documents`, init),
      add: (customerId: string, body: CustomerDocumentBody) =>
        data<CustomerDocumentInfo[]>('POST', `${V1}/customers/${customerId}/documents`, { body }),
      verify: (customerId: string, id: string) =>
        data<CustomerDocumentInfo[]>(
          'POST',
          `${V1}/customers/${customerId}/documents/${id}/verify`,
        ),
      unverify: (customerId: string, id: string) =>
        data<CustomerDocumentInfo[]>(
          'DELETE',
          `${V1}/customers/${customerId}/documents/${id}/verify`,
        ),
      remove: (customerId: string, id: string) =>
        data<void>('DELETE', `${V1}/customers/${customerId}/documents/${id}`),
    },

    contracts: {
      forBooking: (bookingId: string, init?: Signal) =>
        data<ContractInfo[]>('GET', `${V1}/bookings/${bookingId}/contracts`, init),
      issue: (bookingId: string, body: ContractIssueBody = {}) =>
        data<ContractInfo>('POST', `${V1}/bookings/${bookingId}/contracts`, { body }),
      /** Records that the customer accepted. This is not an electronic signature. */
      acknowledge: (id: string, body: ContractAcknowledgeBody) =>
        data<ContractInfo>('POST', `${V1}/contracts/${id}/acknowledge`, { body }),
      templates: {
        list: (init?: Signal) =>
          data<ContractTemplateInfo[]>('GET', `${V1}/contract-templates`, init),
        fields: (init?: Signal) =>
          data<{ key: ContractFieldKey; label: string }[]>(
            'GET',
            `${V1}/contract-templates/fields`,
            init,
          ),
        save: (body: ContractTemplateBody) =>
          data<ContractTemplateInfo>('PUT', `${V1}/contract-templates`, { body }),
      },
    },

    rentals: {
      list: (
        query: Partial<Omit<RentalQuery, 'overdue'>> & { overdue?: boolean } = {},
        init?: Signal,
      ) => page<RentalSummary>(`${V1}/rentals`, { ...init, query }),
      get: (id: string, init?: Signal) => data<RentalDetail>('GET', `${V1}/rentals/${id}`, init),
      /** Whether a booking can be handed over, and what is in the way. */
      readiness: (bookingId: string, init?: Signal) =>
        data<CheckOutReadiness>('GET', `${V1}/bookings/${bookingId}/check-out`, init),
      checkOut: (body: CheckOutBody) => data<RentalDetail>('POST', `${V1}/rentals`, { body }),
      extend: (id: string, body: RentalExtendBody) =>
        data<RentalDetail>('POST', `${V1}/rentals/${id}/extend`, { body }),
      returnPreview: (id: string, query: { returnedAt?: string } = {}, init?: Signal) =>
        data<ReturnPreview>('GET', `${V1}/rentals/${id}/return-preview`, { ...init, query }),
      checkIn: (id: string, body: CheckInBody) =>
        data<RentalDetail>('POST', `${V1}/rentals/${id}/check-in`, { body }),
      addCharge: (id: string, body: RentalChargeBody) =>
        data<RentalDetail>('POST', `${V1}/rentals/${id}/charges`, { body }),
      waiveCharge: (id: string, chargeId: string, body: ChargeWaiveBody) =>
        data<RentalDetail>('POST', `${V1}/rentals/${id}/charges/${chargeId}/waive`, { body }),
    },

    payments: {
      list: (query: Partial<PaymentQuery> = {}, init?: Signal) =>
        page<PaymentInfo>(`${V1}/payments`, { ...init, query }),
      get: (id: string, init?: Signal) => data<PaymentInfo>('GET', `${V1}/payments/${id}`, init),
      /** Which ways of paying this deployment offers. */
      config: (init?: Signal) => data<PaymentConfig>('GET', `${V1}/payments/config`, init),
      /** What a booking owes, what has been paid, and its deposit. */
      forBooking: (bookingId: string, init?: Signal) =>
        data<BookingFinance>('GET', `${V1}/bookings/${bookingId}/finance`, init),
      record: (body: PaymentCreateBody, idempotencyKey: string) =>
        data<PaymentInfo>('POST', `${V1}/payments`, { body, headers: keyed(idempotencyKey) }),
      verify: (id: string, body: PaymentVerifyBody = {}) =>
        data<PaymentInfo>('POST', `${V1}/payments/${id}/verify`, { body }),
      reject: (id: string, body: { reason: string }) =>
        data<PaymentInfo>('POST', `${V1}/payments/${id}/reject`, { body }),
      /** Issues the receipt the first time; returns the same one afterwards. */
      receipt: (id: string) => data<ReceiptInfo>('POST', `${V1}/payments/${id}/receipt`),
      deductDeposit: (bookingId: string, body: DepositDeductBody, idempotencyKey: string) =>
        data<BookingFinance>('POST', `${V1}/bookings/${bookingId}/deposit/deduct`, {
          body,
          headers: keyed(idempotencyKey),
        }),
    },

    refunds: {
      list: (query: Partial<RefundQuery> = {}, init?: Signal) =>
        page<RefundInfo>(`${V1}/refunds`, { ...init, query }),
      create: (body: RefundCreateBody, idempotencyKey: string) =>
        data<RefundInfo>('POST', `${V1}/refunds`, { body, headers: keyed(idempotencyKey) }),
    },

    finance: {
      summary: (query: FinanceSummaryQuery, init?: Signal) =>
        data<FinanceSummary>('GET', `${V1}/finance/summary`, { ...init, query }),
      outstanding: (query: Partial<OutstandingQuery> = {}, init?: Signal) =>
        page<OutstandingRow>(`${V1}/finance/outstanding`, { ...init, query }),
      ledger: (query: Partial<LedgerQuery> = {}, init?: Signal) =>
        page<LedgerEntryInfo>(`${V1}/finance/ledger`, { ...init, query }),
      trialBalance: (query: { from?: string; to?: string } = {}, init?: Signal) =>
        data<TrialBalance>('GET', `${V1}/finance/trial-balance`, { ...init, query }),
    },

    /** What a business sets up for its public site. */
    storefront: {
      settings: (init?: Signal) =>
        data<StorefrontSettings>('GET', `${V1}/storefront/settings`, init),
      updateSettings: (body: StorefrontSettingsBody) =>
        data<StorefrontSettings>('PUT', `${V1}/storefront/settings`, { body }),
      images: {
        forProduct: (productId: string, init?: Signal) =>
          data<StoreImageInfo[]>('GET', `${V1}/storefront/images`, {
            ...init,
            query: { productId },
          }),
        /** Reserves a place and returns the link to PUT the file to. Call `complete` afterwards. */
        requestUpload: (body: StoreImageUploadBody) =>
          data<StoreImageTicket>('POST', `${V1}/storefront/images`, { body }),
        complete: (id: string) =>
          data<StoreImageInfo>('POST', `${V1}/storefront/images/${id}/complete`),
        update: (id: string, body: StoreImageUpdateInput) =>
          data<StoreImageInfo>('PUT', `${V1}/storefront/images/${id}`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/storefront/images/${id}`),
      },
      domains: {
        list: (init?: Signal) => data<TenantDomainInfo[]>('GET', `${V1}/storefront/domains`, init),
        add: (body: { domain: string }) =>
          data<TenantDomainInfo>('POST', `${V1}/storefront/domains`, { body }),
        verify: (id: string) =>
          data<TenantDomainInfo>('POST', `${V1}/storefront/domains/${id}/verify`),
        remove: (id: string) => data<void>('DELETE', `${V1}/storefront/domains/${id}`),
      },
    },

    /** What customers asked for through the portal, for staff. */
    customerRequests: {
      list: (query: Partial<CustomerRequestQuery> = {}, init?: Signal) =>
        page<CustomerRequestInfo>(`${V1}/customer-requests`, { ...init, query }),
      openCount: (init?: Signal) =>
        data<{ open: number }>('GET', `${V1}/customer-requests/open-count`, init),
      answer: (id: string, body: CustomerRequestAnswerInput) =>
        data<CustomerRequestInfo>('POST', `${V1}/customer-requests/${id}/answer`, { body }),
    },

    maintenance: {
      overview: (init?: Signal) =>
        data<MaintenanceOverview>('GET', `${V1}/maintenance/overview`, init),
      history: (unit: { assetId: string } | { resourceId: string }, init?: Signal) =>
        data<UnitMaintenanceHistory>('GET', `${V1}/maintenance/history`, { ...init, query: unit }),
      requests: {
        list: (query: Partial<MaintenanceRequestQuery> = {}, init?: Signal) =>
          page<MaintenanceRequestInfo>(`${V1}/maintenance/requests`, { ...init, query }),
        get: (id: string, init?: Signal) =>
          data<MaintenanceRequestInfo>('GET', `${V1}/maintenance/requests/${id}`, init),
        create: (body: MaintenanceRequestBody) =>
          data<MaintenanceRequestInfo>('POST', `${V1}/maintenance/requests`, { body }),
        close: (id: string, body: MaintenanceRequestCloseInput) =>
          data<MaintenanceRequestInfo>('POST', `${V1}/maintenance/requests/${id}/close`, { body }),
      },
      workOrders: {
        list: (
          query: {
            page?: number;
            pageSize?: number;
            q?: string;
            status?: WorkOrderSummary['status'];
            open?: boolean;
            type?: WorkOrderSummary['type'];
            branchId?: string;
            assetId?: string;
            resourceId?: string;
            mine?: boolean;
          } = {},
          init?: Signal,
        ) => page<WorkOrderSummary>(`${V1}/maintenance/work-orders`, { ...init, query }),
        get: (id: string, init?: Signal) =>
          data<WorkOrderDetail>('GET', `${V1}/maintenance/work-orders/${id}`, init),
        create: (body: WorkOrderBody) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/work-orders`, { body }),
        update: (id: string, body: WorkOrderUpdateInput) =>
          data<WorkOrderDetail>('PATCH', `${V1}/maintenance/work-orders/${id}`, { body }),
        start: (id: string) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/work-orders/${id}/start`),
        complete: (id: string, body: WorkOrderCompleteInput) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/work-orders/${id}/complete`, { body }),
        cancel: (id: string, body: WorkOrderCancelInput) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/work-orders/${id}/cancel`, { body }),
        addCost: (id: string, body: MaintenanceCostInput) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/work-orders/${id}/costs`, { body }),
        removeCost: (id: string, costId: string) =>
          data<WorkOrderDetail>('DELETE', `${V1}/maintenance/work-orders/${id}/costs/${costId}`),
        photos: {
          requestUpload: (id: string, body: MaintenancePhotoInput) =>
            data<MaintenancePhotoTicket>('POST', `${V1}/maintenance/work-orders/${id}/photos`, {
              body,
            }),
          complete: (id: string, photoId: string) =>
            data<WorkOrderDetail>(
              'POST',
              `${V1}/maintenance/work-orders/${id}/photos/${photoId}/complete`,
            ),
          view: (id: string, photoId: string) =>
            data<MaintenanceDownloadLink>(
              'POST',
              `${V1}/maintenance/work-orders/${id}/photos/${photoId}/view`,
            ),
          remove: (id: string, photoId: string) =>
            data<WorkOrderDetail>(
              'DELETE',
              `${V1}/maintenance/work-orders/${id}/photos/${photoId}`,
            ),
        },
      },
      schedules: {
        list: (
          query: { assetId?: string; resourceId?: string; active?: boolean } = {},
          init?: Signal,
        ) =>
          data<MaintenanceScheduleInfo[]>('GET', `${V1}/maintenance/schedules`, { ...init, query }),
        create: (body: MaintenanceScheduleBody) =>
          data<MaintenanceScheduleInfo>('POST', `${V1}/maintenance/schedules`, { body }),
        update: (id: string, body: MaintenanceScheduleUpdateInput) =>
          data<MaintenanceScheduleInfo>('PATCH', `${V1}/maintenance/schedules/${id}`, { body }),
        remove: (id: string) => data<void>('DELETE', `${V1}/maintenance/schedules/${id}`),
        raise: (id: string) =>
          data<WorkOrderDetail>('POST', `${V1}/maintenance/schedules/${id}/raise`),
      },
    },

    reports: {
      /**
       * Every dashboard figure in one answer. Sections the caller's roles cannot
       * read are left out of the result.
       */
      dashboard: (query: DashboardStatsQueryInput, init?: Signal) =>
        data<DashboardStats>('GET', `${V1}/reports/dashboard`, { ...init, query }),
      /** Today at a glance. Each block is null without access to its records. */
      metrics: (init?: Signal) =>
        data<DashboardMetrics>('GET', `${V1}/reports/dashboard/metrics`, init),
      bookings: (query: ReportQuery, init?: Signal) =>
        data<BookingsReport>('GET', `${V1}/reports/bookings`, { ...init, query }),
      rentals: (query: ReportQuery, init?: Signal) =>
        data<RentalsReport>('GET', `${V1}/reports/rentals`, { ...init, query }),
      inventory: (query: ReportQuery, init?: Signal) =>
        data<InventoryReport>('GET', `${V1}/reports/inventory`, { ...init, query }),
      maintenance: (query: ReportQuery, init?: Signal) =>
        data<MaintenanceReport>('GET', `${V1}/reports/maintenance`, { ...init, query }),
      customers: (query: ReportQuery, init?: Signal) =>
        data<CustomersReport>('GET', `${V1}/reports/customers`, { ...init, query }),
      financial: (query: ReportQuery, init?: Signal) =>
        data<FinancialReport>('GET', `${V1}/reports/financial`, { ...init, query }),
      /** Needs a plan with advanced reports. */
      analytics: (query: ReportQuery, init?: Signal) =>
        data<AnalyticsReport>('GET', `${V1}/reports/analytics`, { ...init, query }),
      /** Where the browser downloads a report table as a CSV file. */
      exportUrl: (query: ReportExportQuery): string => {
        const url = new URL(`${baseUrl}${V1}/reports/export`);
        for (const [key, value] of Object.entries(query)) {
          if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
        }
        return url.toString();
      },
    },
    /** The assistant. Needs a plan that includes it and the `ai.use` permission. */
    ai: {
      status: (init?: Signal) => data<AiStatus>('GET', `${V1}/ai/status`, init),
      chat: (body: AiChatInput) => data<AiChatReply>('POST', `${V1}/ai/chat`, { body }),
      transcribe: (body: AiTranscribeInput) =>
        data<AiTranscript>('POST', `${V1}/ai/transcribe`, { body }),
      conversations: {
        list: (query: { page?: number; pageSize?: number } = {}, init?: Signal) =>
          page<AiConversationSummary>(`${V1}/ai/conversations`, { ...init, query }),
        get: (id: string, init?: Signal) =>
          data<AiConversationDetail>('GET', `${V1}/ai/conversations/${id}`, init),
        remove: (id: string) => data<void>('DELETE', `${V1}/ai/conversations/${id}`),
      },
      feedback: (messageId: string, body: AiFeedbackBody) =>
        data<AiMessageInfo>('POST', `${V1}/ai/messages/${messageId}/feedback`, { body }),
      recommendations: {
        list: (query: { status?: 'OPEN' | 'DISMISSED' | 'DONE' } = {}, init?: Signal) =>
          data<AiRecommendationInfo[]>('GET', `${V1}/ai/recommendations`, { ...init, query }),
        refresh: () => data<AiRecommendationInfo[]>('POST', `${V1}/ai/recommendations/refresh`),
        resolve: (id: string, body: AiRecommendationResolveInput) =>
          data<AiRecommendationInfo>('POST', `${V1}/ai/recommendations/${id}/resolve`, { body }),
      },
    },
    notifications: {
      /** The signed-in person's own in-app messages. */
      inbox: {
        list: (query: { page?: number; pageSize?: number; unread?: boolean } = {}, init?: Signal) =>
          page<InboxNotification>(`${V1}/notifications/inbox`, { ...init, query }),
        summary: (init?: Signal) =>
          data<InboxSummary>('GET', `${V1}/notifications/inbox/summary`, init),
        read: (id: string) => data<InboxSummary>('POST', `${V1}/notifications/inbox/${id}/read`),
        readAll: () => data<InboxSummary>('POST', `${V1}/notifications/inbox/read-all`),
      },
      myPreferences: (init?: Signal) =>
        data<MyNotificationPreference[]>('GET', `${V1}/notifications/my-preferences`, init),
      setMyPreferences: (body: NotificationSwitchesInput) =>
        data<MyNotificationPreference[]>('PUT', `${V1}/notifications/my-preferences`, { body }),
      settings: (init?: Signal) =>
        data<NotificationSettings>('GET', `${V1}/notifications/settings`, init),
      setSwitches: (body: NotificationSwitchesInput) =>
        data<NotificationSettings>('PUT', `${V1}/notifications/settings/switches`, { body }),
      setReminder: (body: ReminderSettingsInput) =>
        data<NotificationSettings>('PUT', `${V1}/notifications/settings/reminder`, { body }),
      saveTemplate: (body: NotificationTemplateInput) =>
        data<NotificationSettings>('PUT', `${V1}/notifications/templates`, { body }),
      previewTemplate: (body: NotificationTemplateInput) =>
        data<NotificationPreview>('POST', `${V1}/notifications/templates/preview`, { body }),
      resetTemplate: (target: NotificationTarget) =>
        data<NotificationSettings>('DELETE', `${V1}/notifications/templates`, { query: target }),
      deliveries: {
        list: (query: Partial<NotificationDeliveryQuery> = {}, init?: Signal) =>
          page<NotificationDelivery>(`${V1}/notifications/deliveries`, { ...init, query }),
        get: (id: string, init?: Signal) =>
          data<NotificationDeliveryDetail>('GET', `${V1}/notifications/deliveries/${id}`, init),
        retry: (id: string) =>
          data<NotificationDeliveryDetail>('POST', `${V1}/notifications/deliveries/${id}/retry`),
      },
    },

    /** Which business a verified custom domain belongs to. */
    storeForHost: (host: string, init?: Signal) =>
      data<{ slug: string }>('GET', `${V1}/store-domains/resolve`, { ...init, query: { host } }),

    /** The public site of one business. No sign-in needed. */
    store: (slug: string) => {
      const base = `${V1}/store/${encodeURIComponent(slug)}`;
      return {
        info: (init?: Signal) => data<StoreInfo>('GET', base, init),
        products: (query: Partial<StoreProductQuery> = {}, init?: Signal) =>
          page<StoreProductCard>(`${base}/products`, { ...init, query }),
        product: (productSlug: string, init?: Signal) =>
          data<StoreProductDetail>(
            'GET',
            `${base}/products/${encodeURIComponent(productSlug)}`,
            init,
          ),
        availability: (
          query: Omit<StoreAvailabilityQuery, 'quantity'> & { quantity?: number },
          init?: Signal,
        ) => data<StoreAvailability>('GET', `${base}/availability`, { ...init, query }),
        calendar: (query: StoreCalendarQuery, init?: Signal) =>
          data<StoreCalendar>('GET', `${base}/calendar`, { ...init, query }),
        slots: (query: StoreSlotsQuery, init?: Signal) =>
          data<StoreDaySlots>('GET', `${base}/slots`, { ...init, query }),
        quote: (body: StoreQuoteBody, init?: Signal) =>
          data<StoreQuote>('POST', `${base}/quote`, { ...init, body }),
        /** Creates a customer account and signs in. */
        register: (body: CustomerRegisterInput) =>
          data<AuthContext>('POST', `${base}/register`, { body }),
      };
    },

    /** The signed-in customer's own account with one business. */
    portal: (slug: string) => {
      const base = `${V1}/portal/${encodeURIComponent(slug)}`;
      return {
        session: (init?: Signal) => data<PortalSession>('GET', `${base}/session`, init),
        join: (body: CustomerJoinInput) => data<PortalSession>('POST', `${base}/join`, { body }),
        resendVerification: () => data<void>('POST', `${base}/resend-verification`),
        updateProfile: (body: PortalProfileInput) =>
          data<PortalProfile>('PUT', `${base}/profile`, { body }),
        notifications: {
          list: (
            query: { page?: number; pageSize?: number; unread?: boolean } = {},
            init?: Signal,
          ) => page<InboxNotification>(`${base}/notifications`, { ...init, query }),
          summary: (init?: Signal) =>
            data<InboxSummary>('GET', `${base}/notifications/summary`, init),
          read: (id: string) => data<InboxSummary>('POST', `${base}/notifications/${id}/read`),
          readAll: () => data<InboxSummary>('POST', `${base}/notifications/read-all`),
        },
        setNotificationChoice: (body: CustomerNotificationChoiceInput) =>
          data<PortalProfile>('PUT', `${base}/notification-choice`, { body }),
        addresses: {
          add: (body: PortalAddressBody) =>
            data<PortalProfile>('POST', `${base}/addresses`, { body }),
          update: (id: string, body: PortalAddressBody) =>
            data<PortalProfile>('PUT', `${base}/addresses/${id}`, { body }),
          remove: (id: string) => data<PortalProfile>('DELETE', `${base}/addresses/${id}`),
        },
        dashboard: (init?: Signal) => data<PortalDashboard>('GET', `${base}/dashboard`, init),
        bookings: {
          list: (query: Partial<PortalBookingQuery> = {}, init?: Signal) =>
            page<PortalBookingSummary>(`${base}/bookings`, { ...init, query }),
          get: (id: string, init?: Signal) =>
            data<PortalBookingDetail>('GET', `${base}/bookings/${id}`, init),
          create: (body: OnlineBookingBody) =>
            data<PortalBookingDetail>('POST', `${base}/bookings`, { body }),
          cancel: (id: string, body: { reason?: string } = {}) =>
            data<PortalBookingDetail>('POST', `${base}/bookings/${id}/cancel`, { body }),
          /** Starts an online payment for what is owed. Reuse the key when retrying. */
          pay: (id: string, idempotencyKey: string) =>
            data<PortalCheckout>('POST', `${base}/bookings/${id}/pay`, {
              headers: keyed(idempotencyKey),
            }),
        },
        /** A price with the pricing that applies to this customer. */
        quote: (body: StoreQuoteBody, init?: Signal) =>
          data<StoreQuote>('POST', `${base}/quote`, { ...init, body }),
        requests: {
          list: (init?: Signal) => data<PortalRequest[]>('GET', `${base}/requests`, init),
          create: (body: PortalRequestBody) =>
            data<PortalRequest>('POST', `${base}/requests`, { body }),
          withdraw: (id: string) => data<PortalRequest>('POST', `${base}/requests/${id}/withdraw`),
        },
        /** A short-lived link to an agreement or receipt of the customer's own. */
        download: (documentId: string) =>
          data<PortalDownloadLink>('POST', `${base}/documents/${documentId}/download`),
        receipt: (paymentId: string) =>
          data<PortalDownloadLink>('POST', `${base}/payments/${paymentId}/receipt`),
      };
    },

    /** Platform administration. Every call requires a platform administrator. */
    platform: {
      dashboard: (init?: Signal) =>
        data<PlatformDashboard>('GET', `${V1}/platform/dashboard`, init),
      tenants: {
        list: (query: Partial<PlatformTenantQuery> = {}, init?: Signal) =>
          page<PlatformTenantSummary>(`${V1}/platform/tenants`, { ...init, query }),
        get: (id: string, init?: Signal) =>
          data<PlatformTenantDetail>('GET', `${V1}/platform/tenants/${id}`, init),
        approve: (id: string) =>
          data<PlatformTenantDetail>('POST', `${V1}/platform/tenants/${id}/approve`),
        suspend: (id: string, body: SuspendTenantInput) =>
          data<PlatformTenantDetail>('POST', `${V1}/platform/tenants/${id}/suspend`, { body }),
        reactivate: (id: string) =>
          data<PlatformTenantDetail>('POST', `${V1}/platform/tenants/${id}/reactivate`),
        archive: (id: string) =>
          data<PlatformTenantDetail>('POST', `${V1}/platform/tenants/${id}/archive`),
        restore: (id: string) =>
          data<PlatformTenantDetail>('POST', `${V1}/platform/tenants/${id}/restore`),
        setSubscription: (id: string, body: AdminSubscriptionInput) =>
          data<PlatformTenantDetail>('PUT', `${V1}/platform/tenants/${id}/subscription`, { body }),
      },
      plans: {
        list: (init?: Signal) => data<PlanInfo[]>('GET', `${V1}/platform/plans`, init),
        create: (body: PlanInput) => data<PlanInfo>('POST', `${V1}/platform/plans`, { body }),
        update: (id: string, body: PlanInput) =>
          data<PlanInfo>('PUT', `${V1}/platform/plans/${id}`, { body }),
      },
      invoices: {
        list: (query: Partial<PlatformInvoiceQuery> = {}, init?: Signal) =>
          page<InvoiceInfo>(`${V1}/platform/invoices`, { ...init, query }),
        recordPayment: (id: string, body: RecordPaymentInput) =>
          data<InvoiceInfo>('POST', `${V1}/platform/invoices/${id}/payments`, { body }),
        void: (id: string, body: VoidInvoiceInput) =>
          data<InvoiceInfo>('POST', `${V1}/platform/invoices/${id}/void`, { body }),
      },
      /** The installation's licence. Exists only on a self-hosted installation. */
      licence: {
        get: (init?: Signal) => data<LicenceStatus>('GET', `${V1}/platform/licence`, init),
        install: (body: InstallLicenceInput) =>
          data<LicenceStatus>('POST', `${V1}/platform/licence`, { body }),
      },
      settings: {
        get: (init?: Signal) => data<PlatformSettings>('GET', `${V1}/platform/settings`, init),
        update: (body: PlatformSettingsInput) =>
          data<PlatformSettings>('PUT', `${V1}/platform/settings`, { body }),
      },
      audit: {
        list: (query: Partial<PlatformAuditQuery> = {}, init?: Signal) =>
          page<AuditLogEntry & { tenant: { id: string; name: string } | null }>(
            `${V1}/platform/audit-logs`,
            { ...init, query },
          ),
      },
      /** Runs renewals, overdue marking, and expiry now instead of waiting for the schedule. */
      runBillingCycle: () => data<BillingCycleResult>('POST', `${V1}/platform/billing/run-cycle`),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
