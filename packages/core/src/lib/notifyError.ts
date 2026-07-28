import { toast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';

/** Show a destructive toast for any caught error. */
export function notifyError(
  error: unknown,
  title = 'Error',
  fallback = 'Something went wrong',
) {
  toast({
    variant: 'destructive',
    title,
    description: getErrorMessage(error, fallback),
  });
}
