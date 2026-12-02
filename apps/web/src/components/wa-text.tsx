import type { ReactNode } from "react";
import { parseBlocks, parseInline, type Inline } from "@/lib/wa-format";

/** `links: false` inside buttons (chat list, reply preview), where an <a> can't nest. */
const render = (nodes: Inline[], links: boolean): ReactNode =>
  nodes.map((n, i) => {
    if (typeof n === "string") return n;
    switch (n.t) {
      case "b":
        return <strong key={i} className="font-semibold">{render(n.c, links)}</strong>;
      case "i":
        return <em key={i}>{render(n.c, links)}</em>;
      case "s":
        return <s key={i}>{render(n.c, links)}</s>;
      case "mono":
        return <code key={i} className="font-mono text-[0.9em]">{n.c}</code>;
      case "code":
        return <code key={i} className="rounded bg-foreground/10 px-1 font-mono text-[0.9em]">{n.c}</code>;
      case "mention":
        return <span key={i} className="font-medium text-primary">@{n.c}</span>;
      case "link":
        return links ? (
          <a key={i} href={n.href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
            {n.c}
          </a>
        ) : (
          n.c
        );
    }
  });

/** One-line preview: inline styles only. */
export const waInline = (text: string) => render(parseInline(text), false);

export const WaText = ({ text, mentions, className }: { text: string; mentions?: Record<string, string>; className?: string }) => (
  <div className={className}>
    {parseBlocks(text).map((b, i) =>
      b.t === "ul" || b.t === "ol" ? (
        <b.t key={i} start={b.start} className={b.t === "ul" ? "list-disc pl-5" : "list-decimal pl-6"}>
          {b.lines.map((l, j) => <li key={j}>{render(parseInline(l, mentions), true)}</li>)}
        </b.t>
      ) : b.t === "quote" ? (
        <blockquote key={i} className="my-0.5 border-l-4 border-foreground/20 pl-2 text-muted-foreground">
          {render(parseInline(b.lines.join("\n"), mentions), true)}
        </blockquote>
      ) : (
        <p key={i}>{render(parseInline(b.lines.join("\n"), mentions), true)}</p>
      ),
    )}
  </div>
);
