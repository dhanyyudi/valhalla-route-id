import type { ReactNode } from 'react';

/** The small parts every panel shares: logo, section heading, switch, banner and icons. */

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="shrink-0" width={size} height={size} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <rect x="10" y="10" width="104" height="104" rx="26" fill="#1C1C1E" />
      <rect x="4" y="4" width="104" height="104" rx="26" fill="#A9C6E8" stroke="#1C1C1E" strokeWidth="6" />
      <path d="M32 82 L32 32 L80 80 L80 32" stroke="#1C1C1E" strokeWidth="17" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M32 82 L32 32 L80 80 L80 32" stroke="#E8825F" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="82" r="10" fill="#FFFFFF" stroke="#1C1C1E" strokeWidth="5" />
      <circle cx="80" cy="30" r="11" fill="#F2DE9B" stroke="#1C1C1E" strokeWidth="5" />
    </svg>
  );
}

/** One titled group of controls in the left panel. */
export function Section({ title, action, children, testId }: { title: string; action?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-2" data-testid={testId}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="label">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A labelled on/off row; the whole row is the target. */
export function Switch({ label, checked, onChange, testId }: { label: string; checked: boolean; onChange: (checked: boolean) => void; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      className="flex w-full items-center justify-between gap-3 rounded-sm text-left text-[14px] leading-5 max-desk:min-h-11"
      onClick={() => onChange(!checked)}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`flex h-6 w-10 shrink-0 items-center rounded-pill border-2 border-border p-0.5 ${checked ? 'justify-end bg-success' : 'bg-surface-sunken'}`}
      >
        <span className="size-4 rounded-pill border-2 border-border bg-surface" />
      </span>
    </button>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

const TONE_CLASS: Record<Tone, string> = {
  info: 'bg-info text-info-ink',
  success: 'bg-success text-success-ink',
  warning: 'bg-warning text-warning-ink',
  danger: 'bg-danger text-danger-ink',
  neutral: 'bg-surface-sunken text-text-body',
};

const TONE_ICON: Record<Tone, ReactNode> = {
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></>,
  success: <path d="m4 12 5 5L20 6" />,
  warning: <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17v.5" /></>,
  danger: <><circle cx="12" cy="12" r="9" /><path d="M8 8l8 8M16 8l-8 8" /></>,
  neutral: <><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></>,
};

/** A coloured notice. The colour only repeats what the words already say. */
export function Banner({ tone, children, role, testId }: { tone: Tone; children: ReactNode; role?: 'status' | 'alert'; testId?: string }) {
  return (
    <div role={role} data-testid={testId} className={`flex items-start gap-2.5 rounded-[12px] border-2 border-border px-3 py-2.5 text-[13px] leading-[19px] ${TONE_CLASS[tone]}`}>
      <Icon size={18}>{TONE_ICON[tone]}</Icon>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}

/** A 24-unit line icon in the current text colour. */
export function Icon({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg className="shrink-0" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}
