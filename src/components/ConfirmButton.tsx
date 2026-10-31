"use client";

import { askConfirm } from "@/components/ConfirmDialog";

export function ConfirmButton({
  action,
  message,
  className,
  children,
}: {
  action: () => void | Promise<void>;
  message: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <form
      action={action}
      data-no-lock
      onSubmit={(e) => {
        const form = e.currentTarget;
        if (form.dataset.confirmed) {
          delete form.dataset.confirmed;
          return;
        }
        e.preventDefault();
        askConfirm(message).then((yes) => {
          if (!yes) return;
          form.dataset.confirmed = "1";
          form.requestSubmit();
        });
      }}
    >
      <button className={className}>{children}</button>
    </form>
  );
}
