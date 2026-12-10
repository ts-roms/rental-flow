import type { BookingStatus } from './bookings.js';
import type { PersonRef, RentalChargeStatus, RentalChargeType } from './rentals.js';

export type PaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'E_WALLET' | 'CARD_TERMINAL' | 'ONLINE';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  BANK_TRANSFER: 'Bank transfer',
  E_WALLET: 'E-wallet',
  CARD_TERMINAL: 'Card terminal',
  ONLINE: 'Online',
};

/** Methods staff record by hand. `ONLINE` goes through the payment gateway. */
export const MANUAL_PAYMENT_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'E_WALLET',
  'CARD_TERMINAL',
] as const satisfies readonly PaymentMethod[];

/**
 * Methods where staff cannot see the money arrive, so the payment waits for
 * someone to check it against the bank or wallet statement.
 */
export const VERIFIED_PAYMENT_METHODS: readonly PaymentMethod[] = ['BANK_TRANSFER', 'E_WALLET'];

export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PENDING: 'Awaiting confirmation',
  SUCCEEDED: 'Received',
  FAILED: 'Failed',
};

/** What money is for: the booking's rental charges, its deposit, or one extra charge. */
export type PaymentTarget = 'BOOKING' | 'DEPOSIT' | 'CHARGE';

export const PAYMENT_TARGET_LABELS: Record<PaymentTarget, string> = {
  BOOKING: 'Rental charges',
  DEPOSIT: 'Security deposit',
  CHARGE: 'Extra charge',
};

export interface ChargeRef {
  id: string;
  type: RentalChargeType;
  description: string;
}

export interface PaymentAllocationInfo {
  id: string;
  targetType: PaymentTarget;
  charge: ChargeRef | null;
  amount: string;
  /** Already paid back from this part, including refunds in progress. */
  refunded: string;
}

export type PaymentAction = 'verify' | 'reject' | 'refund' | 'receipt';

export interface ReceiptInfo {
  id: string;
  number: string;
  /** Open it through the documents download link. */
  documentId: string;
  createdAt: string;
}

export interface PaymentInfo {
  id: string;
  booking: { id: string; reference: string };
  customer: { id: string; displayName: string };
  branch: { id: string; name: string };
  method: PaymentMethod;
  /** "manual", or the gateway's key. */
  provider: string;
  status: PaymentStatus;
  amount: string;
  refundedAmount: string;
  currency: string;
  reference: string;
  note: string;
  failureReason: string;
  /** Where the customer pays an online payment. Null otherwise. */
  checkoutUrl: string | null;
  receivedAt: string | null;
  createdAt: string;
  recordedBy: PersonRef | null;
  verifiedBy: PersonRef | null;
  allocations: PaymentAllocationInfo[];
  receipt: ReceiptInfo | null;
  timezone: string;
  actions: PaymentAction[];
}

export type RefundStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  PENDING: 'In progress',
  SUCCEEDED: 'Paid back',
  FAILED: 'Failed',
};

export interface RefundInfo {
  id: string;
  booking: { id: string; reference: string };
  paymentId: string | null;
  targetType: PaymentTarget;
  charge: ChargeRef | null;
  amount: string;
  currency: string;
  method: PaymentMethod;
  status: RefundStatus;
  reason: string;
  reference: string;
  failureReason: string;
  createdAt: string;
  processedAt: string | null;
  createdBy: PersonRef | null;
}

export type DepositMovementType = 'COLLECTED' | 'DEDUCTED' | 'REFUNDED';

export const DEPOSIT_MOVEMENT_LABELS: Record<DepositMovementType, string> = {
  COLLECTED: 'Collected',
  DEDUCTED: 'Deducted',
  REFUNDED: 'Refunded',
};

export interface DepositMovementInfo {
  id: string;
  type: DepositMovementType;
  amount: string;
  reason: string;
  /** For a deduction: the extra charge it paid. Null: the rental charges. */
  charge: ChargeRef | null;
  paymentId: string | null;
  refundId: string | null;
  createdAt: string;
  createdBy: PersonRef | null;
}

/** One thing a booking owes, and how much of it has been paid. */
export interface BalanceLine {
  due: string;
  /** Payments and deposit deductions, less refunds. */
  paid: string;
  outstanding: string;
}

export interface ExtraChargeBalance extends BalanceLine {
  id: string;
  type: RentalChargeType;
  description: string;
  status: RentalChargeStatus;
}

export type BookingFinanceAction = 'record_payment' | 'deduct_deposit' | 'refund';

