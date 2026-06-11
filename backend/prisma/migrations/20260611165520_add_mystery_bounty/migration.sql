-- AlterTable
ALTER TABLE "Tournament" ADD COLUMN     "tournamentType" TEXT NOT NULL DEFAULT 'normal';

-- AlterTable
ALTER TABLE "TournamentPlayer" ADD COLUMN     "bountyValue" INTEGER NOT NULL DEFAULT 0;
