import { useMemo, useState } from 'react';
import { useShopLocale } from '@/hooks/useShopLocale';
import {
  resolveReportPeriodRange,
  type ReportPeriodPreset,
  type ReportPeriodRange,
} from '@/lib/reportPeriodRange';

type Options = {
  defaultPreset?: ReportPeriodPreset;
  includePriorPeriod?: boolean;
};

export function useReportPeriodRange(options?: Options) {
  const { todayKey, subDaysFromKey, nowParts } = useShopLocale();
  const [preset, setPreset] = useState<ReportPeriodPreset>(options?.defaultPreset ?? 'month');
  const [customStart, setCustomStart] = useState(() => subDaysFromKey(todayKey(), 30));
  const [customEnd, setCustomEnd] = useState(() => todayKey());

  const range = useMemo(
    (): ReportPeriodRange =>
      resolveReportPeriodRange(preset, customStart, customEnd, {
        todayKey,
        subDaysFromKey,
        nowParts,
      }, { includePriorPeriod: options?.includePriorPeriod }),
    [
      preset,
      customStart,
      customEnd,
      todayKey,
      subDaysFromKey,
      nowParts,
      options?.includePriorPeriod,
    ]
  );

  return {
    preset,
    setPreset,
    customStart,
    setCustomStart,
    customEnd,
    setCustomEnd,
    from: range.from,
    to: range.to,
    prevFrom: range.prevFrom,
    prevTo: range.prevTo,
  };
}
