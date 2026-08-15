import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Printer, type PrinterStatus } from './api';

type LiveEvent = {
  printerId: number;
  name?: string;
  status: PrinterStatus;
  lastError: string | null;
};

type LiveContextValue = {
  printers: Printer[];
  statuses: Record<number, PrinterStatus>;
  errors: Record<number, string | null>;
  reload: () => void;
};

const LiveContext = createContext<LiveContextValue | null>(null);

/**
 * Hält die Druckerliste und abonniert den SSE-Stream. Bewusst genau einmal
 * pro App-Instanz, damit nicht jede Seite eine eigene Verbindung aufmacht.
 */
export function LiveProvider({ children }: { children: React.ReactNode }) {
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [statuses, setStatuses] = useState<Record<number, PrinterStatus>>({});
  const [errors, setErrors] = useState<Record<number, string | null>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const sourceRef = useRef<EventSource | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ printers: Printer[] }>('/api/printers')
      .then((data) => {
        if (cancelled) return;
        setPrinters(data.printers);
        setStatuses((prev) => {
          const next = { ...prev };
          for (const printer of data.printers) {
            if (printer.status) next[printer.id] = printer.status;
          }
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    const source = new EventSource('/api/printers/events');
    sourceRef.current = source;

    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as LiveEvent;
        setStatuses((prev) => ({ ...prev, [payload.printerId]: payload.status }));
        setErrors((prev) => ({ ...prev, [payload.printerId]: payload.lastError }));
      } catch {
        // Unvollständige Events einfach überspringen.
      }
    };

    // Der Browser verbindet bei Fehlern selbst neu; hier nur aufräumen.
    return () => source.close();
  }, []);

  const value = useMemo<LiveContextValue>(
    () => ({ printers, statuses, errors, reload: () => setReloadKey((k) => k + 1) }),
    [printers, statuses, errors],
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveContextValue {
  const context = useContext(LiveContext);
  if (!context) throw new Error('useLive muss innerhalb von LiveProvider verwendet werden');
  return context;
}
