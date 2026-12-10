'use client';

import type { AttributeDefinition } from '@rentflow/types';
import { Checkbox, Field, Input, Select } from '@rentflow/ui';
import { useId } from 'react';
import type { AttributeDraft, AttributeDraftValue } from './use-attribute-draft';

interface ControlProps {
  definition: AttributeDefinition;
  value: AttributeDraftValue | undefined;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: AttributeDraftValue) => void;
}

function FieldLabel({ definition }: { definition: AttributeDefinition }) {
  return (
    <>
      {definition.label}
      {definition.isRequired && (
        <span className="text-destructive" title="Required">
          {' *'}
        </span>
      )}
    </>
  );
}

/** Yes/no and several-choice attributes are groups of checkboxes, which a single label cannot name. */
function CheckboxControl({ definition, value, error, disabled, onChange }: ControlProps) {
  const baseId = useId();
  const describedBy =
    [definition.helpText && `${baseId}-hint`, error && `${baseId}-error`]
      .filter(Boolean)
      .join(' ') || undefined;
  const selected = Array.isArray(value) ? value : [];

  return (
    <fieldset className="flex flex-col gap-1.5" aria-describedby={describedBy}>
      <legend className="mb-1.5 text-sm font-medium leading-none">
        <FieldLabel definition={definition} />
      </legend>
      {definition.dataType === 'BOOLEAN' ? (
        <div className="flex h-9 items-center gap-2">
          <Checkbox
            id={`${baseId}-yes`}
            checked={value === true}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
          />
          <label htmlFor={`${baseId}-yes`} className="text-sm">
            Yes
          </label>
        </div>
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-2 py-1">
          {definition.options.map((option, index) => (
            <div key={option} className="flex items-center gap-2">
              <Checkbox
                id={`${baseId}-${index}`}
                checked={selected.includes(option)}
                disabled={disabled}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, option]
                      : selected.filter((item) => item !== option),
                  )
                }
              />
              <label htmlFor={`${baseId}-${index}`} className="text-sm">
                {option}
              </label>
            </div>
          ))}
        </div>
      )}
      {definition.helpText && (
        <p id={`${baseId}-hint`} className="text-xs text-muted-foreground">
          {definition.helpText}
        </p>
      )}
      {error && (
        <p id={`${baseId}-error`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function AttributeControl(props: ControlProps) {
  const { definition, value, error, disabled, onChange } = props;
  if (definition.dataType === 'BOOLEAN' || definition.dataType === 'MULTI_SELECT') {
    return <CheckboxControl {...props} />;
  }
  const text = typeof value === 'string' ? value : '';
  const shared = { disabled, 'aria-required': definition.isRequired };

  return (
    <Field
      label={<FieldLabel definition={definition} />}
      hint={definition.helpText || undefined}
      error={error}
    >
      {(control) => {
        switch (definition.dataType) {
          case 'SELECT':
            return (
              <Select
                value={text}
                onChange={(event) => onChange(event.target.value)}
                {...shared}
                {...control}
              >
                <option value="">{definition.isRequired ? 'Choose…' : 'Not set'}</option>
                {/* A stored choice that was later removed from the options stays visible. */}
                {text && !definition.options.includes(text) && <option value={text}>{text}</option>}
                {definition.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            );
          case 'NUMBER':
            return (
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={definition.validation.min}
                  max={definition.validation.max}
                  value={text}
                  onChange={(event) => onChange(event.target.value)}
                  {...shared}
                  {...control}
                />
                {definition.unit && (
                  <span className="shrink-0 text-sm text-muted-foreground">{definition.unit}</span>
                )}
              </div>
            );
          case 'DATE':
            return (
              <Input
                type="date"
                value={text}
                onChange={(event) => onChange(event.target.value)}
                {...shared}
                {...control}
              />
            );
          default:
            return (
              <Input
                autoComplete="off"
                maxLength={definition.validation.maxLength}
                value={text}
                onChange={(event) => onChange(event.target.value)}
                {...shared}
                {...control}
              />
            );
        }
      }}
    </Field>
  );
}

/**
 * Inputs for a record's dynamic attributes, one per definition, with the
 * control chosen by the attribute's data type. Used by products (PRODUCT
 * scope) and by assets and resources (ASSET scope).
 */
export function AttributeFields({
  draft,
  disabled = false,
}: {
  draft: AttributeDraft;
  disabled?: boolean;
}) {
  if (draft.definitions.length === 0) return null;
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      {draft.definitions.map((definition) => (
        <AttributeControl
          key={definition.id}
          definition={definition}
          value={draft.values[definition.key]}
          error={draft.errors[definition.key]}
          disabled={disabled}
          onChange={(value) => draft.set(definition.key, value)}
        />
      ))}
    </div>
  );
}

/** A stored attribute value as text, for read-only views. */
export function formatAttributeValue(
  definition: AttributeDefinition,
  value: string | number | boolean | string[] | undefined,
): string {
  if (value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : '—';
  return definition.unit ? `${value} ${definition.unit}` : String(value);
}
