import { test } from "node:test";
import assert from "node:assert/strict";
import { blocks, inline, render, shownAddress } from "../src/chatmd.js";

// A document with elements and text nodes only: no innerHTML, no parser. render must build everything from these.
function fakeDoc() {
  const node = (tag) => ({
    tag,
    children: [],
    className: "",
    dir: "",
    set textContent(v) {
      this.children = [{ text: String(v) }];
    },
    append(...kids) {
      for (const k of kids) {
        if (k.tag === "#fragment") this.children.push(...k.children);
        else this.children.push(k);
      }
    },
  });
  return { createElement: (t) => node(t), createTextNode: (text) => ({ text: String(text) }), createDocumentFragment: () => node("#fragment") };
}

// The tree as a short HTML-like string, for reading the tests.
function show(n) {
  if ("text" in n && !n.tag) return n.text;
  const inner = n.children.map(show).join("");
  if (n.tag === "#fragment") return inner;
  const cls = n.className ? `.${n.className}` : "";
  const dir = n.dir ? `[${n.dir}]` : "";
  return `<${n.tag}${cls}${dir}>${inner}</${n.tag}>`;
}

test("the taf's list of page titles reads as a list, its bold as bold, and no asterisk shows", () => {
  const text = "The page titles are:\n\n1. **Great white shark**\n2. **Ice Warrior**\n3. **Mairzy Doates**\n\nThe browser only opens pages that the previous read gave as links.";
  assert.equal(
    show(render(fakeDoc(), text)),
    "<p>The page titles are:</p><ol><li><strong>Great white shark</strong></li><li><strong>Ice Warrior</strong></li><li><strong>Mairzy Doates</strong></li></ol><p>The browser only opens pages that the previous read gave as links.</p>",
  );
});

test("a link is its words, then its address as text: nothing in the panel can open it", () => {
  const out = show(render(fakeDoc(), "See [the receipt](https://shop.example/r/1) now"));
  assert.equal(out, "<p>See <span.linkWords>the receipt</span><span.linkAddress[ltr]> (https://shop.example/r/1)</span> now</p>");
  assert.ok(!/<a[ >.]/.test(out), "no anchor is ever made");
  // A link whose words are its address shows it once.
  assert.equal(show(render(fakeDoc(), "[https://a.example/](https://a.example/)")), "<p><span.linkWords>https://a.example/</span></p>");
  // Another app's link is text too.
  assert.match(show(render(fakeDoc(), "[Call](tel:+15550100)")), /<span\.linkAddress\[ltr\]> \(tel:\+15550100\)<\/span>/);
});

test("markup in a taf's words stays words: nothing becomes an element but what the Markdown names", () => {
  const out = show(render(fakeDoc(), '<img src=x onerror=alert(1)> and <a href="https://evil.example">click</a>'));
  assert.equal(out, '<p><img src=x onerror=alert(1)> and <a href="https://evil.example">click</a></p>', "the whole line is one text node");
  const p = render(fakeDoc(), "<b>x</b>").children[0];
  assert.equal(p.children.length, 1);
  assert.equal(p.children[0].text, "<b>x</b>");
});

test("italic, code, headings, bullets and line breaks; a mark never closed and snake_case stay as written", () => {
  assert.equal(show(render(fakeDoc(), "## Plan\n- *soon*\n- `pay_invoice`")), "<p><strong.heading>Plan</strong></p><ul><li><em>soon</em></li><li><code>pay_invoice</code></li></ul>");
  assert.equal(show(render(fakeDoc(), "one\ntwo")), "<p>one<br></br>two</p>");
  assert.deepEqual(inline("a **b"), [{ text: "a **b" }]);
  assert.deepEqual(inline("pay_invoice and grant_access"), [{ text: "pay_invoice and grant_access" }]);
  assert.deepEqual(inline("2 * 3 * 4"), [{ text: "2 * 3 * 4" }], "a spaced star is arithmetic, not italic");
  assert.deepEqual(inline("**bold** and *italic*"), [{ text: "bold", bold: true }, { text: " and " }, { text: "italic", italic: true }]);
  assert.deepEqual(inline("**a *b* c**"), [{ text: "a ", bold: true }, { text: "b", bold: true, italic: true }, { text: " c", bold: true }], "italic inside bold");
});

test("blocks: a blank line ends a paragraph or a list, and an item's indented next line stays in it", () => {
  assert.deepEqual(blocks("a\nb\n\nc"), [{ type: "p", lines: ["a", "b"] }, { type: "p", lines: ["c"] }]);
  assert.deepEqual(blocks("- one\n  more\n- two\nafter"), [{ type: "ul", items: ["one more", "two"] }, { type: "p", lines: ["after"] }]);
  assert.deepEqual(blocks("1) a\n2) b"), [{ type: "ol", items: ["a", "b"], numbers: [1, 2] }]);
  assert.deepEqual(blocks(""), []);
});

