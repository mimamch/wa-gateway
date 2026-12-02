/** WhatsApp text formatting: *bold* _italic_ ~strike~ ```mono``` `code`, @mentions, links, and > quote / - list / 1. list lines. */
export type Inline =
  | string
  | { t: "b" | "i" | "s"; c: Inline[] }
  | { t: "mono" | "code" | "mention"; c: string }
  | { t: "link"; c: string; href: string };
export type Block = { t: "p" | "quote" | "ul" | "ol"; lines: string[]; start?: number };

const STYLE = { "*": "b", _: "i", "~": "s" } as const;
// a marker only counts at a word boundary and must hug its text: "*bold*" yes, "* no*", "a*b*c" no
const INLINE =
  /```([\s\S]+?)```|`([^`\n]+)`|(?<![\p{L}\p{N}])([*_~])(?!\s)((?:(?!\3).)+?)(?<!\s)\3(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])@(\d+)|((?:https?:\/\/|www\.)\S*[^\s.,:;!?"')\]])/gu;

/** `mentions`: user part of a mentioned JID ("628123") → display name. */
export const parseInline = (text: string, mentions: Record<string, string> = {}): Inline[] => {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const [, mono, code, mark, inner, at, url] = m;
    out.push(
      mono != null
        ? { t: "mono", c: mono }
        : code != null
          ? { t: "code", c: code }
          : at
            ? mentions[at] != null
              ? { t: "mention", c: mentions[at] }
              : m[0] // "@123" that WhatsApp didn't tag as a mention stays text
            : url
            ? { t: "link", c: url, href: url.startsWith("www.") ? `https://${url}` : url }
            : { t: STYLE[mark as keyof typeof STYLE], c: parseInline(inner, mentions) },
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
};

/** Groups lines into paragraphs, quotes and lists. Lines inside an open ``` stay plain text. */
export const parseBlocks = (text: string): Block[] => {
  const blocks: Block[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    const m = fence ? null : line.match(/^(?:(>) ?|[-*] |(\d+)\. )/);
    if ((line.split("```").length - 1) % 2) fence = !fence;
    const t = !m ? "p" : m[1] ? "quote" : m[2] ? "ol" : "ul";
    const body = m ? line.slice(m[0].length) : line;
    const prev = blocks.at(-1);
    if (prev?.t === t) prev.lines.push(body);
    else blocks.push({ t, lines: [body], ...(m?.[2] && { start: Number(m[2]) }) });
  }
  return blocks;
};
