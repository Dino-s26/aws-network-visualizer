import { useState } from 'react';
import { useIsLight } from '../hooks/useTheme';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { SsoLoginFlow } from './SsoLoginFlow';
import { CliCredentialsForm } from './CliCredentialsForm';

interface Props {
  onClose: () => void;
  onConnect: () => void;
}

type AuthTab = 'cli' | 'sso';

export function CredentialsModal({ onClose, onConnect }: Props) {
  const light = useIsLight();
  const [activeTab, setActiveTab] = useState<AuthTab>('cli');
  const trapRef = useFocusTrap(true, onClose);

  const tabCls = (active: boolean) =>
    `flex-1 text-xs font-medium py-2 rounded-md transition-all ${
      active
        ? light
          ? 'bg-white text-slate-700 shadow-sm ring-1 ring-slate-200/70'
          : 'bg-slate-700 text-white shadow-sm'
        : light
          ? 'text-slate-500 hover:text-slate-700'
          : 'text-slate-400 hover:text-slate-200'
    }`;

  // Only a click on the backdrop itself dismisses — clicks inside the dialog
  // bubble up to here but keep `target` on the panel, so the panel needs no
  // stopPropagation handler of its own.
  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    // Backdrop is click-to-dismiss only and deliberately not focusable; the
    // focus trap already closes the dialog on Escape.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className={`fixed inset-0 z-50 flex items-center justify-center ${light ? 'bg-slate-900/30 backdrop-blur-md' : 'bg-black/60'}`} onClick={handleBackdropClick}>
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="credentials-modal-title"
        className={`rounded-2xl border p-7 w-[460px] ${light ? 'bg-[#fafbfc] border-slate-200/70 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.18)]' : 'bg-slate-800 border-slate-600 shadow-2xl'}`}
      >
        <h2 id="credentials-modal-title" className={`text-[17px] font-semibold mb-5 tracking-tight ${light ? 'text-slate-700' : 'text-white'}`}>Connect to AWS</h2>

        {/* Tab bar */}
        <div role="tablist" className={`flex gap-1 p-1 rounded-lg mb-5 ${light ? 'bg-slate-100/80' : 'bg-slate-900/50'}`}>
          <button role="tab" aria-selected={activeTab === 'cli'} onClick={() => setActiveTab('cli')} className={tabCls(activeTab === 'cli')}>
            AWS CLI (Temporary STS)
          </button>
          <button role="tab" aria-selected={activeTab === 'sso'} onClick={() => setActiveTab('sso')} className={tabCls(activeTab === 'sso')}>
            SSO
          </button>
        </div>

        {activeTab === 'cli' ? (
          <CliCredentialsForm onConnect={onConnect} onCancel={onClose} light={light} />
        ) : (
          <SsoLoginFlow onConnect={onConnect} onCancel={onClose} />
        )}

        <p className={`mt-4 text-[10px] text-center ${light ? 'text-slate-400' : 'text-slate-500'}`}>
          Credentials are stored in memory only and never persisted.
        </p>
      </div>
    </div>
  );
}
