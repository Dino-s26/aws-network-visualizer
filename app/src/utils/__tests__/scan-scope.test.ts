import { describe, it, expect, afterEach, vi } from 'vitest';
import { isRegionCode, parseRegionList } from '../aws-regions';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };

function fakeStorage(initial: Record<string, string> = {}): Store & { map: Map<string, string> } {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

// scan-scope keeps module-level state and reads config at load, so load a fresh copy per test.
async function load(opts: { runtime?: RuntimeConfig; storage?: Store } = {}) {
  vi.resetModules();
  vi.stubEnv('VITE_SCAN_SCOPE', '');
  vi.stubEnv('VITE_SCAN_REGIONS', '');
  vi.stubEnv('VITE_SCAN_SCOPE_LOCKED', '');
  if (opts.runtime) vi.stubGlobal('window', { __CONFIG__: opts.runtime });
  if (opts.storage) vi.stubGlobal('localStorage', opts.storage);
  return import('../scan-scope');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('region list parsing', () => {
  it('accepts region-shaped codes only', () => {
    expect(isRegionCode('ap-southeast-3')).toBe(true);
    expect(isRegionCode('us-gov-west-1')).toBe(true);
    expect(isRegionCode('ap-southeast')).toBe(false);
    expect(isRegionCode('-xalert1')).toBe(false);
  });

  it('splits on commas or spaces, lowercases, drops junk and duplicates', () => {
    expect(parseRegionList('ap-southeast-3, AP-SOUTHEAST-1  ap-southeast-3,,bogus')).toEqual(['ap-southeast-3', 'ap-southeast-1']);
    expect(parseRegionList('')).toEqual([]);
    expect(parseRegionList(undefined)).toEqual([]);
  });
});

describe('scan scope preference', () => {
  it('defaults to the sign-in region only', async () => {
    const m = await load();
    expect(m.getScanScope()).toEqual({ mode: 'selected', regions: [] });
    expect(m.resolveScanRegions(m.getScanScope(), 'ap-southeast-3')).toEqual(['ap-southeast-3']);
  });

  it('uses the deployment defaults', async () => {
    const m = await load({ runtime: { scanScope: 'selected', scanRegions: 'ap-southeast-3 ap-southeast-1' } });
    expect(m.resolveScanRegions(m.getScanScope(), 'us-east-1')).toEqual(['ap-southeast-3', 'ap-southeast-1']);
    const all = await load({ runtime: { scanScope: 'all' } });
    expect(all.resolveScanRegions(all.getScanScope(), 'us-east-1')).toBe('all');
  });

  it('stores the user choice and notifies subscribers', async () => {
    const storage = fakeStorage();
    const m = await load({ storage });
    const cb = vi.fn();
    m.subscribeScanScope(cb);
    m.setScanScope({ mode: 'all', regions: ['eu-west-1', 'bogus'] });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(m.getScanScope()).toEqual({ mode: 'all', regions: ['eu-west-1'] });
    expect(JSON.parse(storage.map.get('nwv-scan-scope') ?? '')).toEqual({ mode: 'all', regions: ['eu-west-1'] });
  });

  it('returns the same object while nothing changed', async () => {
    const m = await load();
    expect(m.getScanScope()).toBe(m.getScanScope());
  });

  it('ignores a malformed stored value', async () => {
    const m = await load({ storage: fakeStorage({ 'nwv-scan-scope': '{"mode":"everything"}' }) });
    expect(m.getScanScope()).toEqual({ mode: 'selected', regions: [] });
    expect(m.parseScanScope('not json')).toBeNull();
  });

  it('when locked, ignores the stored choice and refuses changes', async () => {
    const storage = fakeStorage({ 'nwv-scan-scope': '{"mode":"all","regions":[]}' });
    const m = await load({ runtime: { scanScopeLocked: true, scanRegions: 'ap-southeast-3' }, storage });
    expect(m.getScanScope()).toEqual({ mode: 'selected', regions: ['ap-southeast-3'] });
    m.setScanScope({ mode: 'all', regions: [] });
    expect(m.getScanScope()).toEqual({ mode: 'selected', regions: ['ap-southeast-3'] });
  });

  it('stores just the sign-in region as an empty list, so it follows sign-in', async () => {
    const m = await load();
    expect(m.prefRegions(['ap-southeast-3'], 'ap-southeast-3')).toEqual([]);
    expect(m.prefRegions(['ap-southeast-1'], 'ap-southeast-3')).toEqual(['ap-southeast-1']);
  });
});

describe('describeScanScope', () => {
  it('labels the scope and flags not-scanned regions', async () => {
    const m = await load();
    expect(m.describeScanScope('selected', ['ap-southeast-3'], [], false)).toMatchObject({ label: 'Region: ap-southeast-3', tone: 'ok' });
    expect(m.describeScanScope('selected', ['a-b-1', 'c-d-2'], [], false).label).toBe('Regions: 2');
    expect(m.describeScanScope('all', [], [], false)).toMatchObject({ label: 'Regions: all', tone: 'muted' });
    const warn = m.describeScanScope('selected', ['ap-southeast-3'], ['eu-west-1'], false);
    expect(warn.tone).toBe('warn');
    expect(warn.label).toBe('Region: ap-southeast-3 (+1 not scanned)');
    expect(warn.title).toContain('eu-west-1');
    expect(m.describeScanScope('selected', ['ap-southeast-3'], [], true).title).toContain('SCAN_SCOPE_LOCKED=true');
  });
});
