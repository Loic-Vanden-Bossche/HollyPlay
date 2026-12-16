-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Approval" AS ENUM ('pending', 'active', 'blocked');

-- CreateTable
CREATE TABLE "User" (
    "id" SERIAL NOT NULL,
    "sub" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" "Approval" NOT NULL DEFAULT 'pending',
    "admin" BOOLEAN NOT NULL DEFAULT false,
    "profile" TEXT NOT NULL,
    "created" INTEGER NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "hash" TEXT NOT NULL,
    "uid" INTEGER NOT NULL,
    "expires" INTEGER NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "Seat" (
    "slot" INTEGER NOT NULL DEFAULT 1,
    "uid" INTEGER NOT NULL,
    "sid" TEXT NOT NULL,
    "game" TEXT NOT NULL,
    "since" INTEGER NOT NULL,
    "until" INTEGER NOT NULL,

    CONSTRAINT "Seat_pkey" PRIMARY KEY ("slot")
);

-- CreateTable
CREATE TABLE "PlayHistory" (
    "uid" INTEGER NOT NULL,
    "game" TEXT NOT NULL,
    "at" INTEGER NOT NULL,

    CONSTRAINT "PlayHistory_pkey" PRIMARY KEY ("uid","game")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" BIGSERIAL NOT NULL,
    "at" INTEGER NOT NULL,
    "actor" INTEGER,
    "action" TEXT NOT NULL,
    "target" INTEGER,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_sub_key" ON "User"("sub");

-- CreateIndex
CREATE UNIQUE INDEX "User_profile_key" ON "User"("profile");

-- CreateIndex
CREATE INDEX "Session_uid_idx" ON "Session"("uid");

-- CreateIndex
CREATE INDEX "Session_expires_idx" ON "Session"("expires");

-- CreateIndex
CREATE UNIQUE INDEX "Seat_uid_key" ON "Seat"("uid");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_uid_fkey" FOREIGN KEY ("uid") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Seat" ADD CONSTRAINT "Seat_uid_fkey" FOREIGN KEY ("uid") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayHistory" ADD CONSTRAINT "PlayHistory_uid_fkey" FOREIGN KEY ("uid") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DB-level guards, including two competing application processes.
CREATE UNIQUE INDEX one_owner ON "User" (admin) WHERE admin;
ALTER TABLE "Seat" ADD CONSTRAINT single_seat CHECK (slot = 1);