test("a format or control character in a link's address shows as U+FFFD, so the address can't read as another", () => {
  const rlo = "\u202E";
  const out = show(render(fakeDoc(), `[the docs](https://shop.example/${rlo}gnp.exe)`));
  assert.ok(!out.includes(rlo), "no override reaches the panel");
  assert.ok(out.includes("<span.linkAddress[ltr]> (https://shop.example/\uFFFDgnp.exe)</span>"), out);
  for (const c of ["\u202A", "\u2066", "\u2069", "\u200B", "\u200F", "\uFEFF", "\u0007", "\u0085"]) {
    assert.equal(shownAddress("a" + c + "b"), "a\uFFFDb", "U+" + c.codePointAt(0).toString(16));
  }
  assert.equal(shownAddress("https://a.example/ok"), "https://a.example/ok", "an ordinary address is as written");
});

test("an answer full of [ stays quick: no copy of the rest of the text at each one", () => {
  const text = "[".repeat(200_000) + "x";
  const start = Date.now();
  assert.deepEqual(inline(text), [{ text }]);
  assert.ok(Date.now() - start < 2_000, "linear, not quadratic");
  const unclosed = "[".repeat(100_000) + "](" + "a".repeat(100_000);
  const t2 = Date.now();
  assert.deepEqual(inline(unclosed), [{ text: unclosed }], "an address that never closes is no link");
  assert.ok(Date.now() - t2 < 2_000, "and is read once");
  // Many `[a](`, each with its own `]`, and no `)` anywhere: every address runs to the end, so it's read once in all.
  const many = "[a](".repeat(50_000);
  const t3 = Date.now();
  assert.deepEqual(inline(many), [{ text: many }]);
  assert.ok(Date.now() - t3 < 2_000, "an address run that never closes is read once, from any start");
  // A failed address doesn't stop a later, real link.
  assert.deepEqual(inline("[a](b c [d](https://e.example/)").at(-1), { text: "d", link: "https://e.example/" });
  // Links are still found anywhere in a long answer.
  assert.deepEqual(inline("a ".repeat(5_000) + "[w](https://a.example/)").at(-1), { text: "w", link: "https://a.example/" });
});

// Chrome 0.2.24: the phones' rules (docs/chat.md; `MarkdownText` on Android and iOS).
test("as the phones: a numbered item keeps its own number, • is a bullet, and a rule draws nothing", () => {
  assert.deepEqual(blocks("3. c\n4. d"), [{ type: "ol", items: ["c", "d"], numbers: [3, 4] }]);
  const li = render(fakeDoc(), "3. c").children[0].children[0];
  assert.equal(li.value, 3, "drawn with its number, not from 1");
  assert.deepEqual(blocks("• one\n• two"), [{ type: "ul", items: ["one", "two"] }]);
  assert.deepEqual(blocks("above\n\n---\n\nbelow"), [{ type: "p", lines: ["above"] }, { type: "p", lines: ["below"] }]);
  assert.deepEqual(blocks("***"), []);
  assert.deepEqual(blocks("1234. not a list"), [{ type: "p", lines: ["1234. not a list"] }], "at most three digits, as the phones");
});

test("a code block is kept as written, text only, and a fence never closed holds the rest", () => {
  assert.deepEqual(blocks("Run:\n```\n  npm test\n<b>x</b>\n```\nDone."), [
    { type: "p", lines: ["Run:"] },
    { type: "code", text: "  npm test\n<b>x</b>" },
    { type: "p", lines: ["Done."] },
  ]);
  assert.equal(show(render(fakeDoc(), "```js\n**not bold**\n```")), "<pre><code>**not bold**</code></pre>");
  assert.deepEqual(blocks("```\na\nb"), [{ type: "code", text: "a\nb" }]);
});

test("a table is a header, its |---| line and its rows, a column of numbers to the right; anything less is text", () => {
  const text = "Payments:\n| Who | Amount |\n|---|---:|\n| Rae | 20.00 USD |\n| **Kim** | 5 |\nAfter.";
  const b = blocks(text);
  assert.deepEqual(b[0], { type: "p", lines: ["Payments:"] });
  assert.deepEqual(b[1], { type: "table", rows: [["Who", "Amount"], ["Rae", "20.00 USD"], ["**Kim**", "5"]], numeric: [false, true] });
  assert.equal(
    show(render(fakeDoc(), "| Who | Amount |\n|---|---|\n| **Kim** | 5 |")),
    "<div.tableWrap><table><tr><th>Who</th><th.num>Amount</th></tr><tr><td><strong>Kim</strong></td><td.num>5</td></tr></table></div>",
  );
  assert.deepEqual(blocks("| a | b |\nno rule"), [{ type: "p", lines: ["| a | b |", "no rule"] }], "no rule line: text as written");
  assert.deepEqual(blocks("| a \\| b | c |\n|-|-|")[0].rows, [["a | b", "c"]], "an escaped pipe stays in its cell");
  assert.equal(show(render(fakeDoc(), '| <img src=x> | b |\n|-|-|')), "<div.tableWrap><table><tr><th><img src=x></th><th>b</th></tr></table></div>", "a cell is text too");
});

