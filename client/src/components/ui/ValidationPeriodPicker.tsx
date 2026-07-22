import { useEffect, useState } from 'react';

export const MIN_VALIDATION_DAYS = 1;
export const MAX_VALIDATION_DAYS = 365;

const PRESETS = [
  { days: 1, label: '1d' },
  { days: 7, label: '7d' },
  { days: 14, label: '14d' },
  { days: 30, label: '30d' },
  { days: 90, label: '90d' },
  { days: 180, label: '180d' },
  { days: 365, label: '1 yr' },
] as const;

function clampDays(n: number) {
  if (!Number.isFinite(n)) return 30;
  return Math.min(MAX_VALIDATION_DAYS, Math.max(MIN_VALIDATION_DAYS, Math.round(n)));
}

function formatDuration(days: number) {
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  if (days === 30) return 'about 1 month';
  if (days < 365) {
    const months = Math.round(days / 30);
    return months === 1 ? 'about 1 month' : `about ${months} months`;
  }
  return '1 year';
}

type Props = {
  value: number;
  onChange: (days: number) => void;
  label?: string;
  /** When set, shows “extends until …” from this date + value days */
  fromDate?: string | Date | null;
  id?: string;
  /** Extra help under the control */
  hint?: string;
};

export function ValidationPeriodPicker({
  value,
  onChange,
  label = 'Validation period',
  fromDate,
  id = 'validation-period',
  hint,
}: Props) {
  const days = clampDays(value);
  const [draft, setDraft] = useState(String(days));

  useEffect(() => {
    setDraft(String(clampDays(value)));
  }, [value]);

  const until = fromDate
    ? new Date(new Date(fromDate).getTime() + days * 24 * 60 * 60 * 1000)
    : new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const commit = (raw: string) => {
    const parsed = Number(raw);
    const next = clampDays(Number.isFinite(parsed) ? parsed : days);
    setDraft(String(next));
    onChange(next);
    return next;
  };

  const setDays = (n: number) => {
    const next = clampDays(n);
    setDraft(String(next));
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <label className="label" htmlFor={id}>
        {label}
      </label>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick period presets">
        {PRESETS.map((p) => {
          const selected = days === p.days;
          return (
            <button
              key={p.days}
              type="button"
              onClick={() => setDays(p.days)}
              className={
                selected
                  ? 'rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm ring-2 ring-brand-500/30'
                  : 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-sm hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700'
              }
              aria-pressed={selected}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <input
            id={id}
            type="number"
            min={MIN_VALIDATION_DAYS}
            max={MAX_VALIDATION_DAYS}
            className="input pr-14"
            value={draft}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              // Commit as soon as the typed value is a complete in-range number
              if (raw === '' || raw === '-' || raw.endsWith('.')) return;
              const parsed = Number(raw);
              if (
                Number.isFinite(parsed) &&
                parsed >= MIN_VALIDATION_DAYS &&
                parsed <= MAX_VALIDATION_DAYS
              ) {
                onChange(Math.round(parsed));
              }
            }}
            onBlur={() => commit(draft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit(draft);
              }
            }}
            aria-describedby={`${id}-hint`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-slate-400">
            days
          </span>
        </div>
        <p id={`${id}-hint`} className="text-sm text-slate-500 sm:shrink-0">
          {formatDuration(days)}
          <span className="mx-1.5 text-slate-300">·</span>
          {fromDate ? 'Until' : 'Valid until'}{' '}
          <span className="font-medium text-slate-700">
            {until.toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </span>
        </p>
      </div>

      {days > 90 && (
        <p className="text-xs text-amber-700">
          Longer windows delay block/revoke on offline devices (up to {days} days).
        </p>
      )}

      {hint ? <p className="text-xs text-slate-500">{hint}</p> : null}

      <p className="text-xs text-slate-400">
        Allowed range: {MIN_VALIDATION_DAYS}–{MAX_VALIDATION_DAYS} days (1 day to 1 year).
      </p>
    </div>
  );
}

export { clampDays as clampValidationDays };
