import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type Resolver = (confirmed: boolean) => void;

let pendingResolve: Resolver | null = null;
let notifyOpen: ((open: boolean) => void) | null = null;

/** Promise-based confirm used before wiping the demo catalog. */
export function confirmDemoClearDialog(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    if (pendingResolve) {
      pendingResolve(false);
    }
    pendingResolve = resolve;
    notifyOpen?.(true);
  });
}

function settle(confirmed: boolean) {
  const resolve = pendingResolve;
  pendingResolve = null;
  notifyOpen?.(false);
  resolve?.(confirmed);
}

/** Mount once near app root (next to Toaster). */
export function DemoClearConfirmDialog() {
  const [open, setOpen] = useState(false);
  const confirmedRef = useRef(false);

  useEffect(() => {
    notifyOpen = setOpen;
    return () => {
      notifyOpen = null;
      if (pendingResolve) {
        pendingResolve(false);
        pendingResolve = null;
      }
    };
  }, []);

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          confirmedRef.current = false;
          setOpen(true);
          return;
        }
        const ok = confirmedRef.current;
        confirmedRef.current = false;
        settle(ok);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Clear demo catalog?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                Demo is still loaded. Live products, customers, or suppliers can only be added after
                the sample catalog is removed.
              </p>
              <p>
                This deletes all demo items, customers, suppliers, and related demo sales /
                purchases / returns. This cannot be undone.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => {
              confirmedRef.current = true;
            }}
          >
            Clear demo
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
