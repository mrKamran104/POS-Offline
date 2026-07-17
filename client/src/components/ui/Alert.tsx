import { ReactNode } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

export function Alert({ type, children }: { type: 'success' | 'error'; children: ReactNode }) {
  const Icon = type === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div className={type === 'success' ? 'alert-success' : 'alert-error'}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}
