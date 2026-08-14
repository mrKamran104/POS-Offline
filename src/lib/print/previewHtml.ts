export function htmlFromPreview(
  preview: { getPrintHtml: () => string | null } | null | undefined,
  fallback: string
): string {
  return preview?.getPrintHtml() || fallback;
}
