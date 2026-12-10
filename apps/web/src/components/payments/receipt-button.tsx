'use client';

import type { PaymentInfo } from '@rentflow/types';
import { Button, Spinner, useToast } from '@rentflow/ui';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatMoney } from '@/lib/format';
import { useFinanceChanged } from './use-finance-changed';

/**
 * Opens a payment's acknowledgment receipt. The receipt is issued the first
 * time and fetched again afterwards; its file opens through a short-lived
 * link asked for at the moment of the click.
 */
export function ReceiptButton({ payment }: { payment: PaymentInfo }) {
  const { toast } = useToast();
  const changed = useFinanceChanged();
  const [opening, setOpening] = useState(false);

  async function open() {
    // The tab is opened during the click itself, so the browser does not block it.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setOpening(true);
    try {
      const receipt = payment.receipt ?? (await api.payments.receipt(payment.id));
      // A receipt issued just now belongs on every screen that shows the payment.
      if (!payment.receipt) changed();
      const link = await api.documents.download(receipt.documentId);
      if (tab) tab.location.replace(link.url);
      else window.location.assign(link.url);
    } catch (error) {
      tab?.close();
      toast({
        variant: 'error',
        title: 'The receipt could not be opened',
        description: errorMessage(error),
      });
    } finally {
      setOpening(false);
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={opening}
      aria-label={`Receipt for the payment of ${formatMoney(payment.amount, payment.currency)}`}
      onClick={() => void open()}
    >
      {opening && <Spinner />}
      Receipt
    </Button>
  );
}
