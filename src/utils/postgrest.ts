/**
 * Escapes and wraps a string value for safe interpolation inside PostgREST `.or(...)` filter expressions.
 */
export function quotePostgrestFilterValue(val: string | number | null | undefined): string {
  const escaped = String(val ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  return `"${escaped}"`;
}
