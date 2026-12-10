import { Injectable } from '@nestjs/common';
import { ErrorCodes, type BranchInfo } from '@rentflow/types';
import type { BranchInput, UpdateBranchStatusInput } from '@rentflow/validation';
import { TenantDb, type TenantTx } from '../../../common/database/tenant-db.service.js';
import { AppException } from '../../../common/http/app.exception.js';
import type { Principal } from '../../../common/http/request-context.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { EntitlementsService } from '../../entitlements/entitlements.service.js';

interface BranchRow {
  id: string;
  code: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
  isDefault: boolean;
  phone: string;
  email: string;
  addressLine: string;
  city: string;
  province: string;
  postalCode: string;
  timezone: string | null;
}

const toInfo = (row: BranchRow): BranchInfo => ({
  id: row.id,
  code: row.code,
  name: row.name,
  status: row.status,
  isDefault: row.isDefault,
  phone: row.phone,
  email: row.email,
  addressLine: row.addressLine,
  city: row.city,
  province: row.province,
  postalCode: row.postalCode,
  timezone: row.timezone,
});

const notFound = () => new AppException(404, ErrorCodes.NOT_FOUND, 'That branch was not found.');
const conflict = (message: string) => new AppException(409, ErrorCodes.CONFLICT, message);
const codeTaken = () =>
  new AppException(422, ErrorCodes.VALIDATION_FAILED, 'The request is invalid.', [
    { path: 'code', message: 'Another branch already uses this code' },
  ]);

@Injectable()
export class BranchesService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Branches the caller may see: all of them, or only those they are restricted to. */
  list(principal: Principal): Promise<BranchInfo[]> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const rows = await tx.branch.findMany({
        where: {
          tenantId,
          ...(principal.branchIds ? { id: { in: [...principal.branchIds] } } : {}),
        },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      return rows.map(toInfo);
    });
  }

  create(principal: Principal, input: BranchInput): Promise<BranchInfo> {
    this.assertUnrestricted(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      if ((await tx.branch.count({ where: { tenantId, code: input.code } })) > 0) throw codeTaken();
      await this.entitlements.assertCanAddBranch(tx, tenantId);
      const row = await tx.branch.create({ data: { tenantId, ...input } });
      await this.audit.record(tx, {
        action: 'branch.created',
        entityType: 'branch',
        entityId: row.id,
        metadata: { code: row.code, name: row.name },
      });
      return toInfo(row);
    });
  }

  update(principal: Principal, id: string, input: BranchInput): Promise<BranchInfo> {
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await this.require(tx, tenantId, id, principal);
      const clash = await tx.branch.count({
        where: { tenantId, code: input.code, id: { not: id } },
      });
      if (clash > 0) throw codeTaken();
      await tx.branch.updateMany({ where: { tenantId, id }, data: input });
      await this.audit.record(tx, {
        action: 'branch.updated',
        entityType: 'branch',
        entityId: id,
        metadata: { code: input.code, previousCode: branch.code },
      });
      return toInfo(await this.require(tx, tenantId, id, principal));
    });
  }

  updateStatus(
    principal: Principal,
    id: string,
    input: UpdateBranchStatusInput,
  ): Promise<BranchInfo> {
    this.assertUnrestricted(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await this.require(tx, tenantId, id, principal);
      if (branch.status === input.status) return toInfo(branch);
      if (input.status === 'INACTIVE') {
        if (branch.isDefault) {
          throw conflict(
            'The default branch cannot be deactivated. Make another branch the default first.',
          );
        }
        // Nobody may stay restricted to a branch that is no longer in use.
        await tx.membershipBranch.deleteMany({ where: { tenantId, branchId: id } });
      } else {
        await this.entitlements.assertCanAddBranch(tx, tenantId);
      }
      await tx.branch.updateMany({ where: { tenantId, id }, data: { status: input.status } });
      await this.audit.record(tx, {
        action: input.status === 'ACTIVE' ? 'branch.activated' : 'branch.deactivated',
        entityType: 'branch',
        entityId: id,
        metadata: { code: branch.code },
      });
      return toInfo(await this.require(tx, tenantId, id, principal));
    });
  }

  makeDefault(principal: Principal, id: string): Promise<BranchInfo> {
    this.assertUnrestricted(principal);
    return this.tenantDb.run(async (tx, tenantId) => {
      const branch = await this.require(tx, tenantId, id, principal);
      if (branch.status !== 'ACTIVE') throw conflict('An inactive branch cannot be the default.');
      if (!branch.isDefault) {
        // Clear first: the database allows one default per business at any moment.
        await tx.branch.updateMany({
          where: { tenantId, isDefault: true },
          data: { isDefault: false },
        });
        await tx.branch.updateMany({ where: { tenantId, id }, data: { isDefault: true } });
        await this.audit.record(tx, {
          action: 'branch.made_default',
          entityType: 'branch',
          entityId: id,
          metadata: { code: branch.code },
        });
      }
      return toInfo(await this.require(tx, tenantId, id, principal));
    });
  }

  /** Changes that affect the whole business are not for someone confined to some branches. */
  private assertUnrestricted(principal: Principal): void {
    if (principal.branchIds) {
      throw new AppException(
        403,
        'PERMISSION_DENIED',
        'Your access is limited to specific branches, so you cannot do this.',
      );
    }
  }

  private async require(
    tx: TenantTx,
    tenantId: string,
    id: string,
    principal: Principal,
  ): Promise<BranchRow> {
    const row = await tx.branch.findFirst({ where: { tenantId, id } });
    // Out of the caller's branches looks the same as not existing.
    if (!row || (principal.branchIds && !principal.branchIds.includes(id))) throw notFound();
    return row;
  }
}
