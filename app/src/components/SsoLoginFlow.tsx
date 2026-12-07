import { useState, useRef } from 'react';
import { useTopologyStore } from '../store/topology-store';
import { useIsLight } from '../hooks/useTheme';
import { getConfiguredBackendUrl, getSsoClient, type SsoStartResult, type SsoAccount, type SsoRole } from '../api/sso-api';
import { regionFromStartUrl } from '../utils/sso-helpers';
import { RegionSelect } from './RegionSelect';
import { SearchSelect } from './SearchSelect';
import { SpokeAccountsField } from './SpokeAccountsField';
import { credentialStyles, parseAccountIds } from './credential-styles';

type Step = 'input' | 'authorizing' | 'selectAccount' | 'connecting' | 'error';

interface Props {
  onConnect: () => void;
  onCancel: () => void;
}

/**
 * "SSO" tab: IAM Identity Center device sign-in. By default the calls go through this
 * app's own server (nginx in the image, the Vite dev server locally), so no separate
 * helper is needed; an external helper is used only when SSO_BACKEND_URL is set.
 */
export function SsoLoginFlow({ onConnect, onCancel }: Props) {
  const setCredentials = useTopologyStore((s) => s.setCredentials);
  const setHomeAccountName = useTopologyStore((s) => s.setHomeAccountName);
  const light = useIsLight();
  const c = credentialStyles(light);
  const api = getSsoClient();
  const helperUrl = getConfiguredBackendUrl();

  const [step, setStep] = useState<Step>('input');
  const [error, setError] = useState('');

  // Input step
  const [startUrl, setStartUrl] = useState('');
  const [ssoRegion, setSsoRegion] = useState('us-east-1');
  const [spokeRaw, setSpokeRaw] = useState('');

  // Authorizing step
  const [deviceInfo, setDeviceInfo] = useState<SsoStartResult | null>(null);
  const cancelRef = useRef(false);

  // Select account step
  const [accessToken, setAccessToken] = useState('');
  const [accounts, setAccounts] = useState<SsoAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [roles, setRoles] = useState<SsoRole[]>([]);
  const [selectedRole, setSelectedRole] = useState('');
  const [loadingRoles, setLoadingRoles] = useState(false);

  const inputCls = c.input;
  const labelCls = c.label;
  const btnPrimary = c.btnPrimary;
  const btnSecondary = c.btnSecondary;

  const handleError = (msg: string) => {
    setError(msg);
    setStep('error');
  };

  const handleStartUrlChange = (value: string) => {
    setStartUrl(value);
    const region = regionFromStartUrl(value);
    if (region) setSsoRegion(region);
  };

  // Load the roles available for an account. Driven from the paths that pick an
  // account (the dropdown, and the single-account auto-select below) rather than
  // from an effect on selectedAccountId. The token is a parameter because
  // handleStart has it in hand before the accessToken state update is applied.
  const loadRoles = (accountId: string, token: string) => {
    setLoadingRoles(true);
    setSelectedRole('');
    api.listRoles(ssoRegion, token, accountId)
      .then((r) => {
        setRoles(r);
        if (r.length === 1) setSelectedRole(r[0].roleName);
      })
      .catch((err) => handleError(err instanceof Error ? err.message : 'Failed to load roles'))
      .finally(() => setLoadingRoles(false));
  };

  const handleAccountChange = (accountId: string) => {
    // Picking the same account again keeps its roles and the chosen role.
    if (accountId === selectedAccountId) return;
    setSelectedAccountId(accountId);
    if (accountId) loadRoles(accountId, accessToken);
  };

  // Start SSO flow
  const handleStart = async () => {
    const url = startUrl.trim();
    if (!url) return handleError('Start URL is required');
    if (!/^https:\/\//i.test(url)) return handleError('Start URL must start with https://, e.g. https://my-org.awsapps.com/start');

    setStep('authorizing');
    cancelRef.current = false;

    try {
      const result = await api.start(url, ssoRegion);
      setDeviceInfo(result);

      // Open verification URL in new tab
      window.open(result.verificationUriComplete, '_blank', 'noopener,noreferrer');

      // Start polling
      const interval = (result.interval || 5) * 1000;
      let elapsed = 0;
      const timeout = (result.expiresIn || 600) * 1000;

      while (!cancelRef.current && elapsed < timeout) {
        await new Promise((r) => setTimeout(r, interval));
        if (cancelRef.current) return;
        elapsed += interval;

        try {
          const poll = await api.poll(ssoRegion, result);
          if (poll.status === 'success' && poll.accessToken) {
            setAccessToken(poll.accessToken);
            const accts = await api.listAccounts(ssoRegion, poll.accessToken);
            setAccounts(accts);
            // Clear any account/role picked under the PREVIOUS token. Re-entering
            // this flow via "Try Again" keeps the component mounted, so without
            // this the role dropdown would still hold roles listed for the old
            // session — stale at best, and cross-org if the retry used a
            // different Start URL. Roles are refetched below (single account) or
            // when the user picks one.
            setSelectedAccountId('');
            setRoles([]);
            setSelectedRole('');
            if (accts.length === 1) {
              setSelectedAccountId(accts[0].accountId);
              loadRoles(accts[0].accountId, poll.accessToken);
            }
            setStep('selectAccount');
            return;
          }
        } catch (pollErr) {
          const msg = (pollErr as { message?: string }).message ?? '';
          if (/expired|denied/i.test(msg)) {
            handleError(msg);
            return;
          }
          // Ignore transient errors during polling
        }
      }

      if (!cancelRef.current) {
        handleError('Authorization timed out. Please try again.');
      }
    } catch (err) {
      if (!cancelRef.current) {
        handleError(err instanceof Error ? err.message : 'Failed to start SSO flow');
      }
    }
  };

  const handleCancel = () => {
    cancelRef.current = true;
    setStep('input');
  };

  // Connect with selected account/role
  const handleConnect = async () => {
    if (!selectedAccountId || !selectedRole) return;
    setStep('connecting');
    try {
      const creds = await api.connect(ssoRegion, accessToken, selectedAccountId, selectedRole);
      const selectedAccount = accounts.find((a) => a.accountId === selectedAccountId);
      setHomeAccountName(selectedAccount?.accountName ?? null);
      setCredentials({
        accessKeyId: creds.accessKeyId,
        secretAccessKey: creds.secretAccessKey,
        sessionToken: creds.sessionToken,
        region: ssoRegion,
        authMethod: 'sso',
        ssoMeta: {
          expiration: creds.expiration,
          ssoRegion,
          accountId: selectedAccountId,
          roleName: selectedRole,
        },
        spokeAccounts: parseAccountIds(spokeRaw),
      });
      onConnect();
    } catch (err) {
      handleError(err instanceof Error ? err.message : 'Failed to get credentials');
    }
  };

  // Input step
  if (step === 'input') {
    return (
      <div className="space-y-3">
        <div>
          <label htmlFor="sso-start-url" className={labelCls}>Start URL (access portal)</label>
          <input
            id="sso-start-url"
            type="url"
            value={startUrl}
            onChange={(e) => handleStartUrlChange(e.target.value)}
            className={inputCls}
            placeholder="https://my-org.awsapps.com/start"
          />
        </div>
        <div>
          <label htmlFor="sso-region" className={labelCls}>Identity Center region</label>
          <RegionSelect id="sso-region" value={ssoRegion} onChange={setSsoRegion} light={light} className={inputCls} />
        </div>
        <p className={c.hint}>
          {helperUrl ? (
            <>Sign-in goes through the SSO helper at <span className="font-mono">{new URL(helperUrl).host}</span>.</>
          ) : (
            <>Connect opens the AWS approval page in a new tab. Sign-in calls pass through this app&apos;s own server; nothing is stored.</>
          )}
        </p>
        <SpokeAccountsField id="sso-spoke-accounts" value={spokeRaw} onChange={setSpokeRaw} light={light} />
        <div className="flex gap-2 pt-2">
          <button onClick={handleStart} className={btnPrimary}>
            Connect
          </button>
          <button onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // Authorizing step
  if (step === 'authorizing') {
    return (
      <div className="space-y-4 text-center py-4">
        <div className={`animate-spin w-8 h-8 mx-auto border-2 border-t-transparent rounded-full ${light ? 'border-blue-500' : 'border-blue-400'}`} />
        <div>
          <p className={`text-sm font-medium ${light ? 'text-slate-700' : 'text-slate-200'}`}>
            Waiting for authorization...
          </p>
          <p className={`text-xs mt-1 ${light ? 'text-slate-500' : 'text-slate-400'}`}>
            A browser tab has been opened. Complete the sign-in there.
          </p>
        </div>
        {deviceInfo && (
          <div className={`rounded-lg p-4 ${light ? 'bg-slate-50 border border-slate-200/80' : 'bg-slate-700/50 border border-slate-600'}`}>
            <p className={`text-[10px] font-medium mb-1.5 ${light ? 'text-slate-500' : 'text-slate-400'}`}>Your verification code</p>
            <p className={`text-lg font-mono font-bold tracking-widest ${light ? 'text-slate-700' : 'text-white'}`}>
              {deviceInfo.userCode}
            </p>
            <a
              href={deviceInfo.verificationUriComplete}
              target="_blank"
              rel="noopener noreferrer"
              className={`text-[11px] underline mt-1.5 inline-block ${light ? 'text-blue-600 hover:text-blue-700' : 'text-blue-400 hover:text-blue-300'}`}
            >
              Open authorization page
            </a>
          </div>
        )}
        <button onClick={handleCancel} className={`text-xs ${light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-slate-200'}`}>
          Cancel
        </button>
      </div>
    );
  }

  // Select account step
  if (step === 'selectAccount') {
    return (
      <div className="space-y-3">
        <div className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] ${light ? 'bg-emerald-50 text-emerald-700' : 'bg-emerald-900/20 text-emerald-400'}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          SSO authenticated successfully
        </div>
        <div>
          <label htmlFor="sso-account" className={labelCls}>Account</label>
          <SearchSelect
            id="sso-account"
            value={selectedAccountId}
            onChange={handleAccountChange}
            options={accounts.map((a) => ({ value: a.accountId, label: a.accountName, hint: a.accountId }))}
            light={light}
            className={inputCls}
            placeholder="Select an account..."
            searchLabel="Search accounts"
            searchPlaceholder="Search name or ID"
            listLabel="Accounts"
            emptyText="No account matches"
          />
        </div>
        {selectedAccountId && (
          <div>
            <label htmlFor="sso-role" className={labelCls}>Role</label>
            {loadingRoles ? (
              // Keep an element with id="sso-role" mounted while roles load, so the
              // label above is never left pointing at nothing (a screen reader would
              // otherwise announce "Role" with no associated control). aria-busy
              // tells assistive tech the value is still arriving.
              <p
                id="sso-role"
                aria-busy="true"
                className={`text-xs ${light ? 'text-slate-400' : 'text-slate-500'}`}
              >
                Loading roles...
              </p>
            ) : (
              <SearchSelect
                id="sso-role"
                value={selectedRole}
                onChange={setSelectedRole}
                options={roles.map((r) => ({ value: r.roleName, label: r.roleName }))}
                light={light}
                className={inputCls}
                placeholder="Select a role..."
                searchLabel="Search roles"
                searchPlaceholder="Search role name"
                listLabel="Roles"
                emptyText="No role matches"
              />
            )}
          </div>
        )}
        <div className="flex gap-2 pt-2">
          <button
            onClick={handleConnect}
            disabled={!selectedAccountId || !selectedRole}
            className={`${btnPrimary} ${(!selectedAccountId || !selectedRole) ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            Connect
          </button>
          <button onClick={onCancel} className={btnSecondary}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // Connecting step
  if (step === 'connecting') {
    return (
      <div className="space-y-4 text-center py-6">
        <div className={`animate-spin w-8 h-8 mx-auto border-2 border-t-transparent rounded-full ${light ? 'border-blue-500' : 'border-blue-400'}`} />
        <p className={`text-sm ${light ? 'text-slate-600' : 'text-slate-300'}`}>Fetching credentials...</p>
      </div>
    );
  }

  // Error step
  return (
    <div className="space-y-4 text-center py-4">
      <div className={`rounded-lg p-3 ${light ? 'bg-red-50 border border-red-200' : 'bg-red-900/20 border border-red-800/30'}`}>
        <p className={`text-sm ${light ? 'text-red-700' : 'text-red-400'}`}>{error}</p>
      </div>
      <div className="flex gap-2">
        <button
          onClick={() => { setError(''); setStep('input'); }}
          className={btnPrimary}
        >
          Try Again
        </button>
        <button onClick={onCancel} className={btnSecondary}>
          Cancel
        </button>
      </div>
    </div>
  );
}
