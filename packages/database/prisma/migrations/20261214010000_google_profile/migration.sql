-- Optional until the next successful Google login. Preserve existing identities and saves.
ALTER TABLE "User" ADD COLUMN "name" TEXT, ADD COLUMN "picture" TEXT;
