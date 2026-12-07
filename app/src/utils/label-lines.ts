/**
 * Long connection labels.
 *
 * Some edge labels list every advertised prefix on its own line, so a gateway with
 * thirty prefixes produced a label several hundred pixels tall that covered nodes,
 * zones and other labels. These helpers pull such a list out of the label so the
 * edge can show it as one "N prefixes" chip (opening to small prefix chips), and
 * give the label-placement code a realistic height for either state.
 */

/** Prefix chips per row when the list is open (two masked or real IPv4 prefixes fit the label width). */
export const PREFIX_CHIPS_PER_ROW = 2;

const IPV4_CIDR = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\/\d{1,2}$/;
const IPV6_CIDR = /^[0-9a-fA-F:]+\/\d{1,3}$/;

/** A line that is nothing but a prefix, such as 10.0.0.0/8. Headers and status lines are not. */
export function isPrefixLine(line: string): boolean {
  const t = line.trim();
  return IPV4_CIDR.test(t) || (t.includes(':') && IPV6_CIDR.test(t));
}

export interface LabelLine {
  text: string;
  /** Position in the original label, so header and id styling still keys off it. */
  index: number;
}

export interface LabelParts {
  /** Lines above the prefix list (title, gateway id), in order. */
  before: LabelLine[];
  /** Every prefix in the label, trimmed, in order. Empty when the list stays inline. */
  prefixes: string[];
  /** Lines below the prefix list (status lines), in order. */
  after: LabelLine[];
  /** True when the prefixes are shown as a chip instead of plain lines. */
  chip: boolean;
}

/**
 * Split a label around its prefix list. The list becomes a chip only when it holds
 * two or more prefixes; a single prefix stays a plain line, in place, because a chip
 * saves nothing there. The chip takes the place of the first prefix, so the title
 * stays on top and status lines stay below.
 */
export function splitLabelLines(lines: string[]): LabelParts {
  const total = lines.filter(isPrefixLine).length;
  const all = lines.map((text, index) => ({ text, index }));
  if (total < 2) return { before: all, prefixes: [], after: [], chip: false };
  const first = lines.findIndex(isPrefixLine);
  return {
    before: all.slice(0, first).filter((l) => !isPrefixLine(l.text)),
    prefixes: lines.filter(isPrefixLine).map((l) => l.trim()),
    after: all.slice(first).filter((l) => !isPrefixLine(l.text)),
    chip: true,
  };
}

/** Rendered rows for a split label: the plain lines, plus the chip and, when open, its chip rows. */
export function labelRowCount(parts: LabelParts, expanded: boolean): number {
  const plain = parts.before.length + parts.after.length;
  if (!parts.chip) return plain;
  return plain + 1 + (expanded ? Math.ceil(parts.prefixes.length / PREFIX_CHIPS_PER_ROW) : 0);
}

const LINE_HEIGHT = 11; // 9px text with tight leading
const BOX_PADDING = 8;
/** An expanded list scrolls inside a box this tall (CustomEdge applies the same cap). */
export const EXPANDED_MAX_HEIGHT = 260;

/** Half the rendered height of a label, for placing it clear of nodes. Never below one line. */
export function estimateLabelHalfHeight(visibleLines: number, expanded: boolean): number {
  const full = visibleLines * LINE_HEIGHT + BOX_PADDING;
  const height = expanded ? Math.min(full, EXPANDED_MAX_HEIGHT) : full;
  return Math.max(14, height / 2);
}
