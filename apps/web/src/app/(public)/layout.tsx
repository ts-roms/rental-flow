import Link from 'next/link';
import type { ReactNode } from 'react';
import { ThemeToggle } from '@/components/theme-toggle';

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4">
      <header className="flex items-center justify-between py-5">
        <Link
          href="/"
          className="rounded text-lg font-semibold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          RentFlow
        </Link>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col justify-center pb-16 pt-4">{children}</main>
    </div>
  );
}
