import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeUnreachableBackend, ssoStart } from '../sso-api';

afterEach(() => vi.unstubAllGlobals());

describe('describeUnreachableBackend', () => {
  it('explains a portal address in the backend field', () => {
    expect(describeUnreachableBackend('https://my-org.awsapps.com/start')).toContain('goes in Start URL');
  });

  it('points a remote helper at the Docker settings', () => {
    const msg = describeUnreachableBackend('https://helper.example.com');
    expect(msg).toContain("Couldn't reach the SSO backend at https://helper.example.com");
    expect(msg).toContain('SSO_BACKEND_URL');
    expect(msg).toContain('CSP_CONNECT_EXTRA');
  });

  it('tells a local dev to start the helper', () => {
    expect(describeUnreachableBackend('http://localhost:3001')).toContain('npm run dev');
  });
});

describe('post error handling', () => {
  it('reports a network failure with the actionable message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(ssoStart('https://x.awsapps.com/start', 'us-east-1', 'https://helper.example.com')).rejects.toThrow(
      "Couldn't reach the SSO backend",
    );
  });

  it('reports a non-JSON answer as the wrong URL, not a parse error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html></html>', { status: 200 })));
    await expect(ssoStart('https://x.awsapps.com/start', 'us-east-1', 'https://helper.example.com')).rejects.toThrow(
      'answered (HTTP 200) but not like the SSO helper',
    );
  });

  it('passes the helper error text through', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403 })));
    await expect(ssoStart('https://x.awsapps.com/start', 'us-east-1', 'https://helper.example.com')).rejects.toThrow(
      'Origin not allowed',
    );
  });
});
