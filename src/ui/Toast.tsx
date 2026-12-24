import { useEffect } from 'react';
import { create } from 'zustand';
import { Icon } from './kit';

interface ToastState {
  message: string | null;
  tone: 'ok' | 'error';
  nonce: number;
  show(message: string, tone?: 'ok' | 'error'): void;
  dismiss(): void;
}

/** One toast at a time: a newer message replaces the one on screen. */
export const useToast = create<ToastState>((set, get) => ({
  message: null,
  tone: 'ok',
  nonce: 0,
  show(message, tone = 'ok') { set({ message, tone, nonce: get().nonce + 1 }); },
  dismiss() { set({ message: null }); },
}));

/** Copy text and say whether it worked; `execCommand` covers browsers without the async API. */
export async function copyText(text: string, what: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (!ok) throw new Error('copy refused');
    }
    useToast.getState().show(`${what} disalin.`);
  } catch {
    useToast.getState().show(`${what} gagal disalin karena browser menolak akses ke papan klip.`, 'error');
  }
}

export function Toast() {
  const message = useToast(state => state.message);
  const tone = useToast(state => state.tone);
  const nonce = useToast(state => state.nonce);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => useToast.getState().dismiss(), 4000);
    return () => clearTimeout(timer);
  }, [message, nonce]);
  if (!message) return null;
  return (
    <div
      key={nonce}
      role="status"
      data-testid="toast"
      className={`enter fixed right-4 bottom-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-[12px] border-2 border-border px-3.5 py-3 text-[14px] leading-5 desk:right-6 desk:bottom-6 ${tone === 'error' ? 'bg-surface text-text shadow-[4px_4px_0_#F2B8A8]' : 'bg-text text-text-inverse shadow-[4px_4px_0_#A9C6E8]'}`}
    >
      <span className={`flex size-[22px] shrink-0 items-center justify-center rounded-pill border-2 ${tone === 'error' ? 'border-border bg-danger text-danger-ink' : 'border-text-inverse bg-success text-text'}`}>
        <Icon size={11}>{tone === 'error' ? <path d="M7 7l10 10M17 7 7 17" /> : <path d="m4 12 5 5L20 6" />}</Icon>
      </span>
      {message}
    </div>
  );
}
