'use client';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  RadioGroup,
} from '@rentflow/ui';
import { Monitor, Moon, Sun } from 'lucide-react';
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
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          How RentFlow looks for you in this browser. System follows your device’s light or dark
          setting. Nobody else is affected.
        </CardDescription>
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
