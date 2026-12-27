import { useEffect, useRef, useState } from "react";
import { X, FileText } from "lucide-react";
import source from "../../docs/Players-Guide.md?raw";
import "./PlayerGuide.css";

// The guide uses one task per H2, short H3 steps and one closing tip.
// Render only that small subset as React text, never arbitrary HTML.
const [intro, ...tasks] = source.replace(/\r/g, "").split("\n## ");
const chapters = tasks.map((text) => {
  const [title, ...lines] = text.trim().split(/\n+/);
  return { title, lines, index: text.replace(/\*\*/g, "").toLowerCase() };
});
function emphasis(line: string) {
  return line
    .split("**")
    .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

export function PlayerGuide({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const terms = search.toLowerCase().trim().split(/\s+/);
  const matches = chapters.filter((chapter) =>
    terms.every((term) => chapter.index.includes(term)),
  );
  return (
    <dialog
      className="player-guide"
      ref={ref}
      aria-labelledby="guide-title"
      onCancel={onClose}
    >
      <div className="guide-head">
        <div>
          <h2 id="guide-title">Player’s Guide</h2>
          <a
            href="/Players-Guide.pdf"
            target="_blank"
            rel="noopener noreferrer"
          >
            <FileText size={16} /> Illustrated PDF
          </a>
          <button
            type="button"
            aria-label="Close player’s guide"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <input
          type="search"
          aria-label="Search player’s guide"
          placeholder="Search by task, such as saddle or transfer"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            if (ref.current) ref.current.scrollTop = 0;
          }}
        />
      </div>
      <div className="guide-topics">
        {search.trim() ? (
          <p role="status">
            {matches.length
              ? matches.length +
                " matching " +
                (matches.length === 1 ? "topic" : "topics")
              : "No topics found. Try a shorter word or clear your search."}
          </p>
        ) : (
          <p>{emphasis(intro.split("\n\n")[2])}</p>
        )}
        {matches.map(({ title, lines }) => (
          <details key={title} open={matches.length === 1}>
            <summary>{title}</summary>
            {lines.map((line, i) =>
              line.startsWith("### ") ? (
                <h3 key={i}>{line.slice(4)}</h3>
              ) : line.startsWith("> ") ? (
                <aside key={i}>{emphasis(line.slice(2))}</aside>
              ) : (
                <p key={i}>{emphasis(line)}</p>
              ),
            )}
          </details>
        ))}
      </div>
    </dialog>
  );
}