test("_italic_ as the phones read it, never inside a word; a backslash writes a mark as itself", () => {
  assert.deepEqual(inline("_soon_ please"), [{ text: "soon", italic: true }, { text: " please" }]);
  assert.deepEqual(inline("snake_case_name"), [{ text: "snake_case_name" }]);
  assert.deepEqual(inline("\\*not italic\\*"), [{ text: "*not italic*" }]);
  assert.deepEqual(inline("a \\[b](c)"), [{ text: "a [b](c)" }], "an escaped bracket is no link");
  assert.deepEqual(inline("*a *b*"), [{ text: "a *b", italic: true }], "a mark after a space doesn't close");
  // Many marks that never close: each is looked for once, not again from every mark.
  const text = "*a ".repeat(100_000);
  const start = Date.now();
  assert.deepEqual(inline(text), [{ text }]);
  assert.ok(Date.now() - start < 2_000, "linear, not quadratic");
});

test("on a right-to-left screen each paragraph reads by the one rule: a Latin line as written, an Arabic one right to left", () => {
  assert.equal(
    show(render(fakeDoc(), "Refunds!\ntaf **بانتظارك**", "rtl")),
    "<p><span.line[ltr]>Refunds!</span><span.line[rtl]>taf <strong>بانتظارك</strong></span></p>",
  );
  // A list keeps the screen's direction, so its bullets stay at the right; each item reads by its own letters.
  assert.equal(show(render(fakeDoc(), "- aemet.es\n- أوافق", "rtl")), "<ul><li><span.line[ltr]>aemet.es</span></li><li><span.line[rtl]>أوافق</span></li></ul>");
  // A column of numbers keeps the screen's direction; a column of words reads by each cell's letters.
  assert.equal(
    show(render(fakeDoc(), "| Name | Total |\n|---|---|\n| Invoice-bot | 12 |", "rtl")),
    "<div.tableWrap><table><tr><th><span.line[ltr]>Name</span></th><th.num>Total</th></tr><tr><td><span.line[ltr]>Invoice-bot</span></td><td.num>12</td></tr></table></div>",
  );
  // A direction mark never decides: U+200F ahead of a Latin name leaves it as written.
  assert.equal(show(render(fakeDoc(), "\u200fRefunds!", "rtl")), "<p><span.line[ltr]>\u200fRefunds!</span></p>");
  // On a left-to-right screen nothing changes: one paragraph, its lines broken, no direction set.
  assert.equal(show(render(fakeDoc(), "Refunds!\nأوافق", "ltr")), "<p>Refunds!<br></br>أوافق</p>");
});

test("on a right-to-left screen, Markdown that runs across a paragraph separator keeps its marks on both sides", () => {
  assert.equal(
    show(render(fakeDoc(), "**\u062a\u0645\u2029Done**", "rtl")),
    "<p><span.line[rtl]><strong>\u062a\u0645</strong></span><span.line[ltr]><strong>Done</strong></span></p>",
  );
  // A link cut by a separator shows its address once, after its last words.
  assert.equal(
    show(render(fakeDoc(), "[Receipt\u2029\u0627\u0644\u0625\u064a\u0635\u0627\u0644](https://shop.example/r)", "rtl")),
    "<p><span.line[ltr]><span.linkWords>Receipt</span></span><span.line[rtl]><span.linkWords>\u0627\u0644\u0625\u064a\u0635\u0627\u0644</span><span.linkAddress[ltr]> (https://shop.example/r)</span></span></p>",
  );
});

test("on a right-to-left screen, a bold or a link that closes right at a paragraph separator ends its paragraph there", () => {
  assert.equal(
    show(render(fakeDoc(), "**\u062a\u0645\u2029**Refunds!", "rtl")),
    "<p><span.line[rtl]><strong>\u062a\u0645</strong></span><span.line[ltr]>Refunds!</span></p>",
  );
  assert.equal(
    show(render(fakeDoc(), "[\u062a\u0645\u2029](https://shop.example/r)Refunds!", "rtl")),
    "<p><span.line[rtl]><span.linkWords>\u062a\u0645</span><span.linkAddress[ltr]> (https://shop.example/r)</span></span><span.line[ltr]>Refunds!</span></p>",
  );
  // A text that ends at a separator draws no empty line after it.
  assert.equal(show(render(fakeDoc(), "\u062a\u0645\u2029", "rtl")), "<p><span.line[rtl]>\u062a\u0645</span></p>");
});
