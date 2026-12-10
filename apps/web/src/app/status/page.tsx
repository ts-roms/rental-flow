import { Button } from '@rentflow/ui';
import { BookOpen } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SystemStatus } from '@/components/system-status';
import { ThemeToggle } from '@/components/theme-toggle';
import { API_URL } from '@/lib/api';

export const metadata: Metadata = { title: 'System status' };

export default function StatusPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col px-5">
      <header className="flex items-center justify-between py-5">
        <Link
          href="/"
          className="rounded text-lg font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          RentFlow
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 flex-col gap-8 py-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold tracking-tight text-balance">System status</h1>
          <p className="text-muted-foreground">
            Whether the RentFlow API and the services it depends on are reachable right now.
          </p>
        </div>

        <SystemStatus />

        <div>
          <Button asChild variant="outline">
            <a href={`${API_URL}/api/docs`} target="_blank" rel="noreferrer">
              <BookOpen aria-hidden="true" />
              API documentation
            </a>
          </Button>
        </div>
      </main>
    </div>
  );
}
