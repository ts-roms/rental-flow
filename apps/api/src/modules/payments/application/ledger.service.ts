import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Decimal } from '@rentflow/database';
import { LEDGER_ACCOUNTS, type LedgerAccountKey, type LedgerSourceType } from '@rentflow/types';
import type { TenantTx } from '../../../common/database/tenant-db.service.js';
import { isBalanced, type PostingLine } from '../domain/posting.js';

export interface Posting {
  sourceType: LedgerSourceType;
  sourceId: string;
  bookingId: string;
  branchId: string;
  currency: string;
  description: string;
  lines: readonly PostingLine[];
}

/**
 * Writes double-entry postings. Nothing else writes to the ledger, and the
 * ledger is never changed afterwards: a correction is a new entry.
 */
@Injectable()
export class LedgerService {
  /** Posts one balanced entry and returns its id. Empty postings write nothing. */
  async post(tx: TenantTx, tenantId: string, posting: Posting): Promise<string | null> {
    const lines = posting.lines.filter((line) => !line.debit.isZero() || !line.credit.isZero());
    if (lines.length === 0) return null;
    if (!isBalanced(lines)) {
      // The database refuses an unbalanced entry too; this names the cause sooner.
      throw new Error(`Unbalanced ledger posting for ${posting.sourceType} ${posting.sourceId}`);
    }
    const accounts = await this.accounts(tx, tenantId);
    const entryId = randomUUID();
    await tx.ledgerLine.createMany({
      data: lines.map((line) => ({
        tenantId,
        entryId,
        accountId: accounts[line.account],
        debit: line.debit,
        credit: line.credit,
        currency: posting.currency,
        sourceType: posting.sourceType,
        sourceId: posting.sourceId,
        bookingId: posting.bookingId,
        branchId: posting.branchId,
        description: posting.description,
      })),
    });
    return entryId;
  }

  /** The business's accounts by key, created the first time they are needed. */
  async accounts(tx: TenantTx, tenantId: string): Promise<Record<LedgerAccountKey, string>> {
    const wanted = Object.values(LEDGER_ACCOUNTS);
    let rows = await tx.ledgerAccount.findMany({
      where: { tenantId },
      select: { id: true, code: true },
    });
    if (rows.length < wanted.length) {
      await tx.ledgerAccount.createMany({
        data: wanted.map((account) => ({ tenantId, ...account })),
        skipDuplicates: true,
      });
      rows = await tx.ledgerAccount.findMany({
        where: { tenantId },
        select: { id: true, code: true },
      });
    }
    const byCode = new Map(rows.map((row) => [row.code, row.id]));
    return Object.fromEntries(
      Object.entries(LEDGER_ACCOUNTS).map(([key, account]) => [key, byCode.get(account.code)]),
    ) as Record<LedgerAccountKey, string>;
  }
}

/** Debit-positive for assets and expenses, credit-positive for everything else. */
export const naturalBalance = (type: string, debit: Decimal, credit: Decimal): Decimal =>
  type === 'ASSET' || type === 'EXPENSE' ? debit.minus(credit) : credit.minus(debit);
