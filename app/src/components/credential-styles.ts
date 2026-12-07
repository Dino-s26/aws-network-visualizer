// Shared class names for the two sign-in tabs (AWS CLI and SSO).
export function credentialStyles(light: boolean) {
  return {
    input: `w-full border rounded-lg px-3 py-2 text-sm transition-colors focus:outline-none ${
      light
        ? 'bg-white border-slate-200 text-slate-700 placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-400/15'
        : 'bg-slate-700 border-slate-600 text-white focus:border-blue-500'
    }`,
    label: `block text-xs font-medium mb-1.5 ${light ? 'text-slate-600' : 'text-slate-400'}`,
    hint: `text-[11px] ${light ? 'text-slate-500' : 'text-slate-400'}`,
    code: `text-[10px] font-mono rounded-md px-2.5 py-2 overflow-x-auto whitespace-pre select-all ${
      light ? 'bg-slate-100 text-slate-700' : 'bg-slate-900/60 text-slate-200'
    }`,
    btnPrimary: `flex-1 text-sm font-medium rounded-lg py-2.5 transition-colors ${
      light ? 'bg-blue-500 text-white shadow-sm hover:bg-blue-600' : 'bg-blue-600 text-white hover:bg-blue-500'
    }`,
    btnSecondary: `flex-1 text-sm font-medium rounded-lg py-2.5 transition-colors ${
      light ? 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
    }`,
    toggle: `flex items-center gap-1.5 text-xs transition-colors ${light ? 'text-slate-500 hover:text-slate-700' : 'text-slate-400 hover:text-slate-300'}`,
    divider: `border-t pt-3 mt-1 ${light ? 'border-slate-200/80' : 'border-slate-700'}`,
  };
}

/** Split a free-form list of 12-digit account IDs (commas, spaces or new lines). */
export function parseAccountIds(raw: string): string[] | undefined {
  const ids = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  return ids.length ? ids : undefined;
}
