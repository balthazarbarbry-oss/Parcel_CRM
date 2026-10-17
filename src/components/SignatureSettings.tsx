"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, ImagePlus, Trash2, Upload } from "lucide-react";
import { removeMyMailFile, saveMySignature, setMyDocumentAuto } from "@/app/actions";
import { RichEditor } from "@/components/RichEditor";
import { signatureHtml, type SignatureLayout } from "@/lib/mailHtml";

type Doc = { id: string; filename: string; size: number; autoAttach: boolean };
const sizeLabel = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".", ",")} Mo` : `${Math.max(1, Math.round(n / 1000))} Ko`);

/** Dépôt direct dans le stockage (adresse signée), avec la progression : le fichier ne passe pas par le serveur du CRM. */
function putWithProgress(url: string, file: File, contentType: string, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Dépôt refusé (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Dépôt du fichier impossible (connexion)"));
    xhr.send(file);
  });
}

/**
 * Gestion › Signature & PJ : signature du CRM (texte mis en forme + image, logo à gauche avec un trait ou sous le texte, intégrée au mail,
 * à la place de la signature Gmail quand elle est activée) et documents à joindre (PDF, Word, PowerPoint, Excel, jusqu'à 20 Mo chacun).
 */
export function SignatureSettings({
  signature,
  image,
  documents,
}: {
  signature: { enabled: boolean; text: string; imageWidth: number; layout: SignatureLayout; bigName: boolean };
  image: { id: string; filename: string; size: number } | null;
  documents: Doc[];
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(signature.enabled);
  const [text, setText] = useState(signature.text);
  const [width, setWidth] = useState(signature.imageWidth);
  const [layout, setLayout] = useState<SignatureLayout>(signature.layout);
  const [bigName, setBigName] = useState(signature.bigName);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [progress, setProgress] = useState<{ name: string; p: number } | null>(null);
  const [pending, start] = useTransition();
  const imageInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);

  function uploadImage(file: File | undefined) {
    if (!file) return;
    setMsg(null);
    start(async () => {
      const fd = new FormData();
      fd.set("kind", "SIGNATURE_IMAGE");
      fd.set("file", file);
      const r = (await fetch("/api/mail/assets", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false, error: "Envoi de l'image impossible" }))) as { ok: boolean; error?: string };
      setMsg(r.ok ? { ok: true, text: "✓ Image enregistrée" } : { ok: false, text: r.error ?? "Envoi de l'image impossible" });
      router.refresh();
    });
  }

  async function uploadDocument(file: File) {
    const startRes = (await fetch("/api/mail/assets/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step: "start", filename: file.name, size: file.size }),
    }).then((x) => x.json())) as { ok: boolean; error?: string; mode?: "storage" | "direct"; limit?: number; path?: string; uploadUrl?: string; contentType?: string };
    if (!startRes.ok) throw new Error(startRes.error ?? "Document refusé");
    if (startRes.mode === "direct") {
      // Pas de stockage configuré : petit document envoyé par le serveur.
      if (file.size > (startRes.limit ?? 0)) throw new Error(`Sans stockage configuré, ${Math.round((startRes.limit ?? 0) / 1_000_000)} Mo au plus`);
      const fd = new FormData();
      fd.set("kind", "PDF");
      fd.set("file", file);
      const r = (await fetch("/api/mail/assets", { method: "POST", body: fd }).then((x) => x.json())) as { ok: boolean; error?: string };
      if (!r.ok) throw new Error(r.error ?? "Document refusé");
      return;
    }
    setProgress({ name: file.name, p: 0 });
    await putWithProgress(startRes.uploadUrl!, file, startRes.contentType!, (p) => setProgress({ name: file.name, p }));
    const done = (await fetch("/api/mail/assets/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step: "done", path: startRes.path, filename: file.name }),
    }).then((x) => x.json())) as { ok: boolean; error?: string };
    if (!done.ok) throw new Error(done.error ?? "Document refusé");
  }

  function addDocuments(files: FileList | null) {
    if (!files?.length) return;
    setMsg(null);
    start(async () => {
      const errors: string[] = [];
      for (const f of Array.from(files)) {
        try {
          await uploadDocument(f);
        } catch (e) {
          errors.push(`${f.name} : ${e instanceof Error ? e.message : "refusé"}`);
        }
      }
      setProgress(null);
      setMsg(errors.length ? { ok: false, text: errors.join(" · ") } : { ok: true, text: `✓ ${files.length > 1 ? `${files.length} documents ajoutés` : "Document ajouté"}` });
      if (docInput.current) docInput.current.value = "";
      router.refresh();
    });
  }

  function save() {
    setMsg(null);
    start(async () => {
      try {
        await saveMySignature({ text, imageWidth: width, enabled, layout, bigName });
        setMsg({ ok: true, text: enabled ? "✓ Signature enregistrée : elle sera ajoutée à tes mails envoyés depuis le CRM" : "✓ Enregistrée (désactivée : ta signature Gmail reste utilisée)" });
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "Enregistrement impossible" });
      }
    });
  }

  const preview = signatureHtml({ text, layout, bigName, imageSrc: image ? `/api/mail/assets/${image.id}` : null, imageWidth: width });
  const card = "rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4";
  const btn = "inline-flex items-center gap-1.5 rounded-md border border-black/15 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50";
  const choice = (on: boolean) => `flex-1 rounded-lg border px-3 py-2 text-left text-sm ${on ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600" : "border-slate-200 bg-white hover:bg-slate-50"}`;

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
          <span className="text-xs font-semibold text-slate-500">Mise en page</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setLayout("side")} className={choice(layout === "side")}>
              <span className="font-semibold">Logo à gauche</span>
              <span className="block text-xs text-slate-500">un trait, puis le texte à droite</span>
            </button>
            <button type="button" onClick={() => setLayout("below")} className={choice(layout === "below")}>
              <span className="font-semibold">Logo sous le texte</span>
              <span className="block text-xs text-slate-500">le texte, puis l&apos;image</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-500">Texte (une ligne par information ; gras, italique, liens)</span>
          <RichEditor value={text} onChange={setText} minHeight="7rem" placeholder={"Balthazar Barbry\nCo-fondateur\n3 rue Lulli, 75002 Paris\nLinkedIn\nParcel.com"} ariaLabel="Texte de la signature" />
          <label className="mt-1 flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={bigName} onChange={(e) => setBigName(e.target.checked)} />
            Première ligne (ton nom) en grand et en gras
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-slate-500">Image (logo, photo… PNG, JPEG ou GIF, 1 Mo au plus)</span>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif" className="hidden" onChange={(e) => uploadImage(e.target.files?.[0])} />
            <button type="button" disabled={pending} onClick={() => imageInput.current?.click()} className={btn}>
              <ImagePlus aria-hidden className="h-4 w-4" /> {image ? "Remplacer l'image" : "Ajouter une image"}
            </button>
            {image && (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-600">
                  Largeur
                  <input type="range" min={40} max={400} step={5} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
                  <span className="tabular-nums">{width} px</span>
                </label>
                <button type="button" disabled={pending} onClick={() => start(async () => { await removeMyMailFile(image.id); router.refresh(); })} className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline">
                  <Trash2 aria-hidden className="h-3.5 w-3.5" /> Retirer
                </button>
              </>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">Aperçu (tel qu&apos;il apparaîtra dans le mail)</p>
          <p className="text-sm text-slate-400">…fin du message</p>
          <div className="mt-2 [&_a]:text-blue-700 [&_a]:underline" dangerouslySetInnerHTML={{ __html: preview || '<p style="color:#94a3b8;font-style:italic">Signature vide</p>' }} />
        </div>
        <button type="button" disabled={pending} onClick={save} className="self-start rounded-md bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-60">
          Enregistrer la signature
        </button>
      </section>

      <section className={card}>
        <div>
          <h2 className="font-medium text-lg">Documents à joindre</h2>
          <p className="text-sm text-slate-600 mt-1">
            Plaquette, présentation, tarifs… PDF, Word, PowerPoint ou Excel, jusqu&apos;à 20 Mo chacun (Gmail accepte 25 Mo par mail en tout). Dans la
            fenêtre d&apos;envoi, chaque document a sa case « Joindre ».
          </p>
        </div>
        {documents.length > 0 ? (
          <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200">
            {documents.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <a href={`/api/mail/assets/${d.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-800 hover:underline">
                  <FileText aria-hidden className="h-4 w-4 shrink-0 text-red-600" />
                  <span className="truncate">{d.filename}</span>
                </a>
                <span className="text-xs text-slate-500">{sizeLabel(d.size)}</span>
                <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
                  <input type="checkbox" defaultChecked={d.autoAttach} onChange={(e) => start(async () => { await setMyDocumentAuto(d.id, e.target.checked); })} />
                  Joindre d&apos;office à chaque nouveau mail
                </label>
                <button type="button" disabled={pending} onClick={() => start(async () => { await removeMyMailFile(d.id); router.refresh(); })} className="text-red-600 hover:underline" aria-label={`Retirer ${d.filename}`}>
                  <Trash2 aria-hidden className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">Aucun document.</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <input ref={docInput} type="file" multiple accept=".pdf,.docx,.pptx,.xlsx" className="hidden" onChange={(e) => addDocuments(e.target.files)} />
          <button type="button" disabled={pending} onClick={() => docInput.current?.click()} className={btn}>
            <Upload aria-hidden className="h-4 w-4" /> Ajouter des documents
          </button>
          {progress && (
            <span className="flex items-center gap-2 text-xs text-slate-600">
              {progress.name}
              <span className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-200">
                <span className="block h-full bg-blue-600 transition-all" style={{ width: `${Math.round(progress.p * 100)}%` }} />
              </span>
              {Math.round(progress.p * 100)} %
            </span>
          )}
        </div>
      </section>

      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
