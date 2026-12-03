/**
 * Filesystem storage adapter for local development.
 *
 * Objects live under `STORAGE_LOCAL_DIR`. Keys are sanitised so that `../`
 * cannot escape the root. Production requires a persistent volume shared by
 * the app and worker. Writes are atomic, including encryption backfills.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";

import type {
  PutObjectInput,
  SignedUrlOptions,
  StoragePort,
  StoredObject,
} from "./types";

function resolveKey(root: string, key: string): string {
  const normalised = key.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalised.includes("..") || path.isAbsolute(normalised)) {
    throw new AppError({
      code: "STORAGE_FAILED",
      message: "Object key is not allowed.",
    });
  }
  const resolved = path.resolve(root, normalised);
  const rootResolved = path.resolve(root);
  const rootPrefix = rootResolved.endsWith(path.sep)
    ? rootResolved
    : `${rootResolved}${path.sep}`;
  if (!resolved.startsWith(rootPrefix)) {
    throw new AppError({
      code: "STORAGE_FAILED",
      message: "Object key is not allowed.",
    });
  }
  return resolved;
}

export class LocalStorageAdapter implements StoragePort {
  readonly backend = "local" as const;

  constructor(private readonly root = env.STORAGE_LOCAL_DIR) {}

  async put(input: PutObjectInput): Promise<StoredObject> {
    const filePath = resolveKey(this.root, input.key);
    await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const tempPath = `${filePath}.${randomUUID()}.pending`;
    try {
      await writeFile(tempPath, input.body, { mode: 0o600 });
      await rename(tempPath, filePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
    return {
      key: input.key,
      byteSize: input.body.byteLength,
      contentType: input.contentType,
      checksumSha256: createHash("sha256").update(input.body).digest("hex"),
      serverSideEncrypted: false,
    };
  }

  async get(key: string): Promise<Buffer> {
    try {
      return await readFile(resolveKey(this.root, key));
    } catch {
      throw new AppError({ code: "STORAGE_FAILED", message: "Object not found." });
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(resolveKey(this.root, key));
      return true;
    } catch {
      return false;
    }
  }

  async delete(key: string): Promise<void> {
    const filePath = resolveKey(this.root, key);
    await rm(filePath, { force: true });
    await rm(`${filePath}.pending`, { force: true });
    const dir = path.dirname(filePath);
    const prefix = `${path.basename(filePath)}.`;
    const entries = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.startsWith(prefix) &&
            /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.pending$/i.test(
              entry.slice(prefix.length)
            )
        )
        .map((entry) => rm(path.join(dir, entry), { force: true }))
    );
  }

  async signedDownloadUrl(key: string, options: SignedUrlOptions): Promise<string> {
    const filename = options.downloadFilename ?? key;
    return `/api/evidence/download?key=${encodeURIComponent(key)}&filename=${encodeURIComponent(filename)}`;
  }
}
