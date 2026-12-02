import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBlocks, parseInline } from "./wa-format.ts";

test("inline styles", () => {
  assert.deepEqual(parseInline("hi *bold* _it_ ~st~"), [
    "hi ",
    { t: "b", c: ["bold"] },
    " ",
    { t: "i", c: ["it"] },
    " ",
    { t: "s", c: ["st"] },
  ]);
  assert.deepEqual(parseInline("*_both_*"), [{ t: "b", c: [{ t: "i", c: ["both"] }] }]);
  assert.deepEqual(parseInline("```a *b*\nc``` `x`"), [{ t: "mono", c: "a *b*\nc" }, " ", { t: "code", c: "x" }]);
});

test("markers that WhatsApp ignores", () => {
  for (const s of ["2 * 3 * 4", "snake_case_name", "* x*", "*a\nb*", "a*b*c"]) assert.deepEqual(parseInline(s), [s]);
});

test("links", () => {
  assert.deepEqual(parseInline("see https://x.com/a_b_c."), ["see ", { t: "link", c: "https://x.com/a_b_c", href: "https://x.com/a_b_c" }, "."]);
  assert.deepEqual(parseInline("www.x.com"), [{ t: "link", c: "www.x.com", href: "https://www.x.com" }]);
});

test("mentions", () => {
  assert.deepEqual(parseInline("hi @628123 and *@999* @555", { "628123": "Ana", "999": "Budi" }), [
    "hi ",
    { t: "mention", c: "Ana" },
    " and ",
    { t: "b", c: [{ t: "mention", c: "Budi" }] },
    " ",
    "@555",
  ]);
  assert.deepEqual(parseInline("a@628123", { "628123": "Ana" }), ["a@628123"]);
});

test("blocks", () => {
  assert.deepEqual(parseBlocks("Hi\n> q1\n> q2\n- a\n* b\n3. c\n4. d\n```\n- not list\n```"), [
    { t: "p", lines: ["Hi"] },
    { t: "quote", lines: ["q1", "q2"] },
    { t: "ul", lines: ["a", "b"] },
    { t: "ol", lines: ["c", "d"], start: 3 },
    { t: "p", lines: ["```", "- not list", "```"] },
  ]);
});
