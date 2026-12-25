import { hasChildren, isTag, isText, type ChildNode, type Node } from "domhandler";
import { decodeHTML, decodeHTMLAttribute } from "entities";
import { parseDocument } from "htmlparser2";

const MAX_INPUT_LENGTH = 2_000_000;
const MAX_DEPTH = 100;
const MAX_CHILD_NODES = 50_000;
const ELLIPSIS = "[Content omitted by HTML safety limit]";

const SKIP_ELEMENTS = new Set([
  "script",
  "style",
  "img",
  "iframe",
  "object",
  "embed",
  "svg",
  "template",
  "noscript",
]);
const RAW_TEXT_ELEMENTS = new Set([
  "script",
  "style",
  "iframe",
  "noembed",
  "noframes",
  "plaintext",
  "xmp",
]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const HTML_WHITESPACE = /[\t\n\f\r \u200B]+/g;

type ListContext = {
  ordered: boolean;
  depth: number;
  index: number;
};

type RenderContext = {
  pre: boolean;
  uppercase: boolean;
  list: ListContext | null;
};

type Frame = {
  node: ChildNode;
  depth: number;
  parentName: string;
  context: RenderContext;
  builder: TextBuilder;
  exiting: boolean;
  ellipsis: boolean;
  anchorBuilder?: TextBuilder;
};

class TextBuilder {
  private chunks: string[] = [];
  private lastChar = "";
  private pendingBreak = 0;
  private pendingSpace = false;
  private preStarts: number[] = [];

  hasText() {
    return this.chunks.length > 0;
  }

  startPre() {
    this.preStarts.push(this.chunks.length);
  }

  endPre() {
    const start = this.preStarts.pop() ?? this.chunks.length;
    if (start === this.chunks.length) return;
    this.pendingSpace = false;
    while (this.chunks.length > start) {
      const index = this.chunks.length - 1;
      const trimmed = this.chunks[index]!.trimEnd();
      if (trimmed) {
        this.chunks[index] = trimmed;
        break;
      }
      this.chunks.pop();
    }
    this.lastChar = this.chunks.at(-1)?.slice(-1) ?? "";
  }

  requestBreak(count: number) {
    this.pendingBreak = Math.max(this.pendingBreak, count);
    this.pendingSpace = false;
  }

  lineBreak() {
    this.pendingBreak += 1;
    this.pendingSpace = false;
  }

  write(raw: string, uppercase = false, pre = false) {
    if (!raw) return;
    let text = pre ? raw : raw.replace(HTML_WHITESPACE, " ");
    if (uppercase) text = text.toUpperCase();
    if (pre && this.chunks.length === (this.preStarts.at(-1) ?? 0))
      text = text.trimStart();
    if (
      !pre &&
      (this.pendingBreak > 0 ||
        !this.hasText() ||
        this.lastChar === "\n" ||
        this.lastChar === " ")
    ) {
      text = text.replace(/^ +/, "");
    }
    if (!text) return;
    this.flushBreak();
    this.flushSpace(text.startsWith(" "));
    if (!pre && this.lastChar === " " && text.startsWith(" ")) {
      text = text.replace(/^ +/, "");
    }
    if (!text) return;
    this.chunks.push(text);
    this.lastChar = text.slice(-1);
    this.pendingSpace = !pre && text.endsWith(" ");
  }

  writeLiteral(text: string) {
    if (!text) return;
    this.flushBreak();
    this.flushSpace(text.startsWith(" "));
    this.chunks.push(text);
    this.lastChar = text.slice(-1);
    this.pendingSpace = text.endsWith(" ");
  }

  finish() {
    return this.chunks.join("");
  }

  private flushBreak() {
    if (this.pendingBreak > 0 && this.hasText()) {
      this.chunks.push("\n".repeat(this.pendingBreak));
      this.lastChar = "\n";
    }
    this.pendingBreak = 0;
  }

  private flushSpace(nextStartsWithSpace: boolean) {
    if (
      this.pendingSpace &&
      this.hasText() &&
      this.lastChar !== " " &&
      this.lastChar !== "\n" &&
      !nextStartsWithSpace
    ) {
      this.chunks.push(" ");
      this.lastChar = " ";
    }
    this.pendingSpace = false;
  }
}

function childrenOf(node: Node): ChildNode[] {
  return hasChildren(node) ? node.children : [];
}

function nameOf(node: Node) {
  return isTag(node) ? node.name.toLowerCase() : "";
}

function childContext(name: string, context: RenderContext): RenderContext {
  if (HEADINGS.has(name)) return { ...context, uppercase: true };
  if (name === "pre") return { ...context, pre: true };
  if (name === "ul" || name === "ol") {
    return {
      ...context,
      list: {
        ordered: name === "ol",
        depth: (context.list?.depth ?? -1) + 1,
        index: 0,
      },
    };
  }
  return context;
}

function beforeNode(name: string, context: RenderContext, builder: TextBuilder) {
  if (name === "body" || name === "p" || HEADINGS.has(name) || name === "blockquote") {
    builder.requestBreak(2);
  } else if (name === "div" || name === "ul" || name === "ol" || name === "li") {
    builder.requestBreak(1);
  } else if (name === "details" || name === "title") {
    builder.requestBreak(2);
  }

  if (name === "li" && context.list) {
    context.list.index += 1;
    const marker = context.list.ordered ? `${context.list.index}. ` : "* ";
    builder.writeLiteral(`${"  ".repeat(context.list.depth * 2)}${marker}`);
  } else if (name === "blockquote") {
    builder.writeLiteral("> ");
  } else if (name === "pre") {
    builder.startPre();
    builder.requestBreak(2);
  } else if (name === "br") {
    builder.lineBreak();
  } else if (name === "hr") {
    builder.requestBreak(2);
    builder.writeLiteral("-".repeat(40));
    builder.requestBreak(2);
  }
}

function afterBreak(name: string) {
  if (
    name === "body" ||
    name === "p" ||
    HEADINGS.has(name) ||
    name === "blockquote" ||
    name === "pre" ||
    name === "details" ||
    name === "title"
  ) {
    return 2;
  }
  if (name === "div" || name === "ul" || name === "ol" || name === "li") return 1;
  return 0;
}

function afterNode(name: string, builder: TextBuilder) {
  if (name === "pre") builder.endPre();
  const count = afterBreak(name);
  if (count > 0) builder.requestBreak(count);
}

function needsExit(name: string) {
  return name === "a" || name === "pre" || afterBreak(name) > 0;
}

function normalizeAttribute(value: string | undefined) {
  return value
    ? decodeHTMLAttribute(value)
        .replace(/[\t\n\f\r ]+/g, " ")
        .trim()
    : "";
}

function formatAnchor(text: string, href: string) {
  const printableHref = href.replace(/^mailto:/, "");
  if (!printableHref || printableHref.startsWith("#")) return text;
  if (!text) return printableHref;
  if (text === printableHref) return text;
  return `${text} [${printableHref}]`;
}

// Walk the document once. Email fragments can contain multiple or nested
// bodies and visible siblings. A body is a block, never a new traversal root.
function renderNodes(nodes: ChildNode[], builder: TextBuilder, context: RenderContext) {
  const stack: Frame[] = nodes
    .slice(0, MAX_CHILD_NODES)
    .map((node) => ({
      node,
      depth: 0,
      parentName: "",
      context,
      builder,
      exiting: false,
      ellipsis: false,
    }))
    .reverse();

  while (stack.length > 0) {
    const frame = stack.pop()!;
    const name = nameOf(frame.node);

    if (frame.ellipsis) {
      frame.builder.write(ELLIPSIS, frame.context.uppercase, frame.context.pre);
      continue;
    }

    if (frame.exiting) {
      if (name === "a" && isTag(frame.node)) {
        const anchorBuilder = frame.anchorBuilder;
        if (!anchorBuilder) throw new Error("Anchor builder missing");
        const text = anchorBuilder.finish().trim();
        const href = normalizeAttribute(frame.node.attribs.href);
        // The label already inherited the heading style. URLs are case-sensitive.
        frame.builder.write(formatAnchor(text, href), false, frame.context.pre);
      } else {
        afterNode(name, frame.builder);
      }
      continue;
    }

    // htmlparser2 may keep a visible body inside an unclosed head.
    if (frame.parentName === "head" && (name === "title" || isText(frame.node))) continue;
    if (isText(frame.node)) {
      const raw = RAW_TEXT_ELEMENTS.has(frame.parentName)
        ? frame.node.data
        : decodeHTML(frame.node.data);
      frame.builder.write(raw, frame.context.uppercase, frame.context.pre);
      continue;
    }

    if (SKIP_ELEMENTS.has(name)) continue;
    if (name === "br" || name === "hr") {
      beforeNode(name, frame.context, frame.builder);
      continue;
    }

    const children = childrenOf(frame.node);
    if (frame.depth >= MAX_DEPTH && children.length > 0) {
      frame.builder.write(ELLIPSIS, frame.context.uppercase, frame.context.pre);
      continue;
    }
    if (!isTag(frame.node) && children.length === 0) continue;

    const nextContext = childContext(name, frame.context);
    const nextBuilder = name === "a" ? new TextBuilder() : frame.builder;
    if (isTag(frame.node)) beforeNode(name, nextContext, nextBuilder);

    if (isTag(frame.node) && needsExit(name)) {
      stack.push({
        ...frame,
        context: nextContext,
        builder: frame.builder,
        ...(name === "a" ? { anchorBuilder: nextBuilder } : {}),
        exiting: true,
      });
    }

    if (children.length > MAX_CHILD_NODES) {
      stack.push({
        ...frame,
        context: nextContext,
        builder: nextBuilder,
        exiting: false,
        ellipsis: true,
      });
    }

    const count = Math.min(children.length, MAX_CHILD_NODES);
    for (let index = count - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child === undefined) continue;
      stack.push({
        node: child,
        depth: frame.depth + 1,
        parentName: name,
        context: nextContext,
        builder: nextBuilder,
        exiting: false,
        ellipsis: false,
      });
    }
  }
}

/** Convert untrusted HTML without recursive traversal or active-content execution. */
export function convertHtmlToText(html: string) {
  if (html.length > MAX_INPUT_LENGTH) {
    throw new RangeError("HTML input exceeds 2000000 characters");
  }
  const document = parseDocument(html, { decodeEntities: false });
  const builder = new TextBuilder();
  renderNodes(document.children, builder, { pre: false, uppercase: false, list: null });
  if (document.children.length > MAX_CHILD_NODES) builder.write(ELLIPSIS);
  return builder.finish();
}
