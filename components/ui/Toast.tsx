"use client";

import { useState, useCallback } from "react";
import Icon from "@/components/ui/Icon";

type ToastItem = { id: string; message: string };

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = useCallback((message: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { toasts, addToast, dismiss };
}

export function ToastContainer({
  toasts,
  dismiss,
}: {
  toasts: ToastItem[];
  dismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed inset-x-3 bottom-24 lg:bottom-6 lg:left-auto lg:right-6 z-[60] flex flex-col gap-2 lg:max-w-sm lg:w-full pointer-events-none">
      {toasts.map((t) => {
        const isError = /fail|error|invalid|missing/i.test(t.message);
        return (
          <div key={t.id} role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow-lg)]">
            <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${isError ? "bg-neg-soft text-neg" : "bg-pos-soft text-pos"}`}>
              <Icon name={isError ? "x" : "check"} className="w-3 h-3" strokeWidth={3} />
            </span>
            <p className="text-sm text-fg flex-1 leading-snug">{t.message}</p>
            <button onClick={() => dismiss(t.id)} className="shrink-0 text-subtle hover:text-fg" aria-label="Dismiss">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
