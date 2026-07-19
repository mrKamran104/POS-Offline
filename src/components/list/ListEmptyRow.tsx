import { TableCell, TableRow } from '@/components/ui/table';

/** Standard empty-state row for data tables. */
export function ListEmptyRow({
  colSpan,
  message = 'No records found.',
}: {
  colSpan: number;
  message?: string;
}) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="h-24 text-center text-sm text-muted-foreground">
        {message}
      </TableCell>
    </TableRow>
  );
}
