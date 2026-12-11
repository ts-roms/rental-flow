'use client';

import { themeInitScript } from '@/lib/theme';

/**
 * Sets the theme class on <html> before first paint.
 *
 * In the HTML the server sends, this is an ordinary script and runs at once.
 * When React draws it in the browser instead (it does on not-found and error
 * pages) the script could never run, and React reports a script it cannot run
 * as an error; there it is marked as plain data, which is all it then is. The
 * theme is already set by that point.
 */
export function ThemeScript() {
  return (
    <script
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: themeInitScript }}
    />
  );
}
