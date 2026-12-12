-- Preserve existing messages and request identities while adding sender actions.
-- Authorization and the 60-second / 15-minute windows use server time in the service.
ALTER TABLE "ChatMessage"
    ADD COLUMN "editedAt" TIMESTAMPTZ(3),
    ADD COLUMN "deletedAt" TIMESTAMPTZ(3);
