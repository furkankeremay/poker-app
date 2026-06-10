-- TournamentEnhancements: add minPlayers, lateRegEndTime, rebuy support, prize tracking

ALTER TABLE "Tournament" ADD COLUMN "minPlayers"     INTEGER   NOT NULL DEFAULT 2;
ALTER TABLE "Tournament" ADD COLUMN "lateRegEndTime" TIMESTAMP(3);
ALTER TABLE "Tournament" ADD COLUMN "rebuyAllowed"   BOOLEAN   NOT NULL DEFAULT false;
ALTER TABLE "Tournament" ADD COLUMN "rebuyChips"     INTEGER   NOT NULL DEFAULT 0;
ALTER TABLE "Tournament" ADD COLUMN "rebuyCount"     INTEGER   NOT NULL DEFAULT 0;

ALTER TABLE "TournamentPlayer" ADD COLUMN "prizeWon"    INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TournamentPlayer" ADD COLUMN "rebuyCount"  INTEGER NOT NULL DEFAULT 0;
