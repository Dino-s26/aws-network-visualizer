import { afterEach, describe, expect, it, vi } from 'vitest';
import { ssoConnect, ssoListAccounts, ssoPoll, ssoStart } from '../sso-direct';

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function stubFetch(...responses: Response[]) {
  const fn = vi.fn();
  for (const r of responses) fn.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fn);
  return fn;
}

const start = { clientId: 'cid', clientSecret: 'sec', deviceCode: 'dev', userCode: 'ABCD-EFGH', verificationUri: 'v', verificationUriComplete: 'vc', interval: 5, expiresIn: 600 };

describe('sso-direct', () => {
  it('registers a client, then starts device authorization through the same-origin route', async () => {
    const fetchMock = stubFetch(
      json(200, { clientId: 'cid', clientSecret: 'sec' }),
      json(200, { deviceCode: 'dev', userCode: 'ABCD-EFGH', verificationUri: 'v', verificationUriComplete: 'vc', interval: 5, expiresIn: 600 }),
    );
    await expect(ssoStart('https://my-org.awsapps.com/start', 'ap-southeast-3')).resolves.toEqual(start);
    const [regUrl, regInit] = fetchMock.mock.calls[0];
    expect(regUrl).toBe('/aws-sso/oidc/ap-southeast-3/client/register');
    expect(regInit.credentials).toBe('omit');
    expect(JSON.parse(regInit.body)).toMatchObject({ clientType: 'public', scopes: ['sso:account:access'] });
    const [devUrl, devInit] = fetchMock.mock.calls[1];
    expect(devUrl).toBe('/aws-sso/oidc/ap-southeast-3/device_authorization');
    expect(JSON.parse(devInit.body)).toEqual({ clientId: 'cid', clientSecret: 'sec', startUrl: 'https://my-org.awsapps.com/start' });
  });

  it('refuses a region that is not an AWS region name', async () => {
    const fetchMock = stubFetch();
    await expect(ssoStart('https://x.awsapps.com/start', 'evil.com/x')).rejects.toThrow('not a valid AWS region');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps the token endpoint answers', async () => {
    stubFetch(json(400, { error: 'authorization_pending' }));
    await expect(ssoPoll('us-east-1', start)).resolves.toEqual({ status: 'pending' });
    stubFetch(json(400, { error: 'slow_down' }));
    await expect(ssoPoll('us-east-1', start)).resolves.toEqual({ status: 'pending' });
    stubFetch(json(200, { accessToken: 'tok', expiresIn: 3600 }));
    await expect(ssoPoll('us-east-1', start)).resolves.toEqual({ status: 'success', accessToken: 'tok', expiresIn: 3600 });
    stubFetch(json(400, { error: 'expired_token' }));
    await expect(ssoPoll('us-east-1', start)).rejects.toThrow('expired');
    stubFetch(json(400, { error: 'access_denied' }));
    await expect(ssoPoll('us-east-1', start)).rejects.toThrow('denied');
    stubFetch(json(400, { error: 'invalid_grant', error_description: 'Invalid device code provided' }));
    await expect(ssoPoll('us-east-1', start)).rejects.toThrow('Invalid device code provided');
  });

  it('follows account pages and sends the bearer header', async () => {
    const fetchMock = stubFetch(
      json(200, { accountList: [{ accountId: '111111111111', accountName: 'a', emailAddress: 'a@x' }], nextToken: 'n1' }),
      json(200, { accountList: [{ accountId: '222222222222', accountName: 'b', emailAddress: 'b@x' }] }),
    );
    const accounts = await ssoListAccounts('us-east-1', 'tok');
    expect(accounts.map((a) => a.accountId)).toEqual(['111111111111', '222222222222']);
    expect(fetchMock.mock.calls[0][0]).toBe('/aws-sso/portal/us-east-1/assignment/accounts?max_result=100');
    expect(fetchMock.mock.calls[1][0]).toContain('next_token=n1');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'x-amz-sso_bearer_token': 'tok' });
  });

  it('returns role credentials and reports portal errors', async () => {
    const creds = { accessKeyId: 'ASIA', secretAccessKey: 's', sessionToken: 't', expiration: 1 };
    const fetchMock = stubFetch(json(200, { roleCredentials: creds }));
    await expect(ssoConnect('us-east-1', 'tok', '111111111111', 'ReadOnly')).resolves.toEqual(creds);
    expect(fetchMock.mock.calls[0][0]).toBe('/aws-sso/portal/us-east-1/federation/credentials?account_id=111111111111&role_name=ReadOnly');
    stubFetch(json(401, { message: 'Session token not found or invalid' }));
    await expect(ssoConnect('us-east-1', 'tok', '1', 'r')).rejects.toThrow('Session token not found or invalid');
  });

  it('explains a container that cannot reach AWS', async () => {
    stubFetch(new Response('<html>502</html>', { status: 502 }));
    await expect(ssoListAccounts('us-east-1', 'tok')).rejects.toThrow('AWS CLI tab');
  });
});
