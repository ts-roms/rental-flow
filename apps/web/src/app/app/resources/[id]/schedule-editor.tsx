'use client';

import { ApiError } from '@rentflow/sdk';
import type { ResourceDetail, ScheduleWindow } from '@rentflow/types';
import { Alert, Button, Input, Spinner, useToast } from '@rentflow/ui';
import { clockToMinutes, minutesToClock, resourceScheduleSchema } from '@rentflow/validation';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';

/** 0 = Monday … 6 = Sunday, as the API numbers them. */
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const END_OF_DAY = 24 * 60;
const CLOCK = /^\d{2}:\d{2}$/;

interface Row {
  /** Stable across edits, so inputs keep their focus when a row above is removed. */
  id: number;
  dayOfWeek: number;
  opens: string;
  closes: string;
  /** Text while editing; checked as a whole number on save. */
  slotMinutes: string;
}

type RowErrors = Partial<Record<'opens' | 'closes' | 'slotMinutes', string>>;

function toRows(schedule: readonly ScheduleWindow[]): Row[] {
  return schedule.map((window, index) => ({
    id: index,
    dayOfWeek: window.dayOfWeek,
    opens: window.opens,
    closes: window.closes,
    slotMinutes: String(window.slotMinutes),
  }));
}

/** A sensible next window for a day: after the last one, or the working day when it has none. */
function nextWindow(rows: readonly Row[], dayOfWeek: number, id: number): Row {
  const last = rows.filter((row) => row.dayOfWeek === dayOfWeek && CLOCK.test(row.closes)).at(-1);
  if (!last) return { id, dayOfWeek, opens: '08:00', closes: '17:00', slotMinutes: '60' };
  const opens = Math.min(clockToMinutes(last.closes), END_OF_DAY - 60);
  return {
    id,
    dayOfWeek,
    opens: minutesToClock(opens),
    closes: minutesToClock(Math.min(opens + 60, END_OF_DAY)),
    slotMinutes: last.slotMinutes,
  };
}

/** Maps an issue path such as ["windows", 2, "closes"] onto the row it concerns. */
function placeIssue(
  errors: Map<number, RowErrors>,
  rows: readonly Row[],
  path: readonly PropertyKey[],
  message: string,
): boolean {
  const [root, index, field] = path;
  const row = root === 'windows' && typeof index === 'number' ? rows[index] : undefined;
  if (!row) return false;
  const key = field === 'closes' || field === 'slotMinutes' ? field : 'opens';
  const current = errors.get(row.id) ?? {};
  if (!current[key]) errors.set(row.id, { ...current, [key]: message });
  return true;
}

