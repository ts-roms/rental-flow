-- A new enum value cannot be used in the transaction that adds it, so it gets
-- a migration of its own, ahead of the one whose constraints mention it.
ALTER TYPE "DocumentKind" ADD VALUE 'MAINTENANCE_PHOTO';
