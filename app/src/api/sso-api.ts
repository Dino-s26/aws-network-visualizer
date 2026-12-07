import { config } from '../utils/config';
import { isPortalUrl, portalMixUpMessage } from '../utils/sso-helpers';
import * as direct_ from './sso-direct';

// Reject anything that isn't HTTPS, except http://localhost / 127.0.0.1 for dev.
// Guards the deployment setting so a bad value cannot redirect SSO traffic
// (and the AWS credentials it returns) to an arbitrary server.
function isAllowedBackendUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) return true;
  return false;
}

function sanitizeBackendUrl(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.replace(/\/+$/, '');
  return isAllowedBackendUrl(trimmed) ? trimmed : '';
}

/** Optional external SSO helper set by the deployment (SSO_BACKEND_URL / VITE_SSO_BACKEND_URL), or ''. */
export function getConfiguredBackendUrl(): string {
  return sanitizeBackendUrl(config.ssoBackendUrl);
}

// Build an actionable message for the case where fetch() rejects outright —
// i.e. the request never reached an HTTP response: nothing listening, DNS,
// CORS, or the page's Content-Security-Policy blocking the origin.
export function describeUnreachableBackend(base: string): string {
  if (isPortalUrl(base)) return portalMixUpMessage(base);
  let isLocal = false;
  try {
    const host = new URL(base).hostname;
    isLocal = host === 'localhost' || host === '127.0.0.1';
  } catch {
    /* base is validated upstream; fall back to the remote phrasing */
  }
  const fix = isLocal
    ? "It looks like it isn't running — start it with `cd backend && npm run dev`, then try again."
    : 'Check that the helper is deployed, that its AllowedOrigins includes this page, and that the Backend URL is correct. ' +
      'In the Docker image the browser only allows the helper set in SSO_BACKEND_URL (or listed in CSP_CONNECT_EXTRA).';
  return `Couldn't reach the SSO backend at ${base}. ${fix}`;
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const base = getConfiguredBackendUrl();
  if (!base) throw new Error('SSO backend URL is not configured');

  let resp: Response;
  try {
    resp = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Forces a CORS preflight on cross-origin requests, so a malicious
        // site can't POST to this backend via a plain <form> or a fetch()
        // without this header. The backend rejects any request missing it.
        'X-Requested-By': 'resilience-agent',
      },
      body: JSON.stringify(body),
    });
  } catch {
    // fetch() rejects only on a network-level failure (connection refused,
    // DNS, CORS) — never for a 4xx/5xx, which still resolve. Translate the
    // browser's opaque "Failed to fetch" into something the user can act on.
    throw new Error(describeUnreachableBackend(base));
  }

  let data: { error?: string };
  try {
    data = await resp.json();
  } catch {
    // An HTML page (e.g. the access portal) instead of the helper's JSON.
    throw new Error(
      `${base} answered (HTTP ${resp.status}) but not like the SSO helper. Check that Backend URL is the helper's API URL.`,
    );
  }
  if (!resp.ok) throw new Error(data.error ?? `Request failed: ${resp.status}`);
  return data as T;
}

export interface SsoStartResult {
  clientId: string;
  /** Present for the built-in route; the external helper keeps it server-side. */
  clientSecret?: string;
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  interval: number;
  expiresIn: number;
}

export interface SsoPollResult {
  status: 'pending' | 'success';
  accessToken?: string;
  expiresIn?: number;
}

export interface SsoAccount {
  accountId: string;
  accountName: string;
  emailAddress: string;
}

export interface SsoRole {
  roleName: string;
  accountId: string;
}

export interface SsoCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration: number;
}

// External helper API (upstream's backend/), used only when SSO_BACKEND_URL is set.
const helper = {
  start: (startUrl: string, ssoRegion: string) => post<SsoStartResult>('/auth/sso/start', { startUrl, ssoRegion }),
  poll: (ssoRegion: string, start: SsoStartResult) =>
    post<SsoPollResult>('/auth/sso/poll', { ssoRegion, clientId: start.clientId, deviceCode: start.deviceCode }),
  listAccounts: async (ssoRegion: string, accessToken: string) =>
    (await post<{ accounts: SsoAccount[] }>('/auth/sso/accounts', { ssoRegion, accessToken })).accounts,
  listRoles: async (ssoRegion: string, accessToken: string, accountId: string) =>
    (await post<{ roles: SsoRole[] }>('/auth/sso/roles', { ssoRegion, accessToken, accountId })).roles,
  connect: (ssoRegion: string, accessToken: string, accountId: string, roleName: string) =>
    post<SsoCredentials>('/auth/sso/connect', { ssoRegion, accessToken, accountId, roleName }),
};

export type SsoClient = typeof helper;

const direct: SsoClient = {
  start: direct_.ssoStart,
  poll: direct_.ssoPoll,
  listAccounts: direct_.ssoListAccounts,
  listRoles: direct_.ssoListRoles,
  connect: direct_.ssoConnect,
};

/** The built-in route through this app's own server, unless the deployment set an external helper. */
export function getSsoClient(): SsoClient {
  return getConfiguredBackendUrl() ? helper : direct;
}
