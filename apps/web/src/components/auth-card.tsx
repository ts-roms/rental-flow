import { Card, CardContent, CardDescription, CardHeader } from '@rentflow/ui';
import type { ReactNode } from 'react';

interface AuthCardProps {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}

/** The card every signed-out page is built in. Its title is the page's main heading. */
export function AuthCard({ title, description, children, footer }: AuthCardProps) {
  return (
    <Card data-auth-card>
      <CardHeader>
        <h1 className="text-xl font-semibold leading-tight tracking-tight">{title}</h1>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
      {footer && (
        <div className="border-t border-border px-5 py-4 text-sm text-muted-foreground">
          {footer}
        </div>
      )}
    </Card>
  );
}
