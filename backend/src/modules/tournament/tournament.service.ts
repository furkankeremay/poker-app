import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GameGateway } from '../gateway/game.gateway';
import { CreateTournamentDto } from './dto/create-tournament.dto';

export const BLIND_LEVELS = [
  { small: 10,  big: 20  },
  { small: 20,  big: 40  },
  { small: 50,  big: 100 },
  { small: 100, big: 200 },
  { small: 200, big: 400 },
  { small: 500, big: 1000 },
];
export const BLIND_LEVEL_DURATION_MS = 10 * 60 * 1000;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

@Injectable()
export class TournamentService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => GameGateway))
    private readonly gateway: GameGateway,
  ) {}

  onModuleInit() {
    // Check every 30 s for tournaments ready to start
    setInterval(() => void this.checkAndStart(), 30_000);
  }

  // ── REST ─────────────────────────────────────────────────────────────────────

  async create(adminId: string, dto: CreateTournamentDto) {
    return this.prisma.tournament.create({
      data: {
        name: dto.name,
        gameType: dto.gameType ?? 'holdem',
        buyIn: dto.buyIn,
        startingChips: dto.startingChips,
        maxPlayers: dto.maxPlayers,
        startTime: new Date(dto.startTime),
      },
    });
  }

  async list() {
    const rows = await this.prisma.tournament.findMany({
      orderBy: { startTime: 'asc' },
      include: { players: { select: { userId: true, status: true, finishPosition: true } } },
    });
    return rows.map(t => ({
      id: t.id,
      name: t.name,
      gameType: t.gameType,
      status: t.status,
      buyIn: t.buyIn,
      startingChips: t.startingChips,
      maxPlayers: t.maxPlayers,
      registeredCount: t.registeredCount,
      startTime: t.startTime.toISOString(),
      roomCode: t.roomCode,
      prizePool: t.prizePool,
    }));
  }

  async register(tournamentId: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Tournament not found');
    if (t.status !== 'upcoming') throw new BadRequestException('Registration closed');
    if (t.registeredCount >= t.maxPlayers) throw new BadRequestException('Tournament full');

    const already = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_userId: { tournamentId, userId } },
    });
    if (already) throw new BadRequestException('Already registered');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.chipBalance < t.buyIn) throw new BadRequestException('Insufficient chip balance');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: t.buyIn } },
      }),
      this.prisma.tournamentPlayer.create({
        data: { tournamentId, userId, currentChips: t.startingChips },
      }),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: {
          registeredCount: { increment: 1 },
          prizePool: { increment: t.buyIn },
        },
      }),
    ]);

    // Auto-start when full
    const updated = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (updated && updated.registeredCount >= updated.maxPlayers) {
      void this.startTournament(updated.id);
    }

    return { success: true };
  }

  // ── Start logic ───────────────────────────────────────────────────────────────

  async checkAndStart() {
    const now = new Date();
    const due = await this.prisma.tournament.findMany({
      where: { status: 'upcoming', startTime: { lte: now }, registeredCount: { gte: 2 } },
    });
    for (const t of due) {
      void this.startTournament(t.id);
    }
  }

  async startTournament(tournamentId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: { include: { user: { select: { id: true, username: true, avatar: true } } } } },
    });
    if (!t || t.status !== 'upcoming') return;
    if (t.players.length < 2) return;

    const code = await this.generateUniqueRoomCode();

    // Create a tournament room hosted by the first registered player (or any user)
    const hostId = t.players[0].userId;

    const room = await this.prisma.room.create({
      data: {
        code,
        name: t.name,
        hostId,
        smallBlind: BLIND_LEVELS[0].small,
        bigBlind: BLIND_LEVELS[0].big,
        maxPlayers: t.maxPlayers,
        status: 'PLAYING',
        gameType: t.gameType,
      },
    });

    const now = new Date();

    // Seat all tournament players
    for (let i = 0; i < t.players.length; i++) {
      const tp = t.players[i];
      await this.prisma.roomPlayer.create({
        data: {
          roomId: room.id,
          userId: tp.userId,
          seatNumber: i + 1,
          chips: t.startingChips,
        },
      });
    }

    // Create the Game record
    const game = await this.prisma.game.create({
      data: {
        roomId: room.id,
        gamePlayers: {
          create: t.players.map((tp, i) => ({
            userId: tp.userId,
            seatNumber: i + 1,
            chips: t.startingChips,
          })),
        },
      },
      include: { gamePlayers: true },
    });

    await this.prisma.tournament.update({
      where: { id: tournamentId },
      data: { status: 'running', roomCode: code, blindStartTime: now },
    });

    await this.prisma.tournamentPlayer.updateMany({
      where: { tournamentId },
      data: { status: 'active' },
    });

    const players = t.players.map((tp, i) => ({
      userId: tp.userId,
      username: tp.user.username,
      avatar: tp.user.avatar ?? '🦁',
      seatNumber: i + 1,
      chips: t.startingChips,
    }));

    await this.gateway.initializeHand(
      code,
      game.id,
      players,
      BLIND_LEVELS[0].small,
      BLIND_LEVELS[0].big,
      t.gameType,
      tournamentId,
      now.getTime(),
    );
  }

  // ── Elimination & prizes ─────────────────────────────────────────────────────

  async handleEliminations(
    tournamentId: string,
    eliminatedUserIds: string[],
    remainingCount: number,
  ) {
    for (let i = 0; i < eliminatedUserIds.length; i++) {
      const userId = eliminatedUserIds[i];
      const finishPosition = remainingCount + eliminatedUserIds.length - i;
      await this.prisma.tournamentPlayer.updateMany({
        where: { tournamentId, userId },
        data: { status: 'eliminated', finishPosition, currentChips: 0 },
      });
    }
  }

  async distributePrizes(tournamentId: string, winnerUserId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: { orderBy: { finishPosition: 'asc' } } },
    });
    if (!t) return;

    const pool = t.prizePool;

    // Winner (1st) always gets 70%
    const first = Math.floor(pool * 0.70);
    const second = Math.floor(pool * 0.20);
    const third = Math.floor(pool * 0.10);

    const payouts: { userId: string; amount: number; place: number }[] = [];

    // Mark winner as 1st place
    await this.prisma.tournamentPlayer.updateMany({
      where: { tournamentId, userId: winnerUserId },
      data: { status: 'eliminated', finishPosition: 1, currentChips: 0 },
    });

    payouts.push({ userId: winnerUserId, amount: first, place: 1 });

    // Find 2nd and 3rd from the players list
    const others = t.players
      .filter(p => p.userId !== winnerUserId && p.finishPosition)
      .sort((a, b) => (a.finishPosition ?? 99) - (b.finishPosition ?? 99));

    if (others[0]) payouts.push({ userId: others[0].userId, amount: second, place: 2 });
    if (others[1]) payouts.push({ userId: others[1].userId, amount: third, place: 3 });

    // Distribute remainder of prize pool to positions > 3 who were registered
    // (handle rounding remainders by giving to winner)
    const distributed = payouts.reduce((s, p) => s + p.amount, 0);
    const remainder = pool - distributed;
    if (remainder > 0) {
      payouts[0].amount += remainder;
    }

    await Promise.all(
      payouts.map(p =>
        this.prisma.user.update({
          where: { id: p.userId },
          data: { chipBalance: { increment: p.amount } },
        }),
      ),
    );

    await this.prisma.tournament.update({
      where: { id: tournamentId },
      data: { status: 'finished' },
    });

    return payouts;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  private async generateUniqueRoomCode(): Promise<string> {
    let code: string;
    let taken: boolean;
    do {
      code = Array.from(
        { length: 6 },
        () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)],
      ).join('');
      taken = !!(await this.prisma.room.findUnique({ where: { code } }));
    } while (taken);
    return code;
  }
}
