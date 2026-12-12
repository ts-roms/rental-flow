'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  RadioGroup,
} from '@rentflow/ui';
import { Monitor, Moon, Palette, Sun } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import {
  applyPreference,
  currentPreference,
  subscribeToTheme,
  type ThemePreference,
} from '@/lib/theme';

const OPTIONS: readonly { value: ThemePreference; label: React.ReactNode }[] = [
  {
    value: 'system',
    label: (
      <span className="flex items-center gap-1.5">
        <Monitor aria-hidden="true" className="size-4" />
        System
      </span>
    ),
  },
  {
    value: 'light',
    label: (
      <span className="flex items-center gap-1.5">
        <Sun aria-hidden="true" className="size-4" />
        Light
      </span>
    ),
  },
  {
    value: 'dark',
    label: (
      <span className="flex items-center gap-1.5">
        <Moon aria-hidden="true" className="size-4" />
        Dark
      </span>
    ),
  },
];

/** The person's own choice of light or dark, kept in this browser. */
export function AppearanceCard() {
  const preference = useSyncExternalStore(
    subscribeToTheme,
    currentPreference,
    () => 'system' as const,
  );
  return (
    <Card>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-chart-violet/15 text-chart-violet"
        >
          <Palette className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            How RentFlow looks for you in this browser. System follows your device’s light or dark
            setting. Nobody else is affected.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <RadioGroup
          legend="Theme"
          layout="segmented"
          options={OPTIONS}
          value={preference}
          onChange={applyPreference}
        />
      </CardContent>
    </Card>
  );
}
