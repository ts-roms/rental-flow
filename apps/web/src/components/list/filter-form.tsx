'use client';

import { Button, Input, Label, Select } from '@rentflow/ui';
import { Search } from 'lucide-react';
import { useId, type FormEvent, type ReactNode } from 'react';

export const SEARCH_MAX_LENGTH = 80;

interface FilterFormProps {
  /** Changes whenever the applied filters change, so the controls follow back/forward navigation. */
  resetKey: string;
  /** Receives a reader for the submitted controls, by name. Missing controls read as "". */
  onApply: (read: (name: string) => string) => void;
  /** Shows the Clear button. */
  filtered: boolean;
  onClear: () => void;
  /** Leave the Search button out when the form holds only selects, which apply themselves. */
  searchable?: boolean;
  children: ReactNode;
}

export function FilterForm({
  resetKey,
  onApply,
  filtered,
  onClear,
  searchable = true,
  children,
}: FilterFormProps) {
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onApply((name) => {
      const value = form.get(name);
      return typeof value === 'string' ? value.trim() : '';
    });
  }

  return (
    <form
      key={resetKey}
      onSubmit={onSubmit}
      role="search"
      className="flex flex-wrap items-end gap-3 border-b border-border p-5"
    >
      {children}
      {searchable && (
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Search
        </Button>
      )}
      {filtered && (
        <Button variant="ghost" onClick={onClear}>
          Clear
        </Button>
      )}
    </form>
  );
}

export function SearchInput({
  defaultValue,
  placeholder,
}: {
  defaultValue: string;
  placeholder: string;
}) {
  const id = useId();
  return (
    <div className="flex basis-full flex-col gap-1.5 sm:max-w-xs sm:flex-1 sm:basis-48">
      <Label htmlFor={id}>Search</Label>
      <Input
        id={id}
        name="q"
        type="search"
        defaultValue={defaultValue}
        maxLength={SEARCH_MAX_LENGTH}
        placeholder={placeholder}
        autoComplete="off"
      />
    </div>
  );
}

interface FilterSelectProps {
  name: string;
  label: string;
  defaultValue: string | undefined;
  /** The option that removes the filter, for example "All statuses". */
  allLabel: string;
  options: readonly { value: string; label: string }[];
  disabled?: boolean;
}

/** A filter that applies as soon as a choice is made, keeping any text typed so far. */
export function FilterSelect({
  name,
  label,
  defaultValue,
  allLabel,
  options,
  disabled,
}: FilterSelectProps) {
  const id = useId();
  return (
    <div className="flex basis-full flex-col gap-1.5 sm:w-44 sm:basis-auto">
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        name={name}
        // Options that arrive after the first render must not leave the applied filter unselected.
        key={options.length}
        defaultValue={defaultValue ?? ''}
        disabled={disabled}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </div>
  );
}
