// fontkit v3 ships without TypeScript definitions. Only the single-font
// coverage check is needed here; PDFKit performs shaping and embedding.
declare module "fontkit" {
  export function openSync(
    path: string
  ): { hasGlyphForCodePoint(codePoint: number): boolean } | { fonts: unknown[] };
}
