import { describe, expect, it } from "vitest";

import { requestReferences } from "@/lib/email/receiving";
import { correspondenceText } from "@/lib/responses/content";
import { convertHtmlToText } from "@/lib/responses/htmlText";

const ELLIPSIS = "[Content omitted by HTML safety limit]";
const convert = (html: string) => correspondenceText({ text: null, html });

describe("convertHtmlToText compatibility", () => {
  it.each([
    [
      "nested inline markup",
      "<div><p>Hello <b>bold <i>both</i></b> world</p></div>",
      "Hello bold both world",
    ],
    ["unclosed inline markup", "<p>Hello <b>world", "Hello world"],
    ["stray angle brackets", "<p>1 < 2 & 3 > 2</p>", "1 < 2 & 3 > 2"],
    ["comments separate blocks", "<p>a</p><!-- hidden --><p>b</p>", "a\n\nb"],
    ["table cells remain inline", "<table><tr><td>a</td><td>b</td></tr></table>", "ab"],
  ])("%s", (_name, html, expected) => {
    expect(convert(html)).toBe(expected);
  });

  it("decodes text entities once and preserves non-ASCII whitespace", () => {
    expect(convert("<p>&amp; &lt; &gt; &quot; &#39; &nbsp; end</p>")).toBe(
      "& < > \" ' \u00a0 end"
    );
    expect(convert("<p>&amp;amp; &amp;lt;</p>")).toBe("&amp; &lt;");
  });

  it("preserves the wrapper's invisible and control character behavior", () => {
    expect(convert("<p>a\u200Eb\u200Bc</p>")).toBe("ab c");
    expect(convert("<p>a\u0007b\u000Cc</p>")).toBe("ab c");
  });

  it("keeps raw-text elements inert and skips active or embedded content", () => {
    expect(convert("<textarea>&lt;b&gt;</textarea><p>after</p>")).toBe("<b>\n\nafter");
    expect(convert("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
      "<script>alert(1)</script>"
    );
    expect(convert("<textarea><script>alert(1)</script></textarea><p>after</p>")).toBe(
      "<script>alert(1)</script>\n\nafter"
    );
    expect(convert("<xmp><b>bold?</b></xmp><p>after</p>")).toBe("<b>bold?</b>\n\nafter");
    expect(convert("<xmp>&lt;b&gt;</xmp>")).toBe("&lt;b&gt;");
    expect(
      convert('<iframe src="https://evil.invalid"><p>inner</p></iframe><p>after</p>')
    ).toBe("after");
    expect(convert('<iframe src="https://evil.invalid"><p>inner</p>')).toBe("");
    expect(
      convert(
        "<script>bad()</script><style>bad</style><svg>bad</svg>" +
          '<iframe src="https://evil.invalid"></iframe><object data="x"></object>' +
          '<embed src="y"><img src="x"><p>after</p>'
      )
    ).toBe("after");
  });

  it("scopes conversion to body content when a body exists", () => {
    expect(
      convert(
        "<html><head><title>hidden</title><script>bad()</script></head>" +
          "<body><p>visible</p></body></html>"
      )
    ).toBe("visible");
    expect(convert("<title>Title Text</title><p>body</p>")).toBe("Title Text\n\nbody");
  });

  it.each([
    [
      "different label",
      '<a href="https://example.org/privacy">Privacy information</a>',
      "Privacy information [https://example.org/privacy]",
    ],
    [
      "same label",
      '<a href="https://example.org">https://example.org</a>',
      "https://example.org",
    ],
    [
      "trailing slash",
      '<a href="https://example.org/">https://example.org</a>',
      "https://example.org [https://example.org/]",
    ],
    ["relative href", '<a href="/relative/path">rel</a>', "rel [/relative/path]"],
    ["missing href", "<a>nohref</a>", "nohref"],
    [
      "javascript scheme stays inert text",
      '<a href="javascript:alert(1)">click</a>',
      "click [javascript:alert(1)]",
    ],
    [
      "data URL stays inert text",
      '<a href="data:text/html;base64,PHNjcmlwdD4=">data</a>',
      "data [data:text/html;base64,PHNjcmlwdD4=]",
    ],
    [
      "unicode href",
      '<a href="https://example.org/ü?x=✓">unicode</a>',
      "unicode [https://example.org/ü?x=✓]",
    ],
    ["mailto", '<a href="mailto:a@example.org">mail</a>', "mail [a@example.org]"],
    ["fragment only", '<a href="#frag">frag</a>', "frag"],
    [
      "image-only link",
      '<a href="https://x.invalid"><img src=x></a><p>after</p>',
      "https://x.invalid\n\nafter",
    ],
  ])("link formatting: %s", (_name, html, expected) => {
    expect(convert(html)).toBe(expected);
  });

  it.each([
    ["textarea entities", "<textarea>&amp; &amp;lt;</textarea>", "& &lt;"],
    ["title entities", "<title>A &amp; B</title>", "A & B"],
    [
      "hidden noscript body",
      "<p>Real reply</p><noscript><body></body></noscript>",
      "Real reply",
    ],
    [
      "hidden template body",
      "<template><body>Hidden</body></template><p>Real reply</p>",
      "Real reply",
    ],
    [
      "nested body",
      "<body><p>One</p><body><p>Two</p></body><p>Three</p></body>",
      "One\n\nTwo\n\nThree",
    ],
    [
      "malformed fragment",
      "<p>First</p><div><body>Middle</body></div><p>Last</p>",
      "First\n\nMiddle\n\nLast",
    ],
    ["unclosed head", "<html><head><title>Hidden</title><body>Reply", "Reply"],
    [
      "case-sensitive href",
      '<h2><a href="https://example.org/Case?Sig=AbC&amp;b=2">View</a></h2>',
      "VIEW [https://example.org/Case?Sig=AbC&b=2]",
    ],
    ["empty pre", "A&nbsp;<pre></pre>B", "A\u00a0\n\nB"],
    ["whitespace pre", "A <pre>   </pre>B", "A \n\nB"],
    ["pre inline spaces", "<pre>x <span>  y</span>  </pre>", "x   y"],
  ])("%s", (_label, html, expected) => expect(convert(html)).toBe(expected));

  it("normalizes attribute whitespace before formatting a link", () => {
    expect(convert('<a href="https://x.invalid/\nBcc:\tvictim@example.org">nl</a>')).toBe(
      "nl [https://x.invalid/ Bcc: victim@example.org]"
    );
  });

  it.each([
    ["paragraphs", "<p>a</p><p>b</p>", "a\n\nb"],
    ["divs", "<div>a</div><div>b</div>", "a\nb"],
    ["breaks", "a<br><br><br><br>b", "a\n\n\n\nb"],
    [
      "preformatted text",
      "<pre>  keep\n  spaces  </pre><p>after</p>",
      "keep\n  spaces\n\nafter",
    ],
    ["headings", "<h2>Title</h2><p>body</p>", "TITLE\n\nbody"],
    ["blockquotes", "<blockquote>quoted</blockquote><p>after</p>", "> quoted\n\nafter"],
    ["horizontal rules", "<p>a</p><hr><p>b</p>", `a\n\n${"-".repeat(40)}\n\nb`],
  ])("block formatting: %s", (_name, html, expected) => {
    expect(convert(html)).toBe(expected);
  });

  it("formats ordered, unordered and nested lists iteratively", () => {
    expect(convert("<ul><li>a</li><li>b</li></ul>")).toBe("* a\n* b");
    expect(convert("<ol><li>a</li><li>b</li></ol>")).toBe("1. a\n2. b");
    expect(convert("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>")).toBe(
      "* a\n    * b\n* c"
    );
  });

  it("enforces depth and per-parent child limits without recursive overflow", () => {
    const nested = (depth: number) =>
      "<div>".repeat(depth) + "x" + "</div>".repeat(depth);
    expect(convert(nested(99))).toBe("x");
    expect(convert(nested(100))).toBe("x");
    expect(convert(nested(101))).toBe(ELLIPSIS);
    expect(convert(nested(10_000))).toBe(ELLIPSIS);

    expect(convert("<i>x</i>".repeat(50_001))).toBe(`${"x".repeat(50_000)}${ELLIPSIS}`);
    const manyChildren = `<div>${"<span>x</span>".repeat(50_001)}</div>`;
    expect(convert(manyChildren)).toBe(`${"x".repeat(50_000)}${ELLIPSIS}`);
    const separateParents = `<div>${"<span>x</span>".repeat(30_000)}</div>`.repeat(2);
    expect(convert(separateParents)).toBe(`${"x".repeat(30_000)}\n${"x".repeat(30_000)}`);
  });

  it("keeps reference detection and wrapper guards on converted output", () => {
    const reference = `BM-${"a1".repeat(16)}`;
    expect(requestReferences(convert(`<p>Re: ${reference}</p>`))).toEqual([
      reference.toUpperCase(),
    ]);
    expect(requestReferences(convert(`<p>Re: BM-<b>${"a1".repeat(16)}</b></p>`))).toEqual(
      [reference.toUpperCase()]
    );
    const smuggled = convert(`<p>Re: BM-\u200B${"a1".repeat(16)}</p>`);
    expect(smuggled).toBe(`Re: BM- ${"a1".repeat(16)}`);
    expect(requestReferences(smuggled)).toEqual([]);
    expect(correspondenceText({ text: "a".repeat(100_000), html: null })).toHaveLength(
      100_000
    );
    const outputGuard = () => convert(`<p>${"a".repeat(100_000)}&nbsp;</p>`);
    expect(outputGuard).toThrowError(/The converted reply exceeds/);
  });

  it("retains the converter input guard below the wrapper boundary", () => {
    expect(() => convertHtmlToText("x".repeat(2_000_001))).toThrow(RangeError);
  });
});