export function ScheduleEditor({
  resource,
  canManage,
}: {
  resource: ResourceDetail;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const baseId = useId();
  const [rows, setRows] = useState(() => toRows(resource.schedule));
  const [nextId, setNextId] = useState(resource.schedule.length);
  const [errors, setErrors] = useState<Map<number, RowErrors>>(new Map());
  const [message, setMessage] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  function change(next: Row[]) {
    setRows(next);
    setDirty(true);
    setMessage(null);
  }

  function update(id: number, patch: Partial<Row>) {
    change(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setErrors((current) => {
      if (!current.has(id)) return current;
      const rest = new Map(current);
      rest.delete(id);
      return rest;
    });
  }

  async function save() {
    const parsed = resourceScheduleSchema.safeParse({
      windows: rows.map((row) => ({
        dayOfWeek: row.dayOfWeek,
        opens: row.opens.trim(),
        closes: row.closes.trim(),
        slotMinutes: /^\d+$/.test(row.slotMinutes.trim()) ? Number(row.slotMinutes) : Number.NaN,
      })),
    });
    if (!parsed.success) {
      const placed = new Map<number, RowErrors>();
      const general: string[] = [];
      for (const issue of parsed.error.issues) {
        const text =
          issue.path.at(-1) === 'slotMinutes' && issue.code === 'invalid_type'
            ? 'Enter whole minutes'
            : issue.message;
        if (!placeIssue(placed, rows, issue.path, text)) general.push(text);
      }
      setErrors(placed);
      setMessage(general[0] ?? 'Some windows need attention. See the messages next to them.');
      return;
    }

    setSaving(true);
    setErrors(new Map());
    setMessage(null);
    try {
      const saved = await api.resources.setSchedule(resource.id, parsed.data);
      queryClient.setQueryData(queryKeys.catalog.resource(saved.id), saved);
      setRows(toRows(saved.schedule));
      setNextId(saved.schedule.length);
      setDirty(false);
      toast({ title: 'Schedule saved', description: resource.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.catalog.all });
    } catch (error) {
      const placed = new Map<number, RowErrors>();
      if (error instanceof ApiError) {
        for (const detail of error.details) {
          const path = (detail.path ?? '')
            .split('.')
            .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
          placeIssue(placed, rows, path, detail.message);
        }
      }
      setErrors(placed);
      setMessage(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {rows.length === 0 && (
        <Alert variant="info" title="Follows business hours">
          With no windows of its own, this resource can be booked whenever the business is open.
          {canManage && ' Add windows to give it its own hours and slot length.'}
        </Alert>
      )}
      {message && <Alert variant="danger">{message}</Alert>}

      <fieldset disabled={!canManage || saving} className="min-w-0">
        <legend className="sr-only">Weekly schedule</legend>
        <ul className="divide-y divide-border">
          {DAYS.map((day, dayOfWeek) => {
            const windows = rows.filter((row) => row.dayOfWeek === dayOfWeek);
            return (
              <li key={day} className="grid gap-3 py-3 sm:grid-cols-[7rem_1fr_auto] sm:items-start">
                <span className="text-sm font-medium sm:pt-2">{day}</span>
                <div className="flex flex-col gap-2">
                  {windows.length === 0 && (
                    <span className="text-sm text-muted-foreground sm:pt-2">
                      {rows.length === 0 ? 'Business hours' : 'Closed'}
                    </span>
                  )}
                  {windows.map((row, position) => {
                    const rowErrors = errors.get(row.id) ?? {};
                    const id = `${baseId}-${row.id}`;
                    const name = `${day} window ${position + 1}`;
                    const problems = Object.values(rowErrors);
                    return (
                      <div key={row.id} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            aria-label={`${name}: opens`}
                            aria-invalid={Boolean(rowErrors.opens)}
                            aria-describedby={problems.length > 0 ? `${id}-errors` : undefined}
                            className="w-20 tabular-nums"
                            inputMode="numeric"
                            placeholder="08:00"
                            maxLength={5}
                            value={row.opens}
                            onChange={(event) => update(row.id, { opens: event.target.value })}
                          />
                          <span className="text-sm text-muted-foreground">to</span>
                          <Input
                            aria-label={`${name}: closes`}
                            aria-invalid={Boolean(rowErrors.closes)}
                            aria-describedby={problems.length > 0 ? `${id}-errors` : undefined}
                            className="w-20 tabular-nums"
                            inputMode="numeric"
                            placeholder="17:00"
                            maxLength={5}
                            value={row.closes}
                            onChange={(event) => update(row.id, { closes: event.target.value })}
                          />
                          <span className="text-sm text-muted-foreground">in slots of</span>
                          <Input
                            aria-label={`${name}: slot length in minutes`}
                            aria-invalid={Boolean(rowErrors.slotMinutes)}
                            aria-describedby={problems.length > 0 ? `${id}-errors` : undefined}
                            className="w-20 tabular-nums"
                            type="number"
                            min={5}
                            max={1440}
                            step={5}
                            value={row.slotMinutes}
                            onChange={(event) =>
                              update(row.id, { slotMinutes: event.target.value })
                            }
                          />
                          <span className="text-sm text-muted-foreground">minutes</span>
                          {canManage && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Remove ${name}`}
                              onClick={() => change(rows.filter((other) => other.id !== row.id))}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                        {problems.length > 0 && (
                          <p
                            id={`${id}-errors`}
                            role="alert"
                            className="text-xs font-medium text-destructive"
                          >
                            {problems.join(' · ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
                {canManage && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Add a window on ${day}`}
                    onClick={() => {
                      change([...rows, nextWindow(rows, dayOfWeek, nextId)]);
                      setNextId(nextId + 1);
                    }}
                  >
                    <Plus aria-hidden="true" />
                    Add window
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            Times are in the branch&apos;s local time, as 24-hour HH:MM. Use 24:00 for the end of
            the day. Windows on a day must not overlap, and each must divide into whole slots.
          </p>
          <div className="flex gap-2">
            {rows.length > 0 && (
              <Button variant="outline" disabled={saving} onClick={() => change([])}>
                Clear all
              </Button>
            )}
            <Button disabled={saving || !dirty} onClick={() => void save()}>
              {saving && <Spinner />}
              Save schedule
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
