'use client';

import { SECTIONS, SectionHeader } from './sections';
import { zodResolver } from '@hookform/resolvers/zod';
import type { BranchInfo, HolidayInfo } from '@rentflow/types';
import {
  Alert,
  Button,
  Card,
  CardContent,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '@rentflow/ui';
import { createHolidaySchema, type CreateHolidayInput } from '@rentflow/validation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarOff } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ErrorState, RowsSkeleton } from '@/components/data-state';
import { SubmitButton } from '@/components/submit-button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { errorMessage, reportFormError } from '@/lib/errors';
import { formatCalendarDate } from '@/lib/format';
import { useBranches } from '@/lib/queries';
import { queryKeys } from '@/lib/query-keys';

function HolidayForm({ branches }: { branches: readonly BranchInfo[] | undefined }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof createHolidaySchema>, unknown, CreateHolidayInput>({
    resolver: zodResolver(createHolidaySchema),
    defaultValues: { date: '', name: '', branchId: null },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const holiday = await api.business.holidays.create(values);
      reset();
      toast({ title: 'Holiday added', description: holiday.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.holidays });
    } catch (error) {
      reportFormError(error, setError, {
        fields: ['date', 'name', 'branchId'],
        // A conflict means that date already has a holiday.
        codes: { CONFLICT: 'date' },
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {errors.root?.message && <Alert variant="danger">{errors.root.message}</Alert>}
      <div className="grid items-start gap-4 md:grid-cols-[11rem_1fr_14rem_auto]">
        <Field label="Date" error={errors.date?.message}>
          {(control) => <Input type="date" {...control} {...register('date')} />}
        </Field>
        <Field label="Name" error={errors.name?.message}>
          {(control) => (
            <Input autoComplete="off" maxLength={80} {...control} {...register('name')} />
          )}
        </Field>
        <Field label="Branch" error={errors.branchId?.message}>
          {(control) => (
            <Select
              {...control}
              {...register('branchId', {
                setValueAs: (value: string | null) => (value ? value : null),
              })}
            >
              <option value="">All branches</option>
              {branches
                ?.filter((branch) => branch.status === 'ACTIVE')
                .map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {/* Lines the button up with the inputs, which sit under a label. */}
        <SubmitButton pending={isSubmitting} className="md:mt-[1.375rem]">
          Add holiday
        </SubmitButton>
      </div>
    </form>
  );
}

export function HolidaysCard({ canManage }: { canManage: boolean }) {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [removing, setRemoving] = useState<HolidayInfo | null>(null);

  const holidays = useQuery({
    queryKey: queryKeys.holidays,
    queryFn: ({ signal }) => api.business.holidays.list({ signal }),
    // "YYYY-MM-DD" sorts correctly as text.
    select: (list) => [...list].sort((a, b) => a.date.localeCompare(b.date)),
  });
  // Branch names are only available to people who may see branches.
  const branches = useBranches({ enabled: can('branches.read') });

  const remove = useMutation({
    mutationFn: (holiday: HolidayInfo) => api.business.holidays.remove(holiday.id),
    onSuccess: async (_result, holiday) => {
      setRemoving(null);
      toast({ title: 'Holiday deleted', description: holiday.name });
      await queryClient.invalidateQueries({ queryKey: queryKeys.holidays });
    },
  });

  function closeDialog() {
    setRemoving(null);
    remove.reset();
  }

  function branchName(branchId: string | null): string {
    if (branchId === null) return 'All branches';
    return branches.data?.find((branch) => branch.id === branchId)?.name ?? 'One branch';
  }

  return (
    <Card id={SECTIONS.holidays.id} className="scroll-mt-24">
      <SectionHeader
        section={SECTIONS.holidays}
        description="Dates on which the business, or one branch, is closed."
      />

      {canManage && (
        <CardContent className="border-b border-border">
          <HolidayForm branches={branches.data} />
        </CardContent>
      )}

      {holidays.isPending ? (
        <RowsSkeleton label="Loading holidays" rows={3} />
      ) : holidays.isError ? (
        <ErrorState
          subject="the holidays"
          error={holidays.error}
          onRetry={() => void holidays.refetch()}
          retrying={holidays.isFetching}
        />
      ) : holidays.data.length === 0 ? (
        <EmptyState
          icon={<CalendarOff />}
          title="No holidays"
          description="Holidays you add are listed here."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Branch</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {holidays.data.map((holiday) => (
              <TableRow key={holiday.id}>
                <TableCell className="whitespace-nowrap">
                  {formatCalendarDate(holiday.date)}
                </TableCell>
                <TableCell className="font-medium">{holiday.name}</TableCell>
                <TableCell>{branchName(holiday.branchId)}</TableCell>
                {canManage && (
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive"
                      aria-label={`Delete ${holiday.name}`}
                      onClick={() => setRemoving(holiday)}
                    >
                      Delete
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <ConfirmDialog
        open={removing !== null}
        destructive
        title="Delete this holiday?"
        description={
          removing
            ? `${removing.name} on ${formatCalendarDate(removing.date)} will be removed.`
            : 'The holiday will be removed.'
        }
        confirmLabel="Delete holiday"
        pending={remove.isPending}
        error={remove.isError ? errorMessage(remove.error) : undefined}
        onCancel={closeDialog}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </Card>
  );
}
