-- AlterTable
ALTER TABLE "Tournament" ALTER COLUMN "status" SET DEFAULT 'registering';

-- CreateTable
CREATE TABLE "SpinGoGame" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "buyIn" INTEGER NOT NULL,
    "multiplier" INTEGER,
    "prizePool" INTEGER NOT NULL DEFAULT 0,
    "roomCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpinGoGame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpinGoPlayer" (
    "id" TEXT NOT NULL,
    "spinGoId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "SpinGoPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpinGoPlayer_spinGoId_userId_key" ON "SpinGoPlayer"("spinGoId", "userId");

-- AddForeignKey
ALTER TABLE "SpinGoPlayer" ADD CONSTRAINT "SpinGoPlayer_spinGoId_fkey" FOREIGN KEY ("spinGoId") REFERENCES "SpinGoGame"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpinGoPlayer" ADD CONSTRAINT "SpinGoPlayer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
