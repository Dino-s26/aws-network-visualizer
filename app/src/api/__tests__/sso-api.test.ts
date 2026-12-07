import { afterEach, describe, expect, it, vi } from 'vitest';

const cfg = vi.hoisted(() => ({ ssoBackendUrl: '' }));
vi.mock('../../utils/config', async (orig) => {
  const real = (await orig()) as { config: object };
  return { ...real, config: new Proxy(real.config, { get: (t, k) => (k === 'ssoBackendUrl' ? cfg.ssoBackendUrl : Reflect.get(t, k)) }) };
});

import { describeUnreachableBackend, getConfiguredBackendUrl, getSsoClient } from '../sso-api';

afterEach(() => {
  vi.unstubAllGlobals();
  cfg.ssoBackendUrl = '';
});

describe('getSsoClient', () => {
  it('uses the built-in route unless the deployment set a helper', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ accountList: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await getSsoClient().listAccounts('us-east-1', 'tok');
    expect(fetchMock.mock.calls[0][0]).toMatch(/^\/aws-sso\/portal\/us-east-1\//);

    cfg.ssoBackendUrl = 'https://helper.example.com/';
    expect(getConfiguredBackendUrl()).toBe('https://helper.example.com');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ accounts: [] }), { status: 200 }));
    await getSsoClient().listAccounts('us-east-1', 'tok');
    expect(fetchMock.mock.calls[1][0]).toBe('https://helper.example.com/auth/sso/accounts');
  });

  it('ignores a helper URL that is not HTTPS', () => {
    cfg.ssoBackendUrl = 'http://helper.example.com';
    expect(getConfiguredBackendUrl()).toBe('');
  });
});

describe('describeUnreachableBackend', () => {
  it('explains a portal address used as the helper', () => {
    expect(describeUnreachableBackend('https://my-org.awsapps.com/start')).toContain('goes in Start URL');
  });

  it('points a remote helper at the Docker settings', () => {
    const msg = describeUnreachableBackend('https://helper.example.com');
    expect(msg).toContain("Couldn't reach the SSO backend at https://helper.example.com");
    expect(msg).toContain('SSO_BACKEND_URL');
  });
});

describe('external helper errors', () => {
  it('reports a non-JSON answer as the wrong URL, and passes helper errors through', async () => {
    cfg.ssoBackendUrl = 'https://helper.example.com';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>', { status: 200 })));
    await expect(getSsoClient().start('https://x.awsapps.com/start', 'us-east-1')).rejects.toThrow('not like the SSO helper');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403 })));
    await expect(getSsoClient().start('https://x.awsapps.com/start', 'us-east-1')).rejects.toThrow('Origin not allowed');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(getSsoClient().start('https://x.awsapps.com/start', 'us-east-1')).rejects.toThrow("Couldn't reach the SSO backend");
  });
});
