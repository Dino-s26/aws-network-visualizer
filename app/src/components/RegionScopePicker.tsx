import { useEffect, useRef, useState } from 'react';
import { useTopologyStore } from '../store/topology-store';
import { useIsLight } from '../hooks/useTheme';
import { config } from '../utils/config';
import { AWS_REGION_CODES, filterRegions } from '../utils/aws-regions';
import { describeScanScope, prefRegions, setScanScope, useScanScope, type ScanMode } from '../utils/scan-scope';

/**
 * Top-bar region chip and picker. Chooses which regions a scan covers: the picked
 * regions only (default: the sign-in region), or every enabled region. Applying a
 * change refreshes the topology. Shown only for a live AWS connection.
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
  // Picked and not-scanned regions first, so they are visible without scrolling.
  const options = filterRegions(query, [...new Set<string>([...regions, ...unscanned, ...AWS_REGION_CODES])]);
  const canApply = mode === 'all' || picked.length > 0;

  const tones = {
    ok: light ? 'bg-sky-50 text-sky-700 hover:bg-sky-100' : 'bg-sky-500/10 text-sky-300 hover:bg-sky-500/20',
    muted: light ? 'bg-gray-100 text-gray-500 hover:bg-gray-200' : 'bg-white/[0.06] text-white/50 hover:bg-white/10',
    warn: light ? 'bg-amber-50 text-amber-700 hover:bg-amber-100' : 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
  } as const;
  const panel = light ? 'bg-white border-slate-200 text-slate-700 shadow-lg' : 'bg-slate-800 border-slate-600 text-slate-200 shadow-2xl';
  const muted = light ? 'text-slate-500' : 'text-slate-400';
  const btn = light ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50' : 'bg-slate-700 text-slate-300 hover:bg-slate-600';
  const primary = light ? 'bg-blue-500 text-white hover:bg-blue-600' : 'bg-blue-600 text-white hover:bg-blue-500';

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
        aria-label={'Scan regions: ' + chip.label + '. ' + chip.title}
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
        <div role="dialog" aria-label="Scan regions" className={'absolute right-0 top-full mt-1 w-80 rounded-lg border p-3 z-50 text-xs ' + panel}>
          <fieldset className="space-y-1.5">
            <legend className="font-semibold mb-1">Scan</legend>
            <label className="flex items-center gap-2">
              <input type="radio" name="scan-mode" checked={mode === 'selected'} onChange={() => setMode('selected')} />
              Selected regions only
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="scan-mode" className="mt-0.5" checked={mode === 'all'} onChange={() => setMode('all')} />
              <span>
                All enabled regions
                <span className={'block ' + muted}>Needs ec2:DescribeRegions. Regions blocked by an SCP show as errors.</span>
              </span>
            </label>
          </fieldset>

          <div className={'mt-2 border-t pt-2 ' + (light ? 'border-slate-200' : 'border-slate-700') + (mode === 'all' ? ' opacity-50' : '')}>
            <input
              type="text"
              aria-label="Search regions"
              placeholder="Search code or city"
              disabled={mode === 'all'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={'w-full border rounded-md px-2 py-1 focus:outline-none ' + (light ? 'bg-white border-slate-200' : 'bg-slate-700 border-slate-600')}
            />
            <div className="mt-1 max-h-48 overflow-y-auto">
              {options.length === 0 && <p className={'px-1 py-0.5 ' + muted}>No region matches</p>}
              {options.map((r) => (
                <label key={r.code} className="flex items-center gap-1.5 px-1 py-0.5 rounded" title={r.name}>
                  <input type="checkbox" disabled={mode === 'all'} checked={picked.includes(r.code)} onChange={() => toggle(r.code)} />
                  <span className="font-mono">{r.code}</span>
                  <span className={'truncate ' + muted}>{r.name}</span>
                  {r.code === signIn && <span className={'ml-auto shrink-0 ' + muted}>sign-in</span>}
                  {unscanned.includes(r.code) && !picked.includes(r.code) && <span className="ml-auto shrink-0 text-amber-600">not scanned</span>}
                </label>
              ))}
            </div>
            <p className={'mt-1 ' + muted}>{picked.length} selected</p>
          </div>

          <div className="mt-3 flex gap-2">
            <button type="button" className={'flex-1 rounded-md py-1.5 ' + btn} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              className={'flex-1 rounded-md py-1.5 disabled:opacity-50 disabled:cursor-not-allowed ' + primary}
              onClick={apply}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
