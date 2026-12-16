CREATE TABLE "PushDevice" (
  "endpoint" TEXT PRIMARY KEY,
  "uid" INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "sid" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "lang" TEXT NOT NULL,
  "updated" INTEGER NOT NULL
);
CREATE INDEX "PushDevice_uid_idx" ON "PushDevice"("uid");
