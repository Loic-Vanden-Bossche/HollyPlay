-- Run after Prisma as the migration role. The API never owns the schema.
GRANT SELECT, INSERT, UPDATE ON "User" TO portal;
GRANT SELECT, INSERT, UPDATE, DELETE ON "Session", "Seat" TO portal;
GRANT SELECT, INSERT, UPDATE ON "PlayHistory" TO portal;
GRANT SELECT, INSERT ON "AuditEvent" TO portal;
GRANT USAGE ON SEQUENCE "User_id_seq", "AuditEvent_id_seq" TO portal;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PushDevice" TO portal;
