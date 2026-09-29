const URL_RE = /(https?:\/\/[^\s]+)/g;

/** Affiche un texte en rendant cliquables les liens http(s) (ex. lien Google Meet d'une démo). */
export function LinkedText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(URL_RE);
  return (
    <span className={className}>
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline font-medium break-all">
            {part.includes("meet.google.com") ? "Rejoindre le Meet" : part}
          </a>
        ) : (
          part
        )
      )}
    </span>
  );
}
