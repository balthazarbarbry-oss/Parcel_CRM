"use client";

import { useEffect, useState } from "react";
import { btn } from "@/lib/ui";

type Request = { message: string; action: string; danger: boolean; resolve: (yes: boolean) => void };

let show: ((r: Request) => void) | null = null;

/** Demande de confirmation du CRM, à la place de la fenêtre du navigateur : Entrée confirme, Échap annule. */
export const askConfirm = (message: string, { action = "Confirmer", danger = true }: { action?: string; danger?: boolean } = {}) =>
  new Promise<boolean>((resolve) => (show ? show({ message, action, danger, resolve }) : resolve(window.confirm(message))));

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);

  useEffect(() => {
    show = setRequest;
    return () => {
      show = null;
    };
  }, []);

  const answer = (yes: boolean) => {
    request?.resolve(yes);
    setRequest(null);
  };

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        request.resolve(false);
        setRequest(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [request]);

  if (!request) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div role="alertdialog" aria-modal="true" aria-label="Confirmation" className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-5 shadow-2xl" data-testid="confirm-dialog">
        <p className="text-sm leading-relaxed text-slate-800">{request.message}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => answer(false)} className={btn("secondary")}>
            Annuler
          </button>
          <button type="button" autoFocus onClick={() => answer(true)} className={`${btn("primary")} ${request.danger ? "!bg-red-600 !text-white hover:!bg-red-700" : ""}`}>
            {request.action}
          </button>
        </div>
      </div>
    </div>
  );
}
