import { api } from '@/lib/api';

type ToastFn = (props: {
  title?: string;
  description?: string;
  variant?: 'default' | 'destructive';
}) => unknown;

/**
 * Soft day-close gate for mutating a record by its own business date.
 * Fetches getDayCloseStatus(dateKey); blocks non-admins when that date is closed.
 * Returns true if the mutation may proceed.
 */
export async function assertRecordDateOpen(
  dateKey: string,
  isAdmin: boolean,
  toast: ToastFn,
  options?: { enableDayClose?: boolean; actionLabel?: string }
): Promise<boolean> {
  if (options?.enableDayClose === false) return true;
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return true;

  const action = options?.actionLabel || 'This action';
  let closed = false;
  try {
    const res = (await api.getDayCloseStatus(dateKey)) as { closed?: boolean };
    closed = !!res?.closed;
  } catch {
    // Fail closed — treat unknown as closed so money UIs block until status loads.
    closed = true;
  }

  if (!closed) return true;

  if (!isAdmin) {
    toast({
      title: 'Day already closed',
      description: `${action} is blocked until an admin reopens Day Close for ${dateKey}.`,
      variant: 'destructive',
    });
    return false;
  }

  toast({
    title: 'Day already closed',
    description: `${action} will still run — reopen Day Close for ${dateKey} if needed.`,
  });
  return true;
}
