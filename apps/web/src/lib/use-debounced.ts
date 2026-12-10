'use client';

import { useEffect, useState } from 'react';

/**
 * The value as it was once it stopped changing for `delayMs`. Pass text or a
 * number: an object is a new value on every render and would never settle.
 */
export function useDebounced<T extends string | number | boolean>(value: T, delayMs = 400): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
