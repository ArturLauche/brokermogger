import type { NextRequest } from "next/server";

import { requireActor } from "@/lib/auth";
import { downloadEvidence } from "@/lib/evidence/service";
import { isAppError } from "@/lib/core/errors";
import { attachmentDisposition } from "@/lib/evidence/files";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const actor = await requireActor();
    const { id } = await context.params;
    const { file, body } = await downloadEvidence(
      actor,
      parseWithSchema(entityIdSchema, id)
    );
    return new Response(Uint8Array.from(body), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": attachmentDisposition(file.filenameMasked ?? "evidence"),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (isAppError(error)) {
      return Response.json(
        { error: error.code, message: error.message },
        { status: error.status, headers: NO_STORE_HEADERS }
      );
    }
    return Response.json(
      { error: "INTERNAL_ERROR" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
