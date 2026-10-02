"use client";

import { useState, useTransition } from "react";
import { setMyMailTracking } from "@/app/actions";

/** Gestion › Ma journée : activer ou couper le suivi des ouvertures de mes mails. */
export function MailTrackingToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          start(() => setMyMailTracking(next));
        }}
        className="mt-0.5 h-4 w-4"
      />
      <span>
        <span className="font-medium">Suivre l&apos;ouverture de mes mails</span>
        <span className="block text-xs text-slate-500">
          Une image invisible est ajoutée aux brouillons créés par le CRM : quand le prospect ouvre le mail, tu reçois « 👀 Il vient d&apos;ouvrir ton mail »
          et c&apos;est noté sur la fiche. Indicatif (certaines messageries bloquent ou préchargent les images). Côté RGPD, la CNIL demande normalement
          un consentement pour ce type de mesure : à toi de juger, tu peux le couper ici.
        </span>
      </span>
    </label>
  );
}
