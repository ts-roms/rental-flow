'use client';

import { Button, EmptyState, cn } from '@rentflow/ui';
import { useQuery } from '@tanstack/react-query';
import { Maximize2, Plus, PowerOff, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { useMayAskAssistant } from '@/components/dashboard/assistant-card';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { api } from '@/lib/api';
import { queryKeys } from '@/lib/query-keys';
import { AssistantAvatar } from './assistant-avatar';
import { ChatThread } from './chat-thread';
import { isAssistantOff } from './errors';

const PAGE = '/app/assistant';

/** What the panel holds once it is open: the conversation, or why there is none. */
function PanelBody({
  activeId,
  setActiveId,
}: {
  activeId: string | undefined;
  setActiveId: (id: string | undefined) => void;
}) {
  const status = useQuery({
    queryKey: queryKeys.ai.status,
    queryFn: ({ signal }) => api.ai.status({ signal }),
  });

  if (status.isPending) return <RowsSkeleton label="Loading the assistant" rows={3} />;
  if ((status.isError && isAssistantOff(status.error)) || status.data?.enabled === false) {
    return (
      <EmptyState
        icon={<PowerOff />}
        title="The assistant is switched off"
        description="It cannot answer questions right now. Your earlier conversations are kept."
      />
    );
  }
  if (status.isError) {
    return (
      <ErrorState
        error={status.error}
        onRetry={() => void status.refetch()}
        retrying={status.isFetching}
        subject="the assistant"
      />
    );
  }
  return (
    <ChatThread
      compact
      status={status.data}
      activeId={activeId}
      onStarted={setActiveId}
      onNew={() => setActiveId(undefined)}
    />
  );
}

/**
 * The assistant from any page: a round button at the bottom right that opens a
 * chat over the page, or across the whole screen on a phone. Shown only to people whose plan and role include the
 * assistant, and not on the assistant's own page.
 */
export function FloatingAssistant() {
  const allowed = useMayAskAssistant();
  const pathname = usePathname();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  // The conversation stays open from page to page until another is started.
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const onPage = pathname === PAGE || pathname.startsWith(`${PAGE}/`);
  const shown = allowed && !onPage;

  // Escape closes the panel and hands focus back to the button.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A dialog opened from inside the panel closes first.
      if (document.querySelector('[role="alertdialog"], [role="dialog"][aria-modal="true"]'))
        return;
      close();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  // Closing hands focus back to the button once it is shown again: on a phone it is
  // hidden while the panel is open, and a hidden button cannot take focus.
  const refocus = useRef(false);
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    buttonRef.current?.focus();
  }, [open]);

  // On a phone the panel fills the screen, so the page behind it must not scroll.
  useEffect(() => {
    if (!open || !window.matchMedia('(max-width: 639px)').matches) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Pages leave room at the bottom on phones so the button does not cover their last controls.
  useEffect(() => {
    if (!shown) return;
    document.documentElement.dataset.floatingAssistant = '';
    return () => {
      delete document.documentElement.dataset.floatingAssistant;
    };
  }, [shown]);

  function close() {
    refocus.current = true;
    setOpen(false);
  }

  // Opening the full page closes the panel; so does losing access to it.
  if (open && !shown) setOpen(false);

  if (!shown) return null;

  const fullPage = activeId ? `${PAGE}?c=${activeId}` : PAGE;

  return (
    <>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Assistant"
          className="fixed inset-0 z-50 flex h-dvh flex-col overflow-hidden bg-card sm:inset-auto sm:bottom-[5.25rem] sm:right-5 sm:z-40 sm:h-[min(40rem,calc(100dvh-7rem))] sm:w-[25rem] sm:rounded-2xl sm:border sm:border-border sm:shadow-2xl"
        >
          <div className="flex items-center gap-2 border-b border-border bg-gradient-to-r from-primary/10 to-transparent px-2 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] sm:pt-2.5">
            <Button
              variant="ghost"
              size="sm"
              className="size-9 shrink-0 p-0"
              aria-label="Close the assistant"
              title="Close the assistant"
              onClick={close}
            >
              <X aria-hidden="true" className="size-5" />
            </Button>
            <AssistantAvatar size="sm" />
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="text-sm font-semibold leading-tight">Assistant</h2>
              <p className="truncate text-[0.6875rem] text-muted-foreground">
                Reads your records. It never changes anything.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="size-8 p-0"
              aria-label="New conversation"
              title="New conversation"
              onClick={() => setActiveId(undefined)}
            >
              <Plus aria-hidden="true" />
            </Button>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="size-8 p-0"
              title="Open the full assistant page"
            >
              <Link href={fullPage} aria-label="Open the full assistant page">
                <Maximize2 aria-hidden="true" />
              </Link>
            </Button>
          </div>
          <PanelBody activeId={activeId} setActiveId={setActiveId} />
        </div>
      )}

      <button
        ref={buttonRef}
        type="button"
        aria-label={open ? 'Close the assistant' : 'Ask the assistant'}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={open ? 'Close the assistant' : 'Ask the assistant'}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 inline-flex size-12 items-center sm:bottom-5 sm:right-5 sm:size-14 justify-center rounded-full bg-gradient-to-br from-primary to-[color-mix(in_oklab,var(--primary),#ec4899_45%)] text-primary-foreground shadow-lg shadow-primary/30 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring/40 active:scale-95 print:hidden',
          // On a phone the open panel covers the screen and closes from its top left.
          open && 'max-sm:hidden',
        )}
      >
        {open ? (
          <X aria-hidden="true" className="size-5 sm:size-6" />
        ) : (
          <Sparkles aria-hidden="true" className="size-5 sm:size-6" />
        )}
      </button>
    </>
  );
}
