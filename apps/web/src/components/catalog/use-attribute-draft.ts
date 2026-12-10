'use client';

import { ApiError } from '@rentflow/sdk';
import type { AttributeDefinition, AttributeScope, AttributeValues } from '@rentflow/types';
import { validateAttributeValues } from '@rentflow/validation';
import { useMemo, useState } from 'react';

/** What the inputs hold: text for everything typed, a flag for yes/no, a list for several choices. */
export type AttributeDraftValue = string | boolean | string[];

const SERVER_PATH_PREFIX = 'attributes.';

function toDraft(values: AttributeValues): Record<string, AttributeDraftValue> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === 'number' ? String(value) : value,
    ]),
  );
}

export interface AttributeDraft {
  /** The definitions of the scope being edited, in display order. */
  definitions: readonly AttributeDefinition[];
  values: Readonly<Record<string, AttributeDraftValue>>;
  errors: Readonly<Record<string, string>>;
  set: (key: string, value: AttributeDraftValue) => void;
  /** Checks the draft. Returns the cleaned values, or null after putting messages on the fields. */
  validate: () => AttributeValues | null;
  /** Places `attributes.<key>` errors from a failed request. Returns true when any was placed. */
  applyServerErrors: (error: unknown) => boolean;
}

/**
 * Holds the values of a record's dynamic attributes while a form is open, and
 * validates them with the same rules the API applies.
 */
export function useAttributeDraft(
  allDefinitions: readonly AttributeDefinition[],
  scope: AttributeScope,
  initial: AttributeValues,
): AttributeDraft {
  const [values, setValues] = useState(() => toDraft(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const definitions = useMemo(
    () => allDefinitions.filter((definition) => definition.scope === scope),
    [allDefinitions, scope],
  );

  return {
    definitions,
    values,
    errors,
    set(key, value) {
      setValues((current) => ({ ...current, [key]: value }));
      setErrors((current) => {
        if (!(key in current)) return current;
        const { [key]: _cleared, ...rest } = current;
        return rest;
      });
    },
    validate() {
      // Values typed for another category's attributes are left behind, not sent.
      const input = Object.fromEntries(
        definitions.map((definition) => [definition.key, values[definition.key]]),
      );
      const result = validateAttributeValues(definitions, scope, input);
      if (result.ok) {
        setErrors({});
        return result.values;
      }
      setErrors(Object.fromEntries(result.issues.map((issue) => [issue.key, issue.message])));
      return null;
    },
    applyServerErrors(error) {
      if (!(error instanceof ApiError)) return false;
      const placed = Object.fromEntries(
        error.details.flatMap((detail) =>
          detail.path?.startsWith(SERVER_PATH_PREFIX)
            ? [[detail.path.slice(SERVER_PATH_PREFIX.length), detail.message]]
            : [],
        ),
      );
      if (Object.keys(placed).length === 0) return false;
      setErrors(placed);
      return true;
    },
  };
}
