import type {
  AttributeDataType,
  AttributeScope,
  AttributeValidation,
  AttributeValue,
  AttributeValues,
} from '@rentflow/types';

/** The parts of an attribute definition that validation needs. */
export interface AttributeRule {
  key: string;
  label: string;
  dataType: AttributeDataType;
  scope: AttributeScope;
  isRequired: boolean;
  options: readonly string[];
  validation: AttributeValidation;
}

export interface AttributeIssue {
  /** The attribute key, for mapping the message onto a form field. */
  key: string;
  message: string;
}

export type AttributeResult =
  { ok: true; values: AttributeValues } | { ok: false; issues: AttributeIssue[] };

const MAX_TEXT_LENGTH = 2000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && value.trim() === '') ||
  (Array.isArray(value) && value.length === 0);

/** Checks one value against its rule. Returns the cleaned value or a message. */
function check(rule: AttributeRule, raw: unknown): { value: AttributeValue } | { message: string } {
  switch (rule.dataType) {
    case 'TEXT': {
      if (typeof raw !== 'string') return { message: 'Enter text' };
      const value = raw.trim();
      const limit = Math.min(rule.validation.maxLength ?? MAX_TEXT_LENGTH, MAX_TEXT_LENGTH);
      if (value.length > limit) return { message: `Use at most ${limit} characters` };
      return { value };
    }
    case 'NUMBER': {
      // A numeric string is accepted so CSV imports and form inputs need no special handling.
      const value =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw.trim())
            ? Number(raw.trim())
            : Number.NaN;
      if (!Number.isFinite(value)) return { message: 'Enter a number' };
      const { min, max } = rule.validation;
      if (min !== undefined && value < min) return { message: `Must be ${min} or more` };
      if (max !== undefined && value > max) return { message: `Must be ${max} or less` };
      return { value };
    }
    case 'BOOLEAN': {
      if (typeof raw === 'boolean') return { value: raw };
      if (typeof raw === 'string') {
        const text = raw.trim().toLowerCase();
        if (['true', 'yes', '1'].includes(text)) return { value: true };
        if (['false', 'no', '0'].includes(text)) return { value: false };
      }
      return { message: 'Choose yes or no' };
    }
    case 'DATE': {
      if (typeof raw !== 'string' || !isRealDate(raw.trim())) {
        return { message: 'Enter a date as YYYY-MM-DD' };
      }
      return { value: raw.trim() };
    }
    case 'SELECT': {
      if (typeof raw !== 'string' || !rule.options.includes(raw.trim())) {
        return { message: `Choose one of: ${rule.options.join(', ')}` };
      }
      return { value: raw.trim() };
    }
    case 'MULTI_SELECT': {
      // "A; B" from a CSV cell is the same as ["A", "B"].
      const list =
        typeof raw === 'string'
          ? raw
              .split(';')
              .map((part) => part.trim())
              .filter(Boolean)
          : raw;
      if (!Array.isArray(list) || !list.every((item): item is string => typeof item === 'string')) {
        return { message: 'Choose from the list' };
      }
      const unique = [...new Set(list.map((item) => item.trim()))];
      const unknown = unique.filter((item) => !rule.options.includes(item));
      if (unknown.length > 0) return { message: `Not in the list: ${unknown.join(', ')}` };
      // Stored in the order the options are defined, so equal sets compare equal.
      return { value: rule.options.filter((option) => unique.includes(option)) };
    }
  }
}

/**
 * Validates attribute values against the definitions of a category.
 *
 * - Only rules of the given scope apply.
 * - A key with no rule is refused: a typo must not be stored silently.
 * - An empty value means "not set" and is dropped; it is an error only when
 *   the attribute is required.
 *
 * Pure and deterministic, so the API and the forms share it.
 */
export function validateAttributeValues(
  rules: readonly AttributeRule[],
  scope: AttributeScope,
  input: Readonly<Record<string, unknown>>,
): AttributeResult {
  const applicable = rules.filter((rule) => rule.scope === scope);
  const byKey = new Map(applicable.map((rule) => [rule.key, rule]));
  const issues: AttributeIssue[] = [];
  const values: AttributeValues = {};

  for (const key of Object.keys(input)) {
    if (!byKey.has(key) && !isEmpty(input[key])) {
      issues.push({ key, message: 'This category has no such attribute' });
    }
  }
  for (const rule of applicable) {
    const raw = input[rule.key];
    if (isEmpty(raw)) {
      if (rule.isRequired) issues.push({ key: rule.key, message: `${rule.label} is required` });
      continue;
    }
    const result = check(rule, raw);
    if ('message' in result) issues.push({ key: rule.key, message: result.message });
    else if (!isEmpty(result.value)) values[rule.key] = result.value;
    else if (rule.isRequired) issues.push({ key: rule.key, message: `${rule.label} is required` });
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, values };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * Parses RFC 4180 CSV: quoted fields, doubled quotes, and line breaks inside
 * quotes. Rows that are entirely empty are skipped. A leading byte-order mark
 * (which Excel writes) is ignored.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.startsWith('﻿') ? text.slice(1) : text;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === ',') {
      endField();
    } else if (char === '\n') {
      endRow();
    } else if (char === '\r') {
      if (source[index + 1] === '\n') index += 1;
      endRow();
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Writes one CSV cell. A value a spreadsheet would run as a formula is
 * prefixed with an apostrophe, so exported data cannot execute on opening.
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
): string {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
