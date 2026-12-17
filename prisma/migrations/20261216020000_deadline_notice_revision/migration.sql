-- Revision zero retains existing queue keys until the actual target changes.
ALTER TABLE "RemovalRequest" ADD COLUMN "deadlineRevision" INTEGER NOT NULL DEFAULT 0;
