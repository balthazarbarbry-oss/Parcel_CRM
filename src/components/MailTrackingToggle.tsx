"use client";

import { useState, useTransition, type ReactNode } from "react";
import { setDailyDigest, setMyMailTracking } from "@/app/actions";

/** Case à cocher d'un réglage personnel, enregistrée tout de suite. */
function SettingToggle({ initial, save, title, children }: { initial: boolean; save: (on: boolean) => Promise<void>; title: string; children: ReactNode }) {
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
          start(() => save(next));
        }}
        className="mt-0.5 h-4 w-4"
      />
      <span>
        <span className="font-medium">{title}</span>
        <span className="block text-xs text-slate-500">{children}</span>
      </span>
    </label>
  );
}

/** Gestion › Ma journée : activer ou couper le suivi des ouvertures de mes mails. */
export function MailTrackingToggle({ initial }: { initial: boolean }) {
  return (
    <SettingToggle initial={initial} save={setMyMailTracking} title="Suivre l'ouverture de mes mails">
      Une image invisible est ajoutée aux brouillons créés par le CRM : quand le prospect ouvre le mail, tu reçois « 👀 Il vient d&apos;ouvrir ton mail »
      et c&apos;est noté sur la fiche. Indicatif (certaines messageries bloquent ou préchargent les images). Côté RGPD, la CNIL demande normalement
      un consentement pour ce type de mesure : à toi de juger, tu peux le couper ici.
    </SettingToggle>
  );
}

/** Gestion › Ma journée : recevoir (ou non) le récap du matin par mail. */
export function DailyDigestToggle({ initial }: { initial: boolean }) {
  return (
    <SettingToggle initial={initial} save={setDailyDigest} title="Recevoir le récap du matin par mail">
      Chaque jour ouvré vers 7 h 30 : tes appels, mails et LinkedIn du jour, tes rendez-vous, les réponses à traiter et les deals qui stagnent.
    </SettingToggle>
  );
}
