import { AuthErrorCodes, ErrorCodes, coversPermissions } from '@rentflow/types';
import { AppException } from '../../../common/http/app.exception.js';

export { OWNER_ROLE_KEY } from '../infrastructure/access.repository.js';
import { OWNER_ROLE_KEY } from '../infrastructure/access.repository.js';

/** Only the Owner role may carry this; a custom role with it would be an owner in disguise. */
export const OWNER_ONLY_PERMISSION = 'tenant.manage_owners';

export const notFound = (what: string) =>
  new AppException(404, ErrorCodes.NOT_FOUND, `${what} was not found.`);

export const conflict = (message: string) => new AppException(409, ErrorCodes.CONFLICT, message);

/**
 * The rule behind every change to who can do what: a person can hand out,
 * take away, or act on only what they hold themselves. Without it, anyone
 * allowed to manage members could make themselves an owner.
 */
export function assertCovers(
  actorPermissions: ReadonlySet<string>,
  target: readonly string[],
  message: string,
): void {
  if (!coversPermissions(actorPermissions, target)) {
    throw new AppException(403, AuthErrorCodes.CANNOT_GRANT, message);
  }
}

export function lastOwner(): AppException {
  return new AppException(
    409,
    AuthErrorCodes.LAST_OWNER,
    'A business must keep at least one active owner. Make someone else an owner first.',
  );
}

export const hasOwnerRole = (roles: readonly { key: string }[]): boolean =>
  roles.some((role) => role.key === OWNER_ROLE_KEY);
