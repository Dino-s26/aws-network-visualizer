import { useState } from 'react';
import { credentialStyles } from './credential-styles';

interface Props {
  id: string;
  value: string;
  onChange: (v: string) => void;
  light: boolean;
}

/** Optional "Multi-Account VPC Discovery" section shared by both sign-in tabs. */
export function SpokeAccountsField({ id, value, onChange, light }: Props) {
  const [open, setOpen] = useState(false);
  const c = credentialStyles(light);
  return (
    <div className={c.divider}>
      <button type="button" onClick={() => setOpen(!open)} className={c.toggle} aria-expanded={open}>
        <span className={`transition-transform ${open ? 'rotate-90' : ''}`}>&#9654;</span>
        Multi-Account VPC Discovery (optional)
      </button>
      {open && (
        <div className="mt-2">
          <label htmlFor={id} className={c.label}>Spoke Account IDs</label>
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={c.input}
            placeholder="222222222222, 333333333333"
          />
          <p className="text-[10px] mt-1.5 text-slate-500">
            Comma-separated. The app assumes the NetworkReadOnlyRole role in each account to fetch VPC names and CIDRs.
          </p>
        </div>
      )}
    </div>
  );
}
