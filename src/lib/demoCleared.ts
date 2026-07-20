import { ApiError } from '@/lib/errors';
import { api } from '@/lib/api';
import { confirmDemoClearDialog } from '@/components/DemoClearConfirmDialog';

function notifyCatalogChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pos-catalog-changed'));
  }
}

/**
 * If create is blocked by demo (DEMO_MUST_CLEAR), show confirm dialog,
 * clear all demo on yes, then retry create once.
 */
export async function createAfterDemoMutex<T>(
  createFn: () => Promise<T>,
  toast?: (opts: { title: string; description?: string; variant?: string }) => void
): Promise<T> {
  try {
    return await createFn();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'DEMO_MUST_CLEAR') {
      throw error;
    }
    const ok = await confirmDemoClearDialog();
    if (!ok) {
      throw error;
    }
    try {
      await api.clearDemoCatalog();
      notifyCatalogChanged();
      toast?.({
        title: 'Demo catalog cleared',
        description: 'You can add live products, customers, and suppliers now.',
      });
    } catch (clearErr) {
      toast?.({
        title: 'Could not clear demo',
        description:
          clearErr instanceof Error
            ? clearErr.message
            : 'Ask an admin to clear the demo catalog.',
        variant: 'destructive',
      });
      throw clearErr;
    }
    return await createFn();
  }
}
