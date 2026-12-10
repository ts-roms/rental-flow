'use client';

import type { AuthContext } from '@rentflow/types';
import { cn } from '@rentflow/ui';
import { Building2, ChevronDown } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useBranches } from '@/lib/queries';
import { BusinessChoices, MENU_PANEL_CLASSES } from './account-menu';
import { useMenuButton } from './use-menu-button';

/**
 * Which branches this person works across, in a few words. The branch is named
 * when there is exactly one and its name can be read; otherwise they are counted.
 */
function useBranchLine(session: AuthContext): string | null {
  const { can } = useAuth();
  const branches = useBranches({ enabled: can('branches.read') });
  const limited = session.branchIds;
  const active = branches.data?.filter((branch) => branch.status === 'ACTIVE');

  if (limited) {
    const [only] = limited;
    if (limited.length === 1) {
      return branches.data?.find((branch) => branch.id === only)?.name ?? '1 branch';
    }
    return `${limited.length.toLocaleString()} branches`;
  }
  if (!active) return can('branches.read') ? null : 'All branches';
  if (active.length === 1) return active[0]?.name ?? null;
  return `All ${active.length.toLocaleString()} branches`;
}

/**
 * The business this session works in and the branches it covers. Where the
 * person belongs to more than one business it opens the list to switch.
 */
export function BusinessChip({
  session,
  switchBusiness,
}: {
  session: AuthContext;
  switchBusiness: boolean;
}) {
  const menu = useMenuButton();
  const branchLine = useBranchLine(session);
  if (!session.tenant) return null;

  const face = (
    <>
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"
      >
        <Building2 className="size-4.5" />
      </span>
      <span className="flex min-w-0 flex-col text-left leading-tight">
        <span className="max-w-44 truncate text-sm font-semibold">{session.tenant.name}</span>
        {branchLine && (
          <span className="max-w-44 truncate text-xs text-muted-foreground">{branchLine}</span>
        )}
      </span>
    </>
  );
  const frame = 'hidden h-11 items-center gap-2.5 rounded-xl py-1 pl-1 pr-2.5 md:flex';

  if (!switchBusiness) return <div className={frame}>{face}</div>;

  return (
    <div ref={menu.containerRef} className="relative hidden md:block">
      <button
        {...menu.buttonProps}
        aria-label={`${session.tenant.name}${branchLine ? `, ${branchLine}` : ''}, switch business`}
        className={cn(
          frame,
          'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        )}
      >
        {face}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            menu.open && 'rotate-180',
          )}
        />
      </button>
      {menu.open && (
        <div className={cn(MENU_PANEL_CLASSES, 'right-0 top-[calc(100%+0.5rem)]')}>
          <div {...menu.menuProps}>
            <BusinessChoices session={session} onChosen={() => menu.close(true)} />
          </div>
        </div>
      )}
    </div>
  );
}
