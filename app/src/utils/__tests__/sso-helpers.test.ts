import { describe, expect, it } from 'vitest';
import { isPortalUrl, parseExportedCredentials, portalMixUpMessage, regionFromStartUrl } from '../sso-helpers';

describe('isPortalUrl', () => {
  it('spots access portal addresses', () => {
    expect(isPortalUrl('https://my-org.awsapps.com/start')).toBe(true);
    expect(isPortalUrl(' https://d-1234567890.awsapps.com/start/# ')).toBe(true);
    expect(isPortalUrl('https://ssoins-abc.portal.ap-southeast-3.app.aws')).toBe(true);
  });

  it('leaves helper and junk values alone', () => {
    expect(isPortalUrl('https://abc123.execute-api.us-east-1.amazonaws.com')).toBe(false);
    expect(isPortalUrl('http://localhost:3001')).toBe(false);
    expect(isPortalUrl('https://awsapps.com.evil.example')).toBe(false);
    expect(isPortalUrl('not a url')).toBe(false);
    expect(isPortalUrl('')).toBe(false);
  });

  it('names the right field in the message', () => {
    expect(portalMixUpMessage('https://x.awsapps.com/start')).toContain('goes in Start URL');
  });
});

describe('parseExportedCredentials', () => {
  const want = { accessKeyId: 'ASIAEXAMPLE', secretAccessKey: 'secret/+=', sessionToken: 'tok==' };

  it('reads --format env output', () => {
    const out = [
      'export AWS_ACCESS_KEY_ID=ASIAEXAMPLE',
      'export AWS_SECRET_ACCESS_KEY=secret/+=',
      'export AWS_SESSION_TOKEN=tok==',
      'export AWS_CREDENTIAL_EXPIRATION=2026-12-05T16:00:00+00:00',
    ].join('\n');
    expect(parseExportedCredentials(out)).toEqual({ ...want, expiration: Date.parse('2026-12-05T16:00:00Z') });
  });

  it('reads env-no-export, Windows set and PowerShell lines with quotes', () => {
    expect(parseExportedCredentials('AWS_ACCESS_KEY_ID=ASIAEXAMPLE\r\nAWS_SECRET_ACCESS_KEY="secret/+="\r\nAWS_SESSION_TOKEN=\'tok==\'')).toEqual(want);
    expect(parseExportedCredentials('set AWS_ACCESS_KEY_ID=ASIAEXAMPLE\nset AWS_SECRET_ACCESS_KEY=secret/+=\nset AWS_SESSION_TOKEN=tok==')).toEqual(want);
    expect(parseExportedCredentials('$Env:AWS_ACCESS_KEY_ID="ASIAEXAMPLE"\n$Env:AWS_SECRET_ACCESS_KEY="secret/+="\n$Env:AWS_SESSION_TOKEN="tok=="')).toEqual(want);
  });

  it('reads the default JSON (process) output', () => {
    const json = JSON.stringify({ Version: 1, AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret/+=', SessionToken: 'tok==', Expiration: 'bad date' });
    expect(parseExportedCredentials(json)).toEqual(want);
  });

  it('reads the JSON of aws sts get-session-token / assume-role', () => {
    const json = JSON.stringify({ Credentials: { AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'secret/+=', SessionToken: 'tok==', Expiration: '2026-12-05T16:00:00Z' }, AssumedRoleUser: {} });
    expect(parseExportedCredentials(json)).toEqual({ ...want, expiration: Date.parse('2026-12-05T16:00:00Z') });
  });

  it('rejects incomplete or long-lived credentials', () => {
    expect(parseExportedCredentials('export AWS_ACCESS_KEY_ID=AKIA\nexport AWS_SECRET_ACCESS_KEY=s')).toBeNull();
    expect(parseExportedCredentials('{"AccessKeyId":"A","SecretAccessKey":"s"}')).toBeNull();
    expect(parseExportedCredentials('{broken')).toBeNull();
    expect(parseExportedCredentials('   ')).toBeNull();
  });
});

describe('regionFromStartUrl', () => {
  it('reads the region from a newer portal address only', () => {
    expect(regionFromStartUrl('https://ssoins-7223abc.portal.ap-southeast-3.app.aws')).toBe('ap-southeast-3');
    expect(regionFromStartUrl('https://my-org.awsapps.com/start')).toBeNull();
    expect(regionFromStartUrl('nonsense')).toBeNull();
  });
});
