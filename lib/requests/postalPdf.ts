import path from "node:path";
import { openSync } from "fontkit";
import { AppError } from "@/lib/core/errors";
import type { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";

const fontPath = path.join(process.cwd(), "app", "fonts", "Geist-Print.ttf");
let coverage: ReturnType<typeof openSync> | undefined;

// Do not let a missing glyph silently turn a name or postal address into boxes.
export function printablePostalText(...parts: (string | null)[]) {
  try {
    coverage ??= openSync(fontPath);
  } catch {
    // Packaging errors must not block the manual submission page or text fallback.
    return false;
  }
  const font = coverage;
  if (!("hasGlyphForCodePoint" in font)) return false;
  for (const text of parts) {
    if (!text) return false;
    for (const ch of text) {
      if (ch !== "\n" && ch !== "\r" && !font.hasGlyphForCodePoint(ch.codePointAt(0)!))
        return false;
    }
  }
  return true;
}

/** Never resolve a template, profile or recipient here. The exact approved
 * snapshot + sealed envelope are the only source of personal content. */
export async function renderPostalPdf(
  message: Awaited<ReturnType<typeof getApprovedManualMessage>>
) {
  const {
    subject,
    body,
    envelope: { destination, channel },
  } = message;
  if (
    channel !== "POSTAL" ||
    !destination ||
    !printablePostalText(destination, subject, body)
  ) {
    throw new AppError({
      code: "VALIDATION_FAILED",
      message:
        "This letter cannot be printed safely with the available font. Download the approved text instead.",
    });
  }
  const { default: PDFDocument } = await import("pdfkit");
  const document = new PDFDocument({
    size: "A4",
    margins: { top: 68, bottom: 64, left: 71, right: 55 },
    compress: true,
  });
  const result = new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const pieces: Buffer[] = [];
    document.on("error", reject);
    document.on("data", (part: Buffer) => pieces.push(part));
    document.on("end", () => resolve(new Uint8Array(Buffer.concat(pieces))));
  });
  document.font(fontPath).fillColor("#181818").fontSize(11);
  const options = { lineGap: 3 };
  document.text(destination, options);
  document.moveDown(2);
  document.fontSize(14).text(subject, options);
  document.moveDown();
  // No fixed height: PDFKit wraps paragraphs, long lines and additional A4 pages.
  document.fontSize(11).text(body, options);
  document.end();
  return result;
}
