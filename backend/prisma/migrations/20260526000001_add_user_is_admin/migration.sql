-- AlterTable
ALTER TABLE "User" ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false;

-- Grant admin to the owner account
UPDATE "User" SET "isAdmin" = true WHERE "email" = 'keremayfurkan@gmail.com';
