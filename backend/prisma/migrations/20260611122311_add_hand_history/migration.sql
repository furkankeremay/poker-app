-- CreateTable
CREATE TABLE "HandHistory" (
    "id" TEXT NOT NULL,
    "roomCode" TEXT NOT NULL,
    "handNumber" INTEGER NOT NULL,
    "pot" INTEGER NOT NULL,
    "winnerIds" TEXT NOT NULL,
    "winnerNames" TEXT NOT NULL,
    "communityCards" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HandHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HandHistoryPlayer" (
    "id" TEXT NOT NULL,
    "handId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "holeCards" TEXT NOT NULL,
    "chipDelta" INTEGER NOT NULL,

    CONSTRAINT "HandHistoryPlayer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HandHistory_roomCode_idx" ON "HandHistory"("roomCode");

-- AddForeignKey
ALTER TABLE "HandHistoryPlayer" ADD CONSTRAINT "HandHistoryPlayer_handId_fkey" FOREIGN KEY ("handId") REFERENCES "HandHistory"("id") ON DELETE CASCADE ON UPDATE CASCADE;
