-- Preserve installed scope choices. Older writers do not know this field.
-- On the first edit the application records the pre-edit publication origin.
ALTER TABLE "RequestTemplate" ADD COLUMN "hasOperatorPublication" BOOLEAN;
