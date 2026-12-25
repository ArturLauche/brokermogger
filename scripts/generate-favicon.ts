/** Run with npx tsx scripts/generate-favicon.ts after changing the mark or renderer. */
import { writeFile } from "node:fs/promises";
import { renderBrandIcon } from "../app/_icons/render-brand-icon";

async function generateFavicon() {
  const sizes = [16, 32, 48, 128];
  const directory = Buffer.alloc(6 + sizes.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  const frames: Buffer[] = [];
  let offset = directory.length;
  for (const [index, size] of sizes.entries()) {
    const png = renderBrandIcon({ width: size, height: size });
    const frame = Buffer.from(await png.arrayBuffer());
    const entry = 6 + index * 16;
    directory[entry] = directory[entry + 1] = size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(frame.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    frames.push(frame);
    offset += frame.length;
  }
  await writeFile("app/favicon.ico", Buffer.concat([directory, ...frames]));
}

void generateFavicon();
