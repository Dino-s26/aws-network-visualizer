export interface SearchOption {
  value: string;
  /** Main text on the row and in the closed field. */
  label: string;
  /** Secondary text, shown muted on the right of the row and after the label. */
  hint?: string;
}

// Accents ignored, so "sao" finds São Paulo. Every typed word must appear in the
// value, label or hint.
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function filterOptions(query: string, options: readonly SearchOption[]): SearchOption[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((o) => {
    const text = plain(o.value + ' ' + o.label + ' ' + (o.hint ?? ''));
    return words.every((w) => text.includes(w));
  });
}
