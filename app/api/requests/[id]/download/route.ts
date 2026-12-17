import { requireActor } from "@/lib/auth";
import { recordAudit } from "@/lib/audit/service";
import { renderPostalPdf } from "@/lib/requests/postalPdf";
import { AppError, isAppError } from "@/lib/core/errors";
import { getApprovedManualMessage } from "@/lib/db/repositories/requestManual";
import { attachmentDisposition } from "@/lib/evidence/files";
import { parseWithSchema } from "@/lib/validation/form";
import { entityIdSchema } from "@/lib/validation/ids";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const actor = await requireActor();
    const id = parseWithSchema(entityIdSchema, (await params).id);
    const query = new URL(request.url).searchParams;
    const format = query.get("format") ?? "txt";
    if (
      !["pdf", "txt"].includes(format) ||
      query.getAll("format").length > 1 ||
      query.getAll("snapshot").length > 1
    )
      throw new AppError({
        code: "VALIDATION_FAILED",
        message: "Choose one supported download format and version.",
      });
    const pdf = format === "pdf";
    // Existing unversioned TXT downloads retain their semantics. Never
    // silently replace the version shown on the submission screen.
    const expected =
      pdf || query.has("snapshot")
        ? {
            snapshotId: parseWithSchema(entityIdSchema, query.get("snapshot")),
            postalPdf: pdf,
          }
        : undefined;
    const message = await getApprovedManualMessage(actor, id, expected);
    const body = pdf
      ? await renderPostalPdf(message)
      : `Subject: ${message.subject}\n\n${message.body}\n`;
    await recordAudit({
      actor,
      action: "request.downloaded",
      resourceType: "removal_request",
      resourceId: id,
    });
    return new Response(body, {
      headers: {
        "Content-Type": pdf ? "application/pdf" : "text/plain; charset=utf-8",
        "Content-Disposition": attachmentDisposition(
          pdf ? "approved-request.pdf" : "approved-request.txt"
        ),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return Response.json(
      isAppError(error)
        ? { error: error.code, message: error.message }
        : { error: "INTERNAL_ERROR" },
      {
        status: isAppError(error) ? error.status : 500,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}
