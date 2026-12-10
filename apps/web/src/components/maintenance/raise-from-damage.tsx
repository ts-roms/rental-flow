'use client';

import type { DamageInfo } from '@rentflow/types';
import { Button } from '@rentflow/ui';
import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { ReportProblemDialog } from './request-forms';

/**
 * Asks for damage found at a return to be repaired. Shown to people who manage
 * maintenance, for damage to a tracked asset that is not yet resolved. When a
 * request already exists for the damage, the API says so and that is shown.
 */
export function RaiseMaintenanceRequest({ damage }: { damage: DamageInfo }) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  if (!can('maintenance.manage') || !damage.asset || damage.status !== 'REPORTED') return null;

  return (
    <>
      <span>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Raise a maintenance request for the damage to ${damage.asset.assetTag}`}
          onClick={() => setOpen(true)}
        >
          <Wrench aria-hidden="true" />
          Raise maintenance request
        </Button>
      </span>
      <ReportProblemDialog
        open={open}
        onClose={() => setOpen(false)}
        damage={{
          id: damage.id,
          description: damage.description,
          assetTag: damage.asset.assetTag,
        }}
      />
    </>
  );
}
