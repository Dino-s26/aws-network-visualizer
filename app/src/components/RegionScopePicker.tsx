import { useEffect, useRef, useState } from 'react';
import { useTopologyStore } from '../store/topology-store';
import { useIsLight } from '../hooks/useTheme';
import { config } from '../utils/config';
import { AWS_REGION_CODES, filterRegions, regionName } from '../utils/aws-regions';
import { describeScanScope, prefRegions, setScanScope, useScanScope, type ScanMode } from '../utils/scan-scope';

/**
 * Top-bar region chip and picker. Chooses which regions a scan covers: picked
 * regions only (default: the sign-in region), or every enabled region. The panel
 * shows the choice as two tabs, the picked regions as removable tags, and a
 * searchable list to add more. "Apply and rescan" refreshes the topology.
 * Shown only for a live AWS connection.
 */
export function RegionScopePicker({ onRefresh }: { onRefresh: () => void }) {
  const light = useIsLight();
  const credentials = useTopologyStore((s) => s.credentials);
  const useMock = useTopologyStore((s) => s.useMock);
  const topologyData = useTopologyStore((s) => s.topologyData);
  const pref = useScanScope();
  const locked = config.scanScopeLocked;
  const signIn = credentials?.region ?? config.defaultRegion;

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ScanMode>(pref.mode);
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!credentials || useMock) return null;

  const regions = pref.regions.length > 0 ? pref.regions : [signIn];
  const unscanned = topologyData?.scanScope?.unscanned ?? [];
  const chip = describeScanScope(pref.mode, regions, unscanned, locked);
  // Sign-in and not-scanned regions first, so they are visible without scrolling.
  const options = filterRegions(query, [...new Set<string>([signIn, ...unscanned, ...AWS_REGION_CODES])]);
  const missing = unscanned.filter((r) => !picked.includes(r));
  const canApply = mode === 'all' || picked.length > 0;

  const tones = {
    ok: light ? 'bg-sky-50 text-sky-700 hover:bg-sky-100' : 'bg-sky-500/10 text-sky-300 hover:bg-sky-500/20',
    muted: light ? 'bg-gray-100 text-gray-500 hover:bg-gray-200' : 'bg-white/[0.06] text-white/50 hover:bg-white/10',
    warn: light ? 'bg-amber-50 text-amber-700 hover:bg-amber-100' : 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
  } as const;
  const panel = light ? 'bg-white border-slate-200 text-slate-700 shadow-lg' : 'bg-slate-800 border-slate-600 text-slate-200 shadow-2xl';
  const muted = light ? 'text-slate-500' : 'text-slate-400';
  const line = light ? 'border-slate-200' : 'border-slate-700';
  const btn = light ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50' : 'bg-slate-700 text-slate-300 hover:bg-slate-600';
  const primary = light ? 'bg-blue-500 text-white hover:bg-blue-600' : 'bg-blue-600 text-white hover:bg-blue-500';
  const tab = (on: boolean) =>
    'flex-1 rounded-md py-1 font-medium ' +
    (on ? (light ? 'bg-white text-slate-800 shadow-sm' : 'bg-slate-600 text-white') : light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-slate-200');
  const tag = light ? 'bg-sky-50 text-sky-800 border-sky-200' : 'bg-sky-500/10 text-sky-200 border-sky-500/30';

  const toggle = (r: string) => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]));
  const apply = () => {
    setScanScope({ mode, regions: prefRegions(picked, signIn) });
    setOpen(false);
    if (topologyData) onRefresh();
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={locked}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={chip.label + '. ' + chip.title}
        title={chip.title}
        onClick={() => {
          setMode(pref.mode);
          setPicked(regions);
          setQuery('');
          setOpen(!open);
        }}
        className={'px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ' + tones[chip.tone] + (locked ? ' cursor-not-allowed opacity-70' : '')}
      >
        {chip.label}
      </button>

      {open && (
        <div role="dialog" aria-label="Regions to scan" className={'absolute right-0 top-full mt-1 w-80 rounded-lg border p-3 z-50 text-xs ' + panel}>
          <p className="font-semibold">Regions to scan</p>
          <p className={'mt-0.5 ' + muted}>Only these regions are read. Signed in to {signIn}.</p>

          <div role="group" aria-label="Scan scope" className={'mt-2 flex gap-1 p-0.5 rounded-lg ' + (light ? 'bg-slate-100' : 'bg-slate-900/50')}>
            <button type="button" aria-pressed={mode === 'selected'} className={tab(mode === 'selected')} onClick={() => setMode('selected')}>
              Selected regions
            </button>
            <button type="button" aria-pressed={mode === 'all'} className={tab(mode === 'all')} onClick={() => setMode('all')}>
              All regions
            </button>
          </div>

          {mode === 'all' ? (
            <p className={'mt-2 ' + muted}>
              Scans every region enabled in this account. Needs ec2:DescribeRegions, and regions blocked by an SCP show up as errors.
            </p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-1" aria-label="Selected regions">
                {picked.length === 0 && <span className="text-amber-600">Pick at least one region.</span>}
                {picked.map((r) => (
                  <span key={r} className={'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ' + tag} title={regionName(r)}>
                    <span className="font-mono">{r}</span>
                    {r === signIn && <span className={muted}>sign-in</span>}
                    {/* An SVG cross, not the × glyph: the glyph comes from the
                        sans font and sits low beside the monospace region name.
                        A 16px box also makes it easier to hit. */}
                    <button
                      type="button"
                      aria-label={'Remove ' + r}
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded hover:opacity-70"
                      onClick={() => toggle(r)}
                    >
                      <svg aria-hidden width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M1 1l6 6M7 1L1 7" />
                      </svg>
                    </button>
                  </span>
                ))}
              </div>

              {missing.length > 0 && (
                <p className="mt-2 text-amber-600">
                  Linked but not scanned: {missing.join(', ')}.{' '}
                  <button type="button" className="underline" onClick={() => setPicked((p) => [...p, ...missing])}>
                    Add {missing.length === 1 ? 'it' : 'them'}
                  </button>
                </p>
              )}

              <div className={'mt-2 border-t pt-2 ' + line}>
                <input
                  type="text"
                  aria-label="Search regions"
                  placeholder="Add a region: search code or city"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className={'w-full border rounded-md px-2 py-1 focus:outline-none ' + (light ? 'bg-white border-slate-200' : 'bg-slate-700 border-slate-600')}
                />
                <div className="mt-1 max-h-44 overflow-y-auto">
                  {options.length === 0 && <p className={'px-1 py-0.5 ' + muted}>No region matches</p>}
                  {options.map((r) => (
                    <label key={r.code} className="flex items-center gap-1.5 px-1 py-0.5 rounded" title={r.name}>
                      <input type="checkbox" checked={picked.includes(r.code)} onChange={() => toggle(r.code)} />
                      <span className="font-mono">{r.code}</span>
                      <span className={'truncate ' + muted}>{r.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className={'mt-3 pt-2 border-t flex gap-2 ' + line}>
            <button type="button" className={'flex-1 rounded-md py-1.5 ' + btn} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              className={'flex-1 rounded-md py-1.5 font-medium disabled:opacity-50 disabled:cursor-not-allowed ' + primary}
              onClick={apply}
            >
              Apply and rescan
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
