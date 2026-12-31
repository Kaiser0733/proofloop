export type ClaimRow = {
  id: string;
  verdict: 'pass' | 'fail' | 'unverified';
  confidence: number;
  timestamps: string[];
  claim: string;
  observed: string;
  reason: string;
  fixInstruction: string | null;
};

export const CLAIM_LABELS: Record<string, string> = {
  C1: 'Login flow',
  C2: 'Dashboard',
  C3: 'Session refresh',
  C4: 'Invalid login',
  C5: 'Empty form',
  C6: 'Sign out',
  C7: '390px mobile',
};

export const VERDICT_STYLE = {
  fail: {
    color: '#FDA4AF',
    bg: 'rgba(244,63,94,0.14)',
    border: 'rgba(244,63,94,0.5)',
    label: 'FAIL',
  },
  unverified: {
    color: '#FCD34D',
    bg: 'rgba(245,158,11,0.14)',
    border: 'rgba(245,158,11,0.5)',
    label: 'UNVERIFIED',
  },
  pass: {
    color: '#6EE7B7',
    bg: 'rgba(16,185,129,0.14)',
    border: 'rgba(52,211,153,0.5)',
    label: 'PASS',
  },
} as const;
