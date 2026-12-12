import { Card, CardContent, CardDescription, CardHeader } from '@rentflow/ui';
import type { ReactNode } from 'react';

interface AuthCardProps {
  title: string;
  description?: ReactNode;
  /** A lucide icon shown in a tile above the title. Decorative. */
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** The card every signed-out page is built in. Its title is the page's main heading. */
export function AuthCard({ title, description, icon, children, footer }: AuthCardProps) {
  return (
    <Card data-auth-card className="overflow-hidden rounded-2xl shadow-raised">
      <CardHeader className="gap-2 p-6 pb-5 sm:p-8 sm:pb-6">
        {icon && (
          <span
            aria-hidden="true"
            className="mb-2 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary [&_svg]:size-5"
          >
            {icon}
          </span>
        )}
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-balance">{title}</h1>
        {description && (
          <CardDescription className="text-pretty text-sm sm:text-base">
            {description}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 p-6 pt-0 sm:p-8 sm:pt-0">{children}</CardContent>
      {footer && (
        <div className="border-t border-border bg-muted/50 px-6 py-4 text-sm text-muted-foreground sm:px-8">
          {footer}
        </div>
      )}
    </Card>
  );
}
