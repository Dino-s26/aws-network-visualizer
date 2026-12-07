import { useState } from 'react';
import { useTopologyStore } from '../store/topology-store';
import { config } from '../utils/config';
import { parseExportedCredentials } from '../utils/sso-helpers';
import { RegionSelect } from './RegionSelect';
import { SpokeAccountsField } from './SpokeAccountsField';
import { credentialStyles, parseAccountIds } from './credential-styles';

const CLI_LOGIN = 'aws sso login --profile <your-profile>';
const CLI_EXPORT = 'aws configure export-credentials --profile <your-profile> --format env';

interface Props {
  onConnect: () => void;
  onCancel: () => void;
  light: boolean;
}

/**
 * "AWS CLI (Temporary STS)" tab: paste short-lived credentials printed by the AWS CLI
 * (export-credentials, sts get-session-token or sts assume-role). Nothing is saved.
 */
export function CliCredentialsForm({ onConnect, onCancel, light }: Props) {
  const setCredentials = useTopologyStore((s) => s.setCredentials);
  const c = credentialStyles(light);
  const [pasted, setPasted] = useState('');
  const [region, setRegion] = useState(config.defaultRegion);
  const [spokeRaw, setSpokeRaw] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const creds = parseExportedCredentials(pasted);
    if (!creds) {
      setError(
        "Couldn't find an access key, secret key and session token in the pasted text. Paste the whole output of one of the commands above.",
      );
      return;
    }
    setPasted('');
    setCredentials({
      accessKeyId: creds.accessKeyId,
      secretAccessKey: creds.secretAccessKey,
      sessionToken: creds.sessionToken,
      region,
      authMethod: 'accessKey',
      spokeAccounts: parseAccountIds(spokeRaw),
    });
    onConnect();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <p className={c.hint}>
        Sign in with the AWS CLI, then paste what the second command prints. The output of{' '}
        <span className="font-mono">aws sts get-session-token</span> or <span className="font-mono">assume-role</span> works too.
      </p>
      <pre className={c.code}>{`${CLI_LOGIN}\n${CLI_EXPORT}`}</pre>
      <div>
        <label htmlFor="cli-output" className={c.label}>Command output</label>
        <textarea
          id="cli-output"
          value={pasted}
          onChange={(e) => {
            setPasted(e.target.value);
            setError('');
          }}
          rows={4}
          spellCheck={false}
          autoComplete="off"
          className={`${c.input} font-mono text-[11px]`}
          placeholder={'export AWS_ACCESS_KEY_ID=...\nexport AWS_SECRET_ACCESS_KEY=...\nexport AWS_SESSION_TOKEN=...'}
        />
        {error && (
          <p role="alert" className={`text-[11px] mt-1.5 ${light ? 'text-red-600' : 'text-red-400'}`}>
            {error}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="cli-region" className={c.label}>Region</label>
        <RegionSelect id="cli-region" value={region} onChange={setRegion} light={light} className={c.input} />
      </div>
      <SpokeAccountsField id="cli-spoke-accounts" value={spokeRaw} onChange={setSpokeRaw} light={light} />
      <p className={c.hint}>
        Temporary credentials only (with a session token). Use a least-privilege, read-only role. Nothing is saved.
      </p>
      <div className="flex gap-2 pt-2">
        <button type="submit" className={c.btnPrimary}>Connect</button>
        <button type="button" onClick={onCancel} className={c.btnSecondary}>Cancel</button>
      </div>
    </form>
  );
}
