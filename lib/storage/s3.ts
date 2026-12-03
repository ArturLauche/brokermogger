/**
 * S3 compatible storage adapter (AWS S3, MinIO, Garage, ...).
 *
 * Identity documents are encrypted by the application before they reach this
 * adapter. Object metadata must never contain personal data.
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash } from "node:crypto";

import { env } from "@/lib/config/env";
import { AppError } from "@/lib/core/errors";
import { attachmentDisposition } from "@/lib/evidence/files";

import type {
  PutObjectInput,
  SignedUrlOptions,
  StoragePort,
  StoredObject,
} from "./types";

const S3_TIMEOUT_MS = 30_000;

export class S3StorageAdapter implements StoragePort {
  readonly backend = "s3" as const;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly useSse: boolean;

  constructor() {
    if (!env.S3_BUCKET) {
      throw new AppError({
        code: "STORAGE_FAILED",
        message: "S3 storage is selected but S3_BUCKET is not configured.",
      });
    }
    this.bucket = env.S3_BUCKET;
    // Custom endpoints (e.g. KMS-less MinIO) reject AES256 SSE with 501; objects
    // are already application-encrypted with AES-256-GCM before reaching storage.
    this.useSse = !env.S3_ENDPOINT;
    const clientConfig: S3ClientConfig = {
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    };
    if (env.S3_ENDPOINT) {
      clientConfig.endpoint = env.S3_ENDPOINT;
    }
    if (env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY) {
      clientConfig.credentials = {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      };
    }
    this.client = new S3Client(clientConfig);
  }

  async put(input: PutObjectInput): Promise<StoredObject> {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.key,
          Body: input.body,
          ContentType: input.contentType,
          Metadata: input.metadata,
          ...(this.useSse ? { ServerSideEncryption: "AES256" } : {}),
        }),
        { abortSignal: AbortSignal.timeout(S3_TIMEOUT_MS) }
      );
    } catch (error) {
      throw new AppError({
        code: "STORAGE_FAILED",
        message: "The file could not be stored.",
        cause: error,
      });
    }

    return {
      key: input.key,
      byteSize: input.body.byteLength,
      contentType: input.contentType,
      checksumSha256: createHash("sha256").update(input.body).digest("hex"),
      serverSideEncrypted: this.useSse,
    };
  }

  async get(key: string): Promise<Buffer> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
        { abortSignal: AbortSignal.timeout(S3_TIMEOUT_MS) }
      );
      const bytes = await response.Body?.transformToByteArray();
      if (!bytes) {
        throw new Error("empty body");
      }
      return Buffer.from(bytes);
    } catch (error) {
      throw new AppError({
        code: "STORAGE_FAILED",
        message: "The file could not be read.",
        cause: error,
      });
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(S3_TIMEOUT_MS),
      });
      return true;
    } catch (error: unknown) {
      const meta =
        (error as { $metadata?: { httpStatusCode?: number }; name?: string }) ?? {};
      if (meta.$metadata?.httpStatusCode === 404 || meta.name === "NotFound") {
        return false;
      }
      throw new AppError({
        code: "STORAGE_FAILED",
        message: "Storage availability check failed.",
        cause: error,
      });
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(S3_TIMEOUT_MS),
      });
    } catch (error) {
      throw new AppError({
        code: "STORAGE_FAILED",
        message: "The file could not be deleted from storage.",
        cause: error,
      });
    }
  }

  async signedDownloadUrl(key: string, options: SignedUrlOptions): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ...(options.downloadFilename
        ? {
            ResponseContentDisposition: attachmentDisposition(options.downloadFilename),
          }
        : {}),
    });
    return getSignedUrl(this.client, command, { expiresIn: options.expiresInSeconds });
  }
}
