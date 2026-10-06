"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, ImagePlus, Trash2 } from "lucide-react";
import { removeMyMailFile, saveMySignature, setMyPdfAuto } from "@/app/actions";
import { RichEditor } from "@/components/RichEditor";
import { richToHtml } from "@/lib/mailHtml";

type FileInfo = { id: string; filename: string; size: number } | null;
const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(n / 1000))} Ko`);

/**
 * Gestion › Signature & PJ : signature du CRM (texte mis en forme + image, intégrée au mail, à la place de la signature Gmail quand elle est
 * activée) et document PDF à joindre aux mails (coché par défaut ou non dans la fenêtre d'envoi).
 */
export function SignatureSettings({
  signature,
  image,
  pdf,
  pdfAuto,
}: {
  signature: { enabled: boolean; text: string; imageWidth: number };
  image: FileInfo;
  pdf: FileInfo;
  pdfAuto: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(signature.enabled);
  const [text, setText] = useState(signature.text);
  const [width, setWidth] = useState(signature.imageWidth);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const imageInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);

  function upload(kind: "SIGNATURE_IMAGE" | "PDF", file: File | undefined) {
    if (!file) return;
    setMsg(null);
    start(async () => {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("file", file);
      const r = (await fetch("/api/mail/assets", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Envoi du fichier impossible" }))) as { ok: boolean; error?: string; filename?: string };
      setMsg(r.ok ? { ok: true, text: `✓ ${r.filename} enregistré` } : { ok: false, text: r.error ?? "Envoi du fichier impossible" });
      router.refresh();
    });
  }

  function save() {
    setMsg(null);
    start(async () => {
      try {
        await saveMySignature({ text, imageWidth: width, enabled });
        setMsg({ ok: true, text: enabled ? "✓ Signature enregistrée : elle sera ajoutée à tes mails envoyés depuis le CRM" : "✓ Enregistrée (désactivée : ta signature Gmail reste utilisée)" });
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "Enregistrement impossible" });
      }
    });
  }

  const card = "rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4";
  const btn = "inline-flex items-center gap-1.5 rounded-md border border-black/15 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <section className={card}>
        <div>
          <h2 className="font-medium text-lg">Ma signature</h2>
          <p className="text-sm text-slate-600 mt-1">
            Ajoutée à la fin des mails envoyés depuis le CRM (envoi direct et brouillons Gmail). L&apos;image est intégrée au mail : elle s&apos;affiche
            chez le prospect sans lien externe. Désactivée, c&apos;est ta signature Gmail qui est utilisée.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Utiliser cette signature (à la place de celle de Gmail)
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-500">Texte (gras, italique, liens)</span>
          <RichEditor value={text} onChange={setText} minHeight="6rem" placeholder={"Prénom Nom\nCo-fondateur · Parcel\n06 …"} ariaLabel="Texte de la signature" />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-500">Image (logo, photo… PNG, JPEG ou GIF, 1 Mo au plus)</span>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif" className="hidden" onChange={(e) => upload("SIGNATURE_IMAGE", e.target.files?.[0])} />
            <button type="button" disabled={pending} onClick={() => imageInput.current?.click()} className={btn}>
              <ImagePlus aria-hidden className="h-4 w-4" /> {image ? "Remplacer l'image" : "Ajouter une image"}
            </button>
            {image && (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  Largeur
                  <input type="range" min={40} max={400} step={10} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
                  <span className="tabular-nums">{width} px</span>
                </label>
                <button type="button" disabled={pending} onClick={() => start(async () => { await removeMyMailFile("SIGNATURE_IMAGE"); router.refresh(); })} className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline">
                  <Trash2 aria-hidden className="h-3.5 w-3.5" /> Retirer
                </button>
              </>
            )}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Aperçu</p>
          <div className="text-sm text-slate-800 [&_a]:text-blue-700 [&_a]:underline">
            <p className="text-slate-400">…fin du message</p>
            <p className="text-slate-400">--</p>
            {text.trim() && <div dangerouslySetInnerHTML={{ __html: richToHtml(text.trim()) }} />}
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/mail/assets/${image.id}`} alt="" width={width} style={{ width, maxWidth: "100%", height: "auto" }} className="mt-1" />
            )}
            {!text.trim() && !image && <p className="italic text-slate-400">Signature vide</p>}
          </div>
        </div>
        <button type="button" disabled={pending} onClick={save} className="self-start rounded-md bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60">
          Enregistrer la signature
        </button>
      </section>

      <section className={card}>
        <div>
          <h2 className="font-medium text-lg">Document PDF à joindre</h2>
          <p className="text-sm text-slate-600 mt-1">Plaquette, présentation… (3 Mo au plus). Une case « Joindre » apparaît dans la fenêtre d&apos;envoi.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input ref={pdfInput} type="file" accept="application/pdf" className="hidden" onChange={(e) => upload("PDF", e.target.files?.[0])} />
          {pdf ? (
            <a href={`/api/mail/assets/${pdf.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-md bg-red-50 px-3 py-1.5 text-sm font-medium text-red-900 hover:underline">
              <FileText aria-hidden className="h-4 w-4" /> {pdf.filename} <span className="text-xs text-red-700/70">({kb(pdf.size)})</span>
            </a>
          ) : (
            <span className="text-sm text-slate-500">Aucun document.</span>
          )}
          <button type="button" disabled={pending} onClick={() => pdfInput.current?.click()} className={btn}>
            <FileText aria-hidden className="h-4 w-4" /> {pdf ? "Remplacer le PDF" : "Ajouter un PDF"}
          </button>
          {pdf && (
            <button type="button" disabled={pending} onClick={() => start(async () => { await removeMyMailFile("PDF"); router.refresh(); })} className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline">
              <Trash2 aria-hidden className="h-3.5 w-3.5" /> Retirer
            </button>
          )}
        </div>
        {pdf && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" defaultChecked={pdfAuto} onChange={(e) => start(async () => { await setMyPdfAuto(e.target.checked); })} />
            Joindre automatiquement à chaque nouveau mail (décochable au cas par cas dans la fenêtre d&apos;envoi)
          </label>
        )}
      </section>

      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
