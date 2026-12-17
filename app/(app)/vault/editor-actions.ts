"use server";

import type { EditorState } from "@/components/profiles/private-editor";
import { requireActor } from "@/lib/auth";
import {
  revealOwnedIdentifier,
  revealOwnedProfileForEditing,
} from "@/lib/db/repositories/profiles";
import { formString } from "@/lib/validation/form";
import type { IdentifierFields } from "./actions";
import type { EditProfileFields } from "./profiles/[id]/edit/actions";

export async function revealProfileForEditor(
  _previous: EditorState<EditProfileFields>,
  data: FormData
): Promise<EditorState<EditProfileFields>> {
  const actor = await requireActor();
  try {
    const profile = await revealOwnedProfileForEditing(actor, formString(data, "id"));
    return {
      values: {
        profileId: profile.id,
        displayName: profile.displayName,
        countryCode: profile.countryCode,
        region: profile.region ?? "",
        residencyConfirmed: profile.residencyConfirmed ? "true" : "false",
        legalName: profile.legalName,
        contactEmail: profile.contactEmail,
      },
    };
  } catch {
    return { failed: true };
  }
}

export async function revealIdentifierForEditor(
  _previous: EditorState<IdentifierFields>,
  data: FormData
): Promise<EditorState<IdentifierFields>> {
  const actor = await requireActor();
  try {
    const row = await revealOwnedIdentifier(actor, formString(data, "id"));
    return {
      values: {
        identifierId: row.id,
        profileId: row.profileId,
        type: row.type,
        value: row.value,
        label: row.label ?? "",
      },
    };
  } catch {
    return { failed: true };
  }
}
