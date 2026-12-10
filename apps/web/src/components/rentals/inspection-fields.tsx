'use client';

import {
  INSPECTION_RESULT_LABELS,
  type AssetCondition,
  type DocumentInfo,
  type InspectionResult,
} from '@rentflow/types';
import { Button, Field, Input, Label, Select, Textarea } from '@rentflow/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useCallback } from 'react';
import { CONDITION_LABELS } from '@/components/catalog/labels';
import { PhotoUploader } from '@/components/documents/photo-uploader';
import { wholeNumber } from '@/components/pricing/form-issues';
import { CONDITIONS } from './labels';

export interface ChecklistRow {
  /** Identifies the row while it is edited. Not sent. */
  key: number;
  label: string;
  result: InspectionResult;
  notes: string;
}

/** What a person has entered about one unit, as the inputs hold it. */
export interface InspectionDraft {
  odometer: string;
  fuelPercent: string;
  accessories: string;
  readingNotes: string;
  condition: AssetCondition | '';
  checklist: ChecklistRow[];
  photos: DocumentInfo[];
  notes: string;
}

let nextRowKey = 1;

export function newChecklistRow(): ChecklistRow {
  return { key: nextRowKey++, label: '', result: 'OK', notes: '' };
}

export function newInspectionDraft(condition: AssetCondition | '' = ''): InspectionDraft {
  return {
    odometer: '',
    fuelPercent: '',
    accessories: '',
    readingNotes: '',
    condition,
    checklist: [],
    photos: [],
    notes: '',
  };
}

/** Accessories typed with commas or on separate lines, as a list without repeats. */
function accessoryList(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[,\n]/)) {
    const name = part.trim();
    if (name) seen.add(name);
  }
  return [...seen];
}

/**
 * The part of a hand-over or return request that describes one unit. Numbers
 * that cannot be read are passed on as they are, so the schema reports them
 * on their own fields.
 */
export function inspectionBody(draft: InspectionDraft, hasAsset: boolean) {
  const odometer = wholeNumber(draft.odometer);
  const fuelPercent = wholeNumber(draft.fuelPercent);
  const accessories = accessoryList(draft.accessories);
  const readingNotes = draft.readingNotes.trim();
  return {
    readings: {
      ...(odometer !== null ? { odometer } : {}),
      ...(fuelPercent !== null ? { fuelPercent } : {}),
      ...(accessories.length > 0 ? { accessories } : {}),
      ...(readingNotes ? { notes: readingNotes } : {}),
    },
    ...(hasAsset && draft.condition ? { condition: draft.condition } : {}),
    checklist: draft.checklist.map(({ label, result, notes }) => ({ label, result, notes })),
    photoIds: draft.photos.map((photo) => photo.id),
    notes: draft.notes,
  };
}

const RESULTS: readonly InspectionResult[] = ['OK', 'ISSUE', 'NOT_APPLICABLE'];

