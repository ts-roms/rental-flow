'use client';

import { Button, Input } from '@rentflow/ui';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';

interface StringListInputProps {
  /** Names the list for assistive technology and the Add button: "document", "option". */
  itemLabel: string;
  value: readonly string[];
  onChange: (value: string[]) => void;
  maxLength: number;
  placeholder?: string;
  disabled?: boolean;
  error?: string;
}

/** A short list of text entries that are added one at a time and removed individually. */
export function StringListInput({
  itemLabel,
  value,
  onChange,
  maxLength,
  placeholder,
  disabled = false,
  error,
}: StringListInputProps) {
  const id = useId();
  const [entry, setEntry] = useState('');

  function add() {
    const text = entry.trim();
    if (!text) return;
    if (!value.includes(text)) onChange([...value, text]);
    setEntry('');
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((item) => (
            <li
              key={item}
              className="flex items-center gap-1 rounded-md border border-border bg-muted py-0.5 pl-2.5 pr-1 text-sm"
            >
              {item}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${item}`}
                onClick={() => onChange(value.filter((other) => other !== item))}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id={id}
          aria-label={`New ${itemLabel}`}
          aria-invalid={Boolean(error)}
          value={entry}
          maxLength={maxLength}
          placeholder={placeholder}
          autoComplete="off"
          disabled={disabled}
          onChange={(event) => setEntry(event.target.value)}
          onKeyDown={(event) => {
            // Enter adds the entry instead of submitting the surrounding form.
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button variant="outline" onClick={add} disabled={disabled || entry.trim() === ''}>
          <Plus aria-hidden="true" />
          Add {itemLabel}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
