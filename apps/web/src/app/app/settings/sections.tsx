'use client';

import { CardDescription, CardHeader, CardTitle, cn } from '@rentflow/ui';
import {
  Building2,
  CalendarOff,
  Clock,
  Globe,
  HandCoins,
  LockKeyhole,
  Palette,
  Percent,
  ScrollText,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

export interface SettingsSection {
  id: string;
  title: string;
  icon: LucideIcon;
  tone: string;
}

/** Every section of the page, in order, with the icon it wears in its header and in the menu. */
export const SECTIONS = {
  appearance: {
    id: 'appearance',
    title: 'Appearance',
    icon: Palette,
    tone: 'bg-chart-violet/15 text-chart-violet',
  },
  voice: {
    id: 'voice',
    title: 'Voice',
    icon: Volume2,
    tone: 'bg-chart-blue/15 text-chart-blue',
  },
  profile: {
    id: 'business-profile',
    title: 'Business profile',
    icon: Building2,
    tone: 'bg-primary/10 text-primary',
  },
  regional: {
    id: 'regional',
    title: 'Regional',
    icon: Globe,
    tone: 'bg-chart-blue/15 text-chart-blue',
  },
  tax: { id: 'tax', title: 'Tax', icon: Percent, tone: 'bg-warning/15 text-warning' },
  hours: {
    id: 'business-hours',
    title: 'Business hours',
    icon: Clock,
    tone: 'bg-success/15 text-success',
  },
  policies: {
    id: 'policies',
    title: 'Policies',
    icon: ScrollText,
    tone: 'bg-muted text-muted-foreground',
  },
  payments: {
    id: 'payments',
    title: 'Payments',
    icon: HandCoins,
    tone: 'bg-success/15 text-success',
  },
  signIn: {
    id: 'sign-in',
    title: 'Sign-in',
    icon: LockKeyhole,
    tone: 'bg-chart-violet/15 text-chart-violet',
  },
  holidays: {
    id: 'holidays',
    title: 'Holidays',
    icon: CalendarOff,
    tone: 'bg-destructive/10 text-destructive',
  },
} satisfies Record<string, SettingsSection>;

/** A card's header with the section's icon tile beside its title. */
export function SectionHeader({
  section,
  description,
  children,
}: {
  section: SettingsSection;
  description: ReactNode;
  /** Shown at the end of the header, such as a button. */
  children?: ReactNode;
}) {
  const Icon = section.icon;
  return (
    <CardHeader className="flex flex-row items-start gap-3 space-y-0">
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-xl',
          section.tone,
        )}
      >
        <Icon className="size-5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <CardTitle>{section.title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </div>
      {children}
    </CardHeader>
  );
}
