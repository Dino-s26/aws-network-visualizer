// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const cfg = vi.hoisted(() => ({ ssoBackendUrl: '' }));
vi.mock('../../utils/config', async (orig) => {
  const real = (await orig()) as { config: object };
  return { ...real, config: new Proxy(real.config, { get: (t, k) => (k === 'ssoBackendUrl' ? cfg.ssoBackendUrl : Reflect.get(t, k)) }) };
});

import { SsoLoginFlow } from '../SsoLoginFlow';
import { useTopologyStore } from '../../store/topology-store';

const ENV_OUTPUT = 'export AWS_ACCESS_KEY_ID=ASIAEXAMPLE\nexport AWS_SECRET_ACCESS_KEY=secret\nexport AWS_SESSION_TOKEN=token';

function setup() {
  const onConnect = vi.fn();
  render(<SsoLoginFlow onConnect={onConnect} onCancel={vi.fn()} />);
  return onConnect;
}

beforeEach(() => {
  cfg.ssoBackendUrl = '';
  localStorage.clear();
  useTopologyStore.getState().setCredentials(null);
});
afterEach(cleanup);

describe('SsoLoginFlow', () => {
  it('starts on the AWS CLI path when no helper is known, and connects from pasted output', () => {
    const onConnect = setup();
    expect(screen.getByRole('radio', { name: 'AWS CLI' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.change(screen.getByLabelText('Command output'), { target: { value: ENV_OUTPUT } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onConnect).toHaveBeenCalledOnce();
    expect(useTopologyStore.getState().credentials).toMatchObject({
      accessKeyId: 'ASIAEXAMPLE',
      secretAccessKey: 'secret',
      sessionToken: 'token',
      authMethod: 'accessKey',
    });
  });

  it('explains unusable pasted text', () => {
    const onConnect = setup();
    fireEvent.change(screen.getByLabelText('Command output'), { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(onConnect).not.toHaveBeenCalled();
    expect(screen.getByText(/Couldn't find AWS_ACCESS_KEY_ID/)).toBeTruthy();
  });

  it('moves a portal address from Backend URL to Start URL', () => {
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'SSO helper' }));
    fireEvent.change(screen.getByLabelText('Backend URL (SSO helper)'), { target: { value: 'https://my-org.awsapps.com/start' } });
    fireEvent.click(screen.getByRole('button', { name: 'Move it to Start URL' }));
    expect((screen.getByLabelText('Backend URL (SSO helper)') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('Start URL (access portal)') as HTMLInputElement).value).toBe('https://my-org.awsapps.com/start');
  });

  it('does not call out when Connect is pressed with a portal address as the backend', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setup();
    fireEvent.click(screen.getByRole('radio', { name: 'SSO helper' }));
    fireEvent.change(screen.getByLabelText('Backend URL (SSO helper)'), { target: { value: 'https://my-org.awsapps.com/start' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(screen.getByText(/goes in Start URL/)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('hides the Backend URL field when the deployment set a helper', () => {
    cfg.ssoBackendUrl = 'https://abc123.execute-api.ap-southeast-3.amazonaws.com';
    setup();
    expect(screen.getByRole('radio', { name: 'SSO helper' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByLabelText('Backend URL (SSO helper)')).toBeNull();
    expect(screen.getByText('abc123.execute-api.ap-southeast-3.amazonaws.com')).toBeTruthy();
  });
});
