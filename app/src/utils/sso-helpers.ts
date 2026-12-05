// Small pure helpers for the Identity Center (SSO) sign-in tab.

/**
 * True when the value looks like an IAM Identity Center access portal address
 * (the "Start URL"), e.g. https://my-org.awsapps.com/start or
 * https://ssoins-123.portal.ap-southeast-3.app.aws. Users often paste it into the
 * Backend URL field by mistake.
 */
export function isPortalUrl(raw: string): boolean {
  let host: string;
  try {
    host = new URL(raw.trim()).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host.endsWith('.awsapps.com') || host.endsWith('.app.aws');
}

/** What to tell a user who put the portal address in the Backend URL field. */
export function portalMixUpMessage(url: string): string {
  return `${url} is your AWS access portal address. It goes in Start URL; Backend URL is the SSO helper service you deploy (or use the AWS CLI option instead).`;
}

export interface ExportedCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  /** Expiry as epoch milliseconds, when the output included one. */
  expiration?: number;
}

const ENV_KEYS: Record<string, keyof ExportedCredentials> = {
  AWS_ACCESS_KEY_ID: 'accessKeyId',
  AWS_SECRET_ACCESS_KEY: 'secretAccessKey',
  AWS_SESSION_TOKEN: 'sessionToken',
  AWS_CREDENTIAL_EXPIRATION: 'expiration',
};

const JSON_KEYS: Record<string, keyof ExportedCredentials> = {
  AccessKeyId: 'accessKeyId',
  SecretAccessKey: 'secretAccessKey',
  SessionToken: 'sessionToken',
  Expiration: 'expiration',
};

function build(values: Partial<Record<keyof ExportedCredentials, string>>): ExportedCredentials | null {
  const { accessKeyId, secretAccessKey, sessionToken, expiration } = values;
  if (!accessKeyId || !secretAccessKey || !sessionToken) return null;
  const exp = expiration ? Date.parse(expiration) : NaN;
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken,
    ...(Number.isFinite(exp) ? { expiration: exp } : {}),
  };
}

/**
 * Read the output of `aws configure export-credentials`. Accepts the env formats
 * (`export KEY=value`, `KEY=value`, `set KEY=value`, PowerShell `$Env:KEY="value"`)
 * and the default JSON (process) format. Returns null unless an access key, secret
 * and session token are all present: only short-lived credentials are accepted.
 */
export function parseExportedCredentials(text: string): ExportedCredentials | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const values: Partial<Record<keyof ExportedCredentials, string>> = {};
      for (const [k, field] of Object.entries(JSON_KEYS)) {
        if (typeof obj[k] === 'string') values[field] = obj[k] as string;
      }
      return build(values);
    } catch {
      return null;
    }
  }

  const values: Partial<Record<keyof ExportedCredentials, string>> = {};
  const lineRe = /^\s*(?:export\s+|set\s+|\$env:)?([A-Z_]+)\s*=\s*(.*?)\s*$/i;
  for (const line of trimmed.split(/\r?\n/)) {
    const m = lineRe.exec(line);
    if (!m) continue;
    const field = ENV_KEYS[m[1].toUpperCase()];
    if (!field) continue;
    values[field] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return build(values);
}
