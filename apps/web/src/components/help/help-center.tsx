import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@rentflow/ui';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { groupNavItems, type NavItem } from '@/components/app-shell/nav-items';
import { TextLink } from '@/components/text-link';

export interface HelpTip {
  icon: LucideIcon;
  title: string;
  body: ReactNode;
}

export interface HelpQuestion {
  question: string;
  answer: ReactNode;
}

function Tips({ tips }: { tips: readonly HelpTip[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Getting around</CardTitle>
        <CardDescription>The controls that are on every page.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {tips.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary [&_svg]:size-4.5"
              >
                <Icon />
              </span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-sm text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Pages({ pages }: { pages: readonly NavItem[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pages you can open</CardTitle>
        <CardDescription>
          Everything in your menu, and what each page is for. Your roles decide which pages you see.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {groupNavItems(pages).map(({ section, items }) => (
          <section key={section ?? 'general'} className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {section ?? 'General'}
            </h3>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {items.map(({ href, label, icon: Icon, description }) => (
                <li key={href} className="flex">
                  <Link
                    href={href}
                    className="flex w-full gap-3 rounded-lg border border-border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4"
                    >
                      <Icon />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-semibold">{label}</span>
                      {description && (
                        <span className="text-sm text-muted-foreground">{description}</span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function Questions({ questions }: { questions: readonly HelpQuestion[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Common questions</CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="divide-y divide-border">
          {questions.map(({ question, answer }) => (
            <details key={question} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {question}
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="pb-3 pr-8 text-sm text-muted-foreground">{answer}</div>
            </details>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/** How to find one's way around an area, built from the pages the person can actually open. */
export function HelpCenter({
  tips,
  pages,
  questions,
}: {
  tips: readonly HelpTip[];
  pages: readonly NavItem[];
  questions: readonly HelpQuestion[];
}) {
  return (
    <>
      <Tips tips={tips} />
      {questions.length > 0 && <Questions questions={questions} />}
      {pages.length > 0 && <Pages pages={pages} />}
      <p className="text-sm text-muted-foreground">
        Something not working as it should? The <TextLink href="/status">system status</TextLink>{' '}
        page shows whether RentFlow is running normally.
      </p>
    </>
  );
}