interface InspectionFieldsProps {
  draft: InspectionDraft;
  /** Applies a change to the latest draft. Uploads finish later, so changes are functions. */
  onChange: (change: (draft: InspectionDraft) => InspectionDraft) => void;
  /** The message for a field of this unit, by its path in the request: "readings.odometer". */
  error: (path: string) => string | undefined;
  /** The booking the photographs belong to. */
  bookingId: string;
  /** What to call the unit, for assistive technology. */
  subject: string;
  /** Only an asset has a condition on record. */
  hasAsset: boolean;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

/** Readings, condition, checklist, photographs, and notes for one unit. */
export function InspectionFields({
  draft,
  onChange,
  error,
  bookingId,
  subject,
  hasAsset,
  disabled = false,
  onBusyChange,
}: InspectionFieldsProps) {
  const set = <K extends keyof InspectionDraft>(key: K, value: InspectionDraft[K]) =>
    onChange((current) => ({ ...current, [key]: value }));
  const setRow = (key: number, patch: Partial<ChecklistRow>) =>
    onChange((current) => ({
      ...current,
      checklist: current.checklist.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }));
  const setPhotos = useCallback(
    (photos: DocumentInfo[]) => onChange((current) => ({ ...current, photos })),
    [onChange],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Odometer (optional)" error={error('readings.odometer')}>
          {(props) => (
            <Input
              inputMode="numeric"
              maxLength={7}
              autoComplete="off"
              disabled={disabled}
              {...props}
              value={draft.odometer}
              onChange={(event) => set('odometer', event.target.value)}
            />
          )}
        </Field>
        <Field label="Fuel % (optional)" hint="0 to 100." error={error('readings.fuelPercent')}>
          {(props) => (
            <Input
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              disabled={disabled}
              {...props}
              value={draft.fuelPercent}
              onChange={(event) => set('fuelPercent', event.target.value)}
            />
          )}
        </Field>
        {hasAsset && (
          <Field label="Condition" error={error('condition')} className="sm:col-span-2">
            {(props) => (
              <Select
                disabled={disabled}
                {...props}
                value={draft.condition}
                onChange={(event) => set('condition', event.target.value as AssetCondition | '')}
              >
                <option value="">Keep what is on record</option>
                {CONDITIONS.map((condition) => (
                  <option key={condition} value={condition}>
                    {CONDITION_LABELS[condition]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>

      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Accessories (optional)"
          hint="Separate them with commas or put each on its own line."
          error={
            error('readings.accessories') ??
            // A single accessory that is too long is reported under its position.
            draft.accessories
              .split(/[,\n]/)
              .map((_, index) => error(`readings.accessories.${index}`))
              .find(Boolean)
          }
        >
          {(props) => (
            <Textarea
              rows={2}
              disabled={disabled}
              {...props}
              value={draft.accessories}
              onChange={(event) => set('accessories', event.target.value)}
            />
          )}
        </Field>
        <Field label="Notes on the readings (optional)" error={error('readings.notes')}>
          {(props) => (
            <Textarea
              rows={2}
              maxLength={500}
              disabled={disabled}
              {...props}
              value={draft.readingNotes}
              onChange={(event) => set('readingNotes', event.target.value)}
            />
          )}
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Checklist</legend>
        {draft.checklist.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing is listed. Add a line for each thing you check, such as tyres, zips, or lenses.
          </p>
        )}
        {draft.checklist.map((row, index) => {
          const name = row.label.trim() || `check ${index + 1}`;
          const labelError = error(`checklist.${index}.label`);
          const notesError = error(`checklist.${index}.notes`);
          return (
            <div
              key={row.key}
              className="grid items-start gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,2fr)_10rem_minmax(0,2fr)_auto]"
            >
              <div className="flex flex-col gap-1">
                <Label htmlFor={`check-${row.key}-label`} className="sr-only">
                  What was checked, line {index + 1}
                </Label>
                <Input
                  id={`check-${row.key}-label`}
                  placeholder="What was checked"
                  maxLength={120}
                  autoComplete="off"
                  disabled={disabled}
                  aria-invalid={Boolean(labelError)}
                  value={row.label}
                  onChange={(event) => setRow(row.key, { label: event.target.value })}
                />
                {labelError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {labelError}
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor={`check-${row.key}-result`} className="sr-only">
                  Result for {name}
                </Label>
                <Select
                  id={`check-${row.key}-result`}
                  disabled={disabled}
                  value={row.result}
                  onChange={(event) =>
                    setRow(row.key, { result: event.target.value as InspectionResult })
                  }
                >
                  {RESULTS.map((result) => (
                    <option key={result} value={result}>
                      {INSPECTION_RESULT_LABELS[result]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`check-${row.key}-notes`} className="sr-only">
                  Notes for {name}
                </Label>
                <Input
                  id={`check-${row.key}-notes`}
                  placeholder="Notes (optional)"
                  maxLength={300}
                  autoComplete="off"
                  disabled={disabled}
                  aria-invalid={Boolean(notesError)}
                  value={row.notes}
                  onChange={(event) => setRow(row.key, { notes: event.target.value })}
                />
                {notesError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {notesError}
                  </p>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                disabled={disabled}
                aria-label={`Remove ${name}`}
                onClick={() =>
                  onChange((current) => ({
                    ...current,
                    checklist: current.checklist.filter((other) => other.key !== row.key),
                  }))
                }
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </div>
          );
        })}
        {error('checklist') && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error('checklist')}
          </p>
        )}
        <div>
          <Button
            variant="outline"
            size="sm"
            disabled={disabled || draft.checklist.length >= 40}
            onClick={() =>
              onChange((current) => ({
                ...current,
                checklist: [...current.checklist, newChecklistRow()],
              }))
            }
          >
            <Plus aria-hidden="true" />
            Add a check
          </Button>
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Photographs</p>
        <PhotoUploader
          bookingId={bookingId}
          subject={subject}
          value={draft.photos}
          onChange={setPhotos}
          disabled={disabled}
          onBusyChange={onBusyChange}
        />
        {error('photoIds') && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error('photoIds')}
          </p>
        )}
      </div>

      <Field label="Notes (optional)" error={error('notes')}>
        {(props) => (
          <Textarea
            rows={2}
            maxLength={1000}
            disabled={disabled}
            {...props}
            value={draft.notes}
            onChange={(event) => set('notes', event.target.value)}
          />
        )}
      </Field>
    </div>
  );
}
