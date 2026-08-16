import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

/**
 * Kurze Rückmeldungen für Aktionen, die nichts auf der Seite verändern —
 * etwa „Bambu Studio wird geöffnet“. Bewusst minimal: ein Text, ein Ton,
 * verschwindet von selbst.
 */
export type ToastTone = 'ok' | 'error' | 'info';

type Toast = { id: number; text: string; tone: ToastTone };

const ToastContext = createContext<(text: string, tone?: ToastTone) => void>(() => {});

const VISIBLE_MS = 4200;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((text: string, tone: ToastTone = 'ok') => {
    const id = nextId.current++;
    setToasts((current) => [...current, { id, text, tone }]);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), VISIBLE_MS);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast toast-${toast.tone}`}
            onClick={() => setToasts((current) => current.filter((t) => t.id !== toast.id))}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (text: string, tone?: ToastTone) => void {
  return useContext(ToastContext);
}
