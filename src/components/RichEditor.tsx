"use client";

import { forwardRef, useImperativeHandle, useRef } from "react";
import { Bold, Italic, Link2 } from "lucide-react";
import { richToHtml } from "@/lib/mailHtml";

/**
 * Éditeur de mail « tel qu'il sera reçu » : on écrit directement dans le texte mis en forme (gras, italique, liens sur une phrase).
 * La valeur reste au format des modèles ([texte](https://…), **gras**, *italique*) : le reste du CRM (envoi, brouillon, aperçus) ne change pas.
 * ⌘/Ctrl + B et ⌘/Ctrl + I mettent en gras / en italique ; « Lien » met un lien sur le texte sélectionné.
 */
export type RichEditorHandle = { insertText: (text: string) => void; focus: () => void };

/** Contenu de l'éditeur (HTML du navigateur) → format des modèles. */
function toMarkup(root: Node): string {
  let out = "";
  const walk = (node: Node, inLink = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent ?? "").replace(/ /g, " ");
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName;
    if (tag === "BR") {
      out += "\n";
      return;
    }
    const block = tag === "DIV" || tag === "P" || tag === "LI";
    // Chaque nouvelle ligne tapée dans l'éditeur est un bloc : un retour à la ligne avant, sauf tout au début.
    if (block && out && !out.endsWith("\n")) out += "\n";
    const inner = () => {
      const start = out.length;
      node.childNodes.forEach((c) => walk(c, inLink || tag === "A"));
      const text = out.slice(start);
      out = out.slice(0, start);
      return text;
    };
    const style = node.getAttribute("style") ?? "";
    const bold = tag === "B" || tag === "STRONG" || /font-weight:\s*(bold|[6-9]00)/.test(style);
    const italic = tag === "I" || tag === "EM" || /font-style:\s*italic/.test(style);
    if (tag === "A" && !inLink) {
      const text = inner();
      const href = node.getAttribute("href") ?? "";
      out += /^https?:\/\//.test(href) && text.trim() ? `[${text}](${href})` : text;
      return;
    }
    if (bold || italic) {
      const text = inner();
      // Les espaces restent hors des marques (« **mot** », jamais « ** mot** »).
      const lead = text.match(/^\s*/)![0];
      const trail = text.match(/\s*$/)![0];
      const core = text.trim();
      if (!core) {
        out += text;
        return;
      }
      const mark = bold && italic ? "***" : bold ? "**" : "*";
      out += `${lead}${mark}${core}${mark}${trail}`;
      return;
    }
    node.childNodes.forEach((c) => walk(c, inLink));
  };
  root.childNodes.forEach((c) => walk(c));
  return out.replace(/\n$/, "");
}

export const RichEditor = forwardRef<
  RichEditorHandle,
  { value: string; onChange: (value: string) => void; minHeight?: string; placeholder?: string; onFocus?: () => void; ariaLabel?: string }
>(function RichEditor({ value, onChange, minHeight = "14rem", placeholder, onFocus, ariaLabel }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const initial = useRef(richToHtml(value, false));
  const emit = () => el.current && onChange(toMarkup(el.current));

  useImperativeHandle(ref, () => ({
    focus: () => el.current?.focus(),
    insertText: (text: string) => {
      el.current?.focus();
      document.execCommand("insertText", false, text);
      emit();
    },
  }));

  function format(cmd: "bold" | "italic") {
    el.current?.focus();
    document.execCommand(cmd);
    emit();
  }

  function link() {
    const sel = window.getSelection();
    const selected = sel && el.current?.contains(sel.anchorNode) ? sel.toString() : "";
    const url = window.prompt(selected ? `Lien sur « ${selected.slice(0, 60)} » — adresse :` : "Adresse du lien (sélectionne d'abord le texte à rendre cliquable) :", "https://");
    if (!url || !/^https?:\/\/\S+\.\S+/.test(url.trim())) return;
    el.current?.focus();
    if (selected) document.execCommand("createLink", false, url.trim());
    else document.execCommand("insertHTML", false, `<a href="${url.trim().replace(/"/g, "%22")}">${url.trim().replace(/</g, "&lt;")}</a>`);
    emit();
  }

  const btn = "inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded px-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200";
  // Garder la sélection dans l'éditeur quand on clique sur un bouton.
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="rounded-md border border-slate-300 bg-white focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100">
      <div className="flex items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-1.5 py-1">
        <button type="button" onMouseDown={keep} onClick={() => format("bold")} className={btn} title="Gras (⌘/Ctrl + B)" aria-label="Gras">
          <Bold aria-hidden className="h-3.5 w-3.5" />
        </button>
        <button type="button" onMouseDown={keep} onClick={() => format("italic")} className={btn} title="Italique (⌘/Ctrl + I)" aria-label="Italique">
          <Italic aria-hidden className="h-3.5 w-3.5" />
        </button>
        <button type="button" onMouseDown={keep} onClick={link} className={btn} title="Mettre un lien sur le texte sélectionné">
          <Link2 aria-hidden className="h-3.5 w-3.5" /> Lien
        </button>
      </div>
      <div
        ref={el}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel ?? "Message"}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emit}
        onFocus={onFocus}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && (e.key === "b" || e.key === "i")) {
            e.preventDefault();
            format(e.key === "b" ? "bold" : "italic");
          }
        }}
        // Collage : texte seul (pas la mise en forme d'une autre page), retours à la ligne gardés.
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          emit();
        }}
        className="overflow-y-auto whitespace-pre-wrap px-3 py-2 text-sm leading-relaxed text-slate-800 outline-none empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)] [&_a]:text-blue-700 [&_a]:underline"
        style={{ minHeight, maxHeight: "55dvh" }}
        dangerouslySetInnerHTML={{ __html: initial.current }}
      />
    </div>
  );
});