/** Everything about a booking's money. Every figure is worked out from the records. */
export interface BookingFinance {
  booking: { id: string; reference: string; status: BookingStatus };
  customer: { id: string; displayName: string };
  currency: string;
  timezone: string;
  /**
   * The rental charges. Once a booking is cancelled, rejected, expired or a
   * no-show, nothing more is owed: `due` is what has been paid and kept.
   */
  charges: BalanceLine;
  deposit: {
    required: string;
    collected: string;
    deducted: string;
    refunded: string;
    /** collected − deducted − refunded. A liability, not income. */
    held: string;
    /** Still to collect. Zero once the booking is closed. */
    outstanding: string;
  };
  extraCharges: ExtraChargeBalance[];
  totalDue: string;
  totalPaid: string;
  totalOutstanding: string;
  /** Recorded but not confirmed. Not counted as paid. */
  pendingPayments: string;
  /**
   * For a cancelled booking: what the cancellation terms in force today would
   * give back of the rental charges paid. A suggestion; staff decide.
   */
  cancellation: { refundPercent: number; suggestedRefund: string } | null;
  payments: PaymentInfo[];
  refunds: RefundInfo[];
  depositMovements: DepositMovementInfo[];
  actions: BookingFinanceAction[];
}

export interface PaymentConfig {
  /** The online gateway in use, or null when payments are recorded by hand only. */
  onlineProvider: string | null;
  /** True when the gateway is a stand-in that moves no money. */
  onlineIsSandbox: boolean;
}

// --- Ledger and reports ------------------------------------------------------------

export type LedgerAccountType = 'ASSET' | 'LIABILITY' | 'REVENUE' | 'EXPENSE';

/** The accounts every business gets. Codes are stable; postings refer to them. */
export const LEDGER_ACCOUNTS = {
  CASH: { code: '1000', name: 'Cash on hand', type: 'ASSET' },
  BANK: { code: '1010', name: 'Bank and e-wallet', type: 'ASSET' },
  CARD_CLEARING: { code: '1020', name: 'Card terminal clearing', type: 'ASSET' },
  GATEWAY_CLEARING: { code: '1030', name: 'Payment gateway clearing', type: 'ASSET' },
  DEPOSITS_HELD: { code: '2000', name: 'Customer deposits held', type: 'LIABILITY' },
  TAX_PAYABLE: { code: '2100', name: 'Tax collected', type: 'LIABILITY' },
  RENTAL_REVENUE: { code: '4000', name: 'Rental revenue', type: 'REVENUE' },
  LATE_FEES: { code: '4100', name: 'Late fees', type: 'REVENUE' },
  DAMAGE_RECOVERIES: { code: '4200', name: 'Damage and loss recoveries', type: 'REVENUE' },
  SERVICE_REVENUE: { code: '4300', name: 'Service revenue', type: 'REVENUE' },
} as const satisfies Record<string, { code: string; name: string; type: LedgerAccountType }>;

export type LedgerAccountKey = keyof typeof LEDGER_ACCOUNTS;

export type LedgerSourceType = 'PAYMENT' | 'REFUND' | 'DEPOSIT_DEDUCTION';

export interface LedgerLineInfo {
  account: { code: string; name: string; type: LedgerAccountType };
  debit: string;
  credit: string;
}

export interface LedgerEntryInfo {
  entryId: string;
  postedAt: string;
  description: string;
  sourceType: LedgerSourceType;
  sourceId: string;
  booking: { id: string; reference: string } | null;
  currency: string;
  lines: LedgerLineInfo[];
}

export interface TrialBalance {
  currency: string;
  accounts: {
    code: string;
    name: string;
    type: LedgerAccountType;
    debit: string;
    credit: string;
    /** Debit-positive for assets and expenses, credit-positive for the rest. */
    balance: string;
  }[];
  totalDebit: string;
  totalCredit: string;
  balanced: boolean;
}

export interface FinanceSummary {
  from: string;
  to: string;
  timezone: string;
  currency: string;
  /** Money that came in: every confirmed payment, deposits included. */
  collections: {
    total: string;
    byMethod: { method: PaymentMethod; amount: string; count: number }[];
    byDay: { date: string; amount: string }[];
  };
  /** Money that went out. */
  refunds: { total: string; count: number };
  /** Income recognised in the period, net of refunds and tax. Deposits are not income. */
  revenue: {
    rental: string;
    lateFees: string;
    damages: string;
    services: string;
    total: string;
  };
  taxCollected: string;
  deposits: {
    collected: string;
    deducted: string;
    refunded: string;
    /** Held right now, whatever the period. */
    heldNow: string;
  };
  /** Owed right now on bookings that are confirmed, out, or completed. */
  outstanding: { total: string; bookings: number };
}

export interface OutstandingRow {
  booking: { id: string; reference: string; status: BookingStatus };
  customer: { id: string; displayName: string };
  branch: { id: string; name: string };
  endsAt: string;
  charges: string;
  deposit: string;
  extraCharges: string;
  total: string;
  currency: string;
}

export const PaymentErrorCodes = {
  /** A money-moving request must carry an `Idempotency-Key` header. */
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  /** The key was already used for a different request. */
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  /** The payment or refund is not in a state that allows this. */
  INVALID_PAYMENT_STATUS: 'INVALID_PAYMENT_STATUS',
  /** No online gateway is configured, or it could not be reached. */
  PROVIDER_UNAVAILABLE: 'PROVIDER_UNAVAILABLE',
  /** A gateway notification whose signature does not verify. */
  INVALID_SIGNATURE: 'INVALID_SIGNATURE',
} as const;
