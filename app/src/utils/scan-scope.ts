import { useSyncExternalStore } from 'react';
import { config } from './config';
import { isRegionCode } from './aws-regions';
import type { RegionScope } from '../api/region-scope';

// Which regions a scan covers, kept in localStorage (a UI preference only, nothing
// sensitive). Same pattern as dx-preference.ts: the deployment sets the default
// (SCAN_SCOPE, SCAN_REGIONS) and can lock it (SCAN_SCOPE_LOCKED=true), in which
// case the user's stored choice is ignored.

export type ScanMode = 'selected' | 'all';

export interface ScanScopePref {
  mode: ScanMode;
  /** Regions for a 'selected' scan. Empty means the sign-in region. */
  regions: string[];
}

const KEY = 'nwv-scan-scope';
const listeners = new Set<() => void>();
let memoryPref: ScanScopePref | null = null; // survives when localStorage is unavailable
let snapshot: ScanScopePref | null = null;
let snapshotKey = '';

/** Parse a stored preference; anything malformed counts as "no preference". */
export function parseScanScope(raw: string | null): ScanScopePref | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { mode?: unknown; regions?: unknown };
    if ((v?.mode !== 'selected' && v?.mode !== 'all') || !Array.isArray(v.regions)) return null;
    const regions = v.regions.filter((r): r is string => typeof r === 'string' && isRegionCode(r));
    return { mode: v.mode, regions: [...new Set(regions)] };
  } catch {
    return null;
  }
}

function readPref(): ScanScopePref | null {
  if (memoryPref) return memoryPref;
  try {
    return parseScanScope(localStorage.getItem(KEY));
  } catch {
    return null; // storage unavailable: fall back to the deployment default
  }
}

/** The scope in effect now: the user's choice, or the deployment default when none or locked. */
export function getScanScope(): ScanScopePref {
  const value = (!config.scanScopeLocked && readPref()) || { mode: config.scanScope, regions: [...config.scanRegions] };
  // Same object while nothing changed, as useSyncExternalStore requires.
  const key = JSON.stringify(value);
  if (!snapshot || key !== snapshotKey) {
    snapshot = value;
    snapshotKey = key;
  }
  return snapshot;
}

export function setScanScope(next: ScanScopePref): void {
  if (config.scanScopeLocked) return;
  memoryPref = { mode: next.mode, regions: [...new Set(next.regions.filter(isRegionCode))] };
  try {
    localStorage.setItem(KEY, JSON.stringify(memoryPref));
  } catch {
    // not persisted; lasts until reload
  }
  listeners.forEach((l) => l());
}

export function subscribeScanScope(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useScanScope(): ScanScopePref {
  return useSyncExternalStore(subscribeScanScope, getScanScope, getScanScope);
}

/** What to pass to the topology fetch: 'all', or the regions to scan. */
export function resolveScanRegions(pref: ScanScopePref, signInRegion: string): RegionScope {
  if (pref.mode === 'all') return 'all';
  return pref.regions.length > 0 ? pref.regions : [signInRegion];
}

/** What to store for a picked list: an empty list when it is just the sign-in region, so it follows sign-in. */
export function prefRegions(picked: string[], signInRegion: string): string[] {
  return picked.length === 1 && picked[0] === signInRegion ? [] : picked;
}

export interface ScanChip {
  label: string;
  title: string;
  tone: 'ok' | 'muted' | 'warn';
}

/** Text and tone for the top-bar region chip. */
export function describeScanScope(mode: ScanMode, regions: string[], unscanned: string[], locked: boolean): ScanChip {
  const lockNote = locked ? ' Set by this deployment (SCAN_SCOPE_LOCKED=true).' : ' Click to change.';
  if (mode === 'all') {
    return { label: 'Regions: all', tone: 'muted', title: 'Scanning every enabled region (uses ec2:DescribeRegions).' + lockNote };
  }
  const base = regions.length === 1 ? 'Region: ' + regions[0] : 'Regions: ' + regions.length;
  const scanning = 'Scanning only ' + regions.join(', ') + '.';
  if (unscanned.length > 0) {
    return {
      label: base + ' (+' + unscanned.length + ' not scanned)',
      tone: 'warn',
      title:
        scanning +
        ' Also linked through Direct Connect or Cloud WAN, but not scanned: ' +
        unscanned.join(', ') +
        '. Add them to the region list to include them.' +
        lockNote,
    };
  }
  return { label: base, tone: 'ok', title: scanning + lockNote };
}
