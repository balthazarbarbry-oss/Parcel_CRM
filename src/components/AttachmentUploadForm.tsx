"use client";

import { useRef, useState, useTransition } from "react";
import { uploadProductTaskAttachment } from "@/app/actions";
import { errorText } from "@/lib/format";

export function AttachmentUploadForm({ taskId }: { taskId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      ref={formRef}
      action={(formData: FormData) => {
        setError(null);
        startTransition(async () => {
          try {
            await uploadProductTaskAttachment(taskId, formData);
            formRef.current?.reset();
          } catch (e) {
            setError(errorText(e, "Échec de l'upload"));
          }
        });
      }}
      encType="multipart/form-data"
      className="flex flex-col gap-1"
    >
      <input
        type="file"
        name="file"
        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
        disabled={pending}
        className="text-xs file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs disabled:opacity-60"
        onChange={(e) => {
          if (e.target.files?.length) formRef.current?.requestSubmit();
        }}
      />
      {pending && <span className="text-[10px] text-slate-400">Envoi…</span>}
      {error && <span className="text-[10px] text-red-600">{error}</span>}
    </form>
  );
}
