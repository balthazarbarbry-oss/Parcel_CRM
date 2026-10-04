"use client";

import { addMinutes } from "date-fns";
import { buildGoogleCalendarUrl } from "@/lib/gcal";

function build(title: string, details: string, estimatedMinutes: number) {
  const duration = Math.max(5, Math.ceil(estimatedMinutes / 5) * 5);
  const now = new Date();
  const start = new Date(Math.ceil(now.getTime() / 300000) * 300000);
  return buildGoogleCalendarUrl({ title, details, start, end: addMinutes(start, duration) });
}

export function SessionCalendarLink({
  title,
  details,
  estimatedMinutes,
}: {
  title: string;
  details: string;
  estimatedMinutes: number;
}) {
  return (
    <a
      href={build(title, details, estimatedMinutes)}
      onClick={(e) => {
        e.currentTarget.href = build(title, details, estimatedMinutes);
      }}
      target="_blank"
      rel="noopener noreferrer"
      className="text-sm font-medium underline"
    >
      Ajouter à l&apos;agenda
    </a>
  );
}
