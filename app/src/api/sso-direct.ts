// IAM Identity Center sign-in without a separate helper service.
//
// AWS's sign-in endpoints (oidc.<region>.amazonaws.com and
// portal.sso.<region>.amazonaws.com) do not answer browser CORS checks, so the
// browser calls same-origin paths instead and the container's nginx (or the Vite
// dev server) forwards them to AWS:
//   /aws-sso/oidc/<region>/<op>     -> https://oidc.<region>.amazonaws.com/<op>
//   /aws-sso/portal/<region>/<op>   -> https://portal.sso.<region>.amazonaws.com/<op>
// These are plain REST calls with no request signing, so no SDK is needed.
// Nothing here is stored: tokens live in the sign-in component's state only.

import type { SsoAccount, SsoCredentials, SsoPollResult, SsoRole, SsoStartResult } from './sso-api';

/** AWS region names such as ap-southeast-3 or us-gov-west-1. Also enforced by nginx. */
export const SSO_REGION_RE = /^[a-z]{2}(-[a-z]+)+-[0-9]{1,2}$/;

const CLIENT_NAME = 'network-visualizer-for-aws';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const MAX_PAGES = 20;

function base(kind: 'oidc' | 'portal', region: string): string {
  if (!SSO_REGION_RE.test(region)) throw new Error(`"${region}" is not a valid AWS region`);
  return `/aws-sso/${kind}/${region}`;
}

async function call<T>(url: string, init: RequestInit): Promise<{ status: number; data: T & { error?: string; message?: string } }> {
  let resp: Response;
  try {
    resp = await fetch(url, { ...init, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new Error("Couldn't reach this app's sign-in route. Check that the app is still running, then try again.");
  }
  let data: T & { error?: string; message?: string };
  try {
    data = await resp.json();
  } catch {
    // nginx error pages are HTML: 502/504 means the container could not reach AWS.
    if (resp.status === 502 || resp.status === 504) {
      throw new Error(
        `The container couldn't reach AWS sign-in (HTTP ${resp.status}). If your network only allows the internet through a proxy, use the AWS CLI tab instead.`,
      );
    }
    throw new Error(`Unexpected answer from the sign-in route (HTTP ${resp.status}).`);
  }
  return { status: resp.status, data };
}

function fail(status: number, data: { error?: string; message?: string; error_description?: string }): never {
  throw new Error(data.error_description || data.message || data.error || `Request failed: ${status}`);
}

function postJson(body: Record<string, unknown>): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function bearer(accessToken: string): RequestInit {
  // Header name as the AWS SSO portal API defines it (with underscores).
  return { method: 'GET', headers: { 'x-amz-sso_bearer_token': accessToken } };
}

export async function ssoStart(startUrl: string, region: string): Promise<SsoStartResult> {
  const oidc = base('oidc', region);
  const reg = await call<{ clientId: string; clientSecret: string }>(
    `${oidc}/client/register`,
    postJson({ clientName: CLIENT_NAME, clientType: 'public', scopes: ['sso:account:access'] }),
  );
  if (reg.status !== 200) fail(reg.status, reg.data);
  const { clientId, clientSecret } = reg.data;

  const dev = await call<Omit<SsoStartResult, 'clientId' | 'clientSecret'>>(
    `${oidc}/device_authorization`,
    postJson({ clientId, clientSecret, startUrl }),
  );
  if (dev.status !== 200) fail(dev.status, dev.data);
  const d = dev.data;
  return {
    clientId,
    clientSecret,
    deviceCode: d.deviceCode,
    userCode: d.userCode,
    verificationUri: d.verificationUri,
    verificationUriComplete: d.verificationUriComplete,
    interval: d.interval,
    expiresIn: d.expiresIn,
  };
}

export async function ssoPoll(region: string, start: SsoStartResult): Promise<SsoPollResult> {
  const { status, data } = await call<{ accessToken?: string; expiresIn?: number }>(
    `${base('oidc', region)}/token`,
    postJson({ clientId: start.clientId, clientSecret: start.clientSecret, grantType: DEVICE_GRANT, deviceCode: start.deviceCode }),
  );
  if (status === 200 && data.accessToken) return { status: 'success', accessToken: data.accessToken, expiresIn: data.expiresIn };
  const code = data.error ?? '';
  if (code === 'authorization_pending' || code === 'slow_down') return { status: 'pending' };
  if (code === 'expired_token') throw new Error('Authorization expired. Please try again.');
  if (code === 'access_denied') throw new Error('Sign-in was denied in the browser. Please try again.');
  fail(status, data);
}

export async function ssoListAccounts(region: string, accessToken: string): Promise<SsoAccount[]> {
  const accounts: SsoAccount[] = [];
  let next = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ max_result: '100' });
    if (next) q.set('next_token', next);
    const { status, data } = await call<{ accountList?: SsoAccount[]; nextToken?: string }>(
      `${base('portal', region)}/assignment/accounts?${q}`,
      bearer(accessToken),
    );
    if (status !== 200) fail(status, data);
    accounts.push(...(data.accountList ?? []));
    next = data.nextToken ?? '';
    if (!next) break;
  }
  return accounts;
}

export async function ssoListRoles(region: string, accessToken: string, accountId: string): Promise<SsoRole[]> {
  const roles: SsoRole[] = [];
  let next = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ account_id: accountId, max_result: '100' });
    if (next) q.set('next_token', next);
    const { status, data } = await call<{ roleList?: SsoRole[]; nextToken?: string }>(
      `${base('portal', region)}/assignment/roles?${q}`,
      bearer(accessToken),
    );
    if (status !== 200) fail(status, data);
    roles.push(...(data.roleList ?? []));
    next = data.nextToken ?? '';
    if (!next) break;
  }
  return roles;
}

export async function ssoConnect(region: string, accessToken: string, accountId: string, roleName: string): Promise<SsoCredentials> {
  const q = new URLSearchParams({ account_id: accountId, role_name: roleName });
  const { status, data } = await call<{ roleCredentials?: SsoCredentials }>(
    `${base('portal', region)}/federation/credentials?${q}`,
    bearer(accessToken),
  );
  if (status !== 200 || !data.roleCredentials) fail(status, data);
  return data.roleCredentials;
}
