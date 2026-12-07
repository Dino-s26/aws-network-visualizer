// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const cfg = vi.hoisted(() => ({ ssoBackendUrl: '' }));
vi.mock('../../utils/config', async (orig) => {
  const real = (await orig()) as { config: object };
  return { ...real, config: new Proxy(real.config, { get: (t, k) => (k === 'ssoBackendUrl' ? cfg.ssoBackendUrl : Reflect.get(t, k)) }) };
});

import { CredentialsModal } from '../CredentialsModal';
import { SsoLoginFlow } from '../SsoLoginFlow';
import { useTopologyStore } from '../../store/topology-store';

const ENV_OUTPUT = 'export AWS_ACCESS_KEY_ID=ASIAEXAMPLE\nexport AWS_SECRET_ACCESS_KEY=secret\nexport AWS_SESSION_TOKEN=token';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  cfg.ssoBackendUrl = '';
  useTopologyStore.getState().setCredentials(null);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CredentialsModal tabs', () => {
  it('shows "AWS CLI (Temporary STS)" first and "SSO" second, with no old key form', () => {
    render(<CredentialsModal onClose={vi.fn()} onConnect={vi.fn()} />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['AWS CLI (Temporary STS)', 'SSO']);
    expect(screen.getByRole('tab', { name: 'AWS CLI (Temporary STS)' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByLabelText('Access Key ID')).toBeNull();
  });

  it('connects from pasted CLI output', () => {
    const onConnect = vi.fn();
    render(<CredentialsModal onClose={vi.fn()} onConnect={onConnect} />);
    fireEvent.change(screen.getByLabelText('Command output'), { target: { value: ENV_OUTPUT } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onConnect).toHaveBeenCalledOnce();
    expect(useTopologyStore.getState().credentials).toMatchObject({ accessKeyId: 'ASIAEXAMPLE', sessionToken: 'token', authMethod: 'accessKey' });
  });

  it('explains unusable pasted text and does not connect', () => {
    const onConnect = vi.fn();
    render(<CredentialsModal onClose={vi.fn()} onConnect={onConnect} />);
    fireEvent.change(screen.getByLabelText('Command output'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onConnect).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain("Couldn't find an access key");
  });
});

describe('SsoLoginFlow', () => {
  it('asks only for Start URL and region, and reads the region from a newer portal address', () => {
    render(<SsoLoginFlow onConnect={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByLabelText(/Backend URL/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Start URL (access portal)'), { target: { value: 'https://ssoins-1.portal.ap-southeast-3.app.aws' } });
    expect(screen.getByLabelText('Identity Center region').textContent).toContain('Jakarta');
  });

  it('signs in through the built-in route, then gets role credentials', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ clientId: 'cid', clientSecret: 'sec' }))
      .mockResolvedValueOnce(json({ deviceCode: 'dev', userCode: 'ABCD-EFGH', verificationUri: 'v', verificationUriComplete: 'https://device.sso.us-east-1.amazonaws.com/?user_code=ABCD-EFGH', interval: 1, expiresIn: 60 }))
      .mockResolvedValueOnce(json({ accessToken: 'tok' }))
      .mockResolvedValueOnce(json({ accountList: [{ accountId: '111111111111', accountName: 'net', emailAddress: 'n@x' }] }))
      .mockResolvedValueOnce(json({ roleList: [{ roleName: 'ReadOnly', accountId: '111111111111' }] }))
      .mockResolvedValueOnce(json({ roleCredentials: { accessKeyId: 'ASIA1', secretAccessKey: 's', sessionToken: 't', expiration: 99 } }));
    vi.stubGlobal('fetch', fetchMock);
    const openMock = vi.fn();
    vi.stubGlobal('open', openMock);
    const onConnect = vi.fn();
    render(<SsoLoginFlow onConnect={onConnect} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Start URL (access portal)'), { target: { value: 'https://my-org.awsapps.com/start' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    });
    expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(screen.getByText('SSO authenticated successfully')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    });
    expect(onConnect).toHaveBeenCalledOnce();
    expect(useTopologyStore.getState().credentials).toMatchObject({ accessKeyId: 'ASIA1', authMethod: 'sso', ssoMeta: { accountId: '111111111111', roleName: 'ReadOnly' } });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/aws-sso/oidc/us-east-1/client/register',
      '/aws-sso/oidc/us-east-1/device_authorization',
      '/aws-sso/oidc/us-east-1/token',
      '/aws-sso/portal/us-east-1/assignment/accounts?max_result=100',
      '/aws-sso/portal/us-east-1/assignment/roles?account_id=111111111111&max_result=100',
      '/aws-sso/portal/us-east-1/federation/credentials?account_id=111111111111&role_name=ReadOnly',
    ]);
  });

  it('searches accounts and roles when there are several', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ clientId: 'cid', clientSecret: 'sec' }))
      .mockResolvedValueOnce(json({ deviceCode: 'dev', userCode: 'ABCD-EFGH', verificationUri: 'v', verificationUriComplete: 'https://device.sso.us-east-1.amazonaws.com/?user_code=ABCD-EFGH', interval: 1, expiresIn: 60 }))
      .mockResolvedValueOnce(json({ accessToken: 'tok' }))
      .mockResolvedValueOnce(json({ accountList: [
        { accountId: '111111111111', accountName: 'net-prod', emailAddress: 'a@x' },
        { accountId: '222222222222', accountName: 'net-dev', emailAddress: 'b@x' },
      ] }))
      .mockResolvedValueOnce(json({ roleList: [
        { roleName: 'ReadOnly', accountId: '222222222222' },
        { roleName: 'NetworkAdmin', accountId: '222222222222' },
      ] }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('open', vi.fn());
    render(<SsoLoginFlow onConnect={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Start URL (access portal)'), { target: { value: 'https://my-org.awsapps.com/start' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(screen.getByLabelText('Account').textContent).toContain('Select an account...');
    fireEvent.click(screen.getByLabelText('Account'));
    const accountSearch = screen.getByRole('combobox', { name: 'Search accounts' });
    fireEvent.change(accountSearch, { target: { value: '2222' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await act(async () => {
      fireEvent.keyDown(accountSearch, { key: 'Enter' });
    });
    expect(screen.getByLabelText('Account').textContent).toContain('net-dev');
    fireEvent.click(screen.getByLabelText('Role'));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search roles' }), { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('option', { name: /NetworkAdmin/ }));
    expect(screen.getByLabelText('Role').textContent).toContain('NetworkAdmin');
    expect(screen.getByRole('button', { name: 'Connect' }).hasAttribute('disabled')).toBe(false);
    expect(fetchMock.mock.calls[4][0]).toBe('/aws-sso/portal/us-east-1/assignment/roles?account_id=222222222222&max_result=100');
  });

  it('rejects a Start URL that is not https without calling out', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<SsoLoginFlow onConnect={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Start URL (access portal)'), { target: { value: 'my-org.awsapps.com/start' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(screen.getByText(/must start with https/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the external helper when the deployment set one', () => {
    cfg.ssoBackendUrl = 'https://abc123.execute-api.ap-southeast-3.amazonaws.com';
    render(<SsoLoginFlow onConnect={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText('abc123.execute-api.ap-southeast-3.amazonaws.com')).toBeTruthy();
  });
});
