/*
  Warnings:

  - You are about to drop the column `creatorId` on the `Room` table. All the data in the column will be lost.
  - You are about to drop the column `isPrivate` on the `Room` table. All the data in the column will be lost.
  - You are about to drop the column `maxBuyIn` on the `Room` table. All the data in the column will be lost.
  - You are about to drop the column `minBuyIn` on the `Room` table. All the data in the column will be lost.
  - You are about to drop the column `password` on the `Room` table. All the data in the column will be lost.
  - Added the required column `code` to the `Room` table without a default value. This is not possible if the table is not empty.
  - Added the required column `hostId` to the `Room` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Room" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hostId" TEXT NOT NULL,
    "maxPlayers" INTEGER NOT NULL DEFAULT 9,
    "smallBlind" INTEGER NOT NULL DEFAULT 5,
    "bigBlind" INTEGER NOT NULL DEFAULT 10,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Room_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Room" ("bigBlind", "createdAt", "id", "maxPlayers", "name", "smallBlind", "status", "updatedAt") SELECT "bigBlind", "createdAt", "id", "maxPlayers", "name", "smallBlind", "status", "updatedAt" FROM "Room";
DROP TABLE "Room";
ALTER TABLE "new_Room" RENAME TO "Room";
CREATE UNIQUE INDEX "Room_code_key" ON "Room"("code");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
