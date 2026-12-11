'use client';

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Alert } from './alert';
import { Button } from './button';
import { Spinner } from './spinner';

export interface DialogProps {
  open: boolean;
  /** Called when the dialog is dismissed with Escape, the backdrop, or the Close button. */
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Action buttons, shown under the content. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Blocks dismissal, for example while a request is in flight. */
  busy?: boolean;
}

const SIZES = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl' } as const;

/**
 * A modal built on the native <dialog>, which traps focus, restores it on
 * close, and makes the rest of the page inert.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  busy = false,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function onBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    // The dialog box is fully covered by its content, so a click on the element itself is the backdrop.
    if (event.target === ref.current && !busy) onClose();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={onClose}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClick={onBackdropClick}
      className={cn(
        'm-auto w-[calc(100%-2rem)] rounded-xl border border-border bg-card p-0 text-card-foreground shadow-raised backdrop:bg-slate-950/50 backdrop:backdrop-blur-[2px] open:animate-pop open:backdrop:animate-fade-in',
        SIZES[size],
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-start justify-between gap-4 p-5">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-base font-semibold leading-tight">
                {title}
              </h2>
              {description && (
                <div id={descriptionId} className="text-sm text-muted-foreground">
                  {description}
                </div>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Close
            </Button>
          </div>
          {children && <div className="overflow-y-auto px-5 pb-5">{children}</div>}
          {footer && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border p-4">
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Styles the confirm button as a destructive action. */
  destructive?: boolean;
  pending?: boolean;
  /** Shown inside the dialog when the confirmed action failed. */
  error?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      size="sm"
      busy={pending}
      footer={
        <>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending && <Spinner />}
            {confirmLabel}
          </Button>
        </>
      }
    >
      {error && <Alert variant="danger">{error}</Alert>}
    </Dialog>
  );
}
