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

// ── PokerStars-style blind levels (15 min each) ──────────────────────────────
export const BLIND_LEVELS = [
  { small:   10, big:    20 }, // L1
  { small:   20, big:    40 }, // L2
  { small:   30, big:    60 }, // L3
  { small:   50, big:   100 }, // L4
  { small:   75, big:   150 }, // L5
  { small:  100, big:   200 }, // L6
  { small:  150, big:   300 }, // L7
  { small:  200, big:   400 }, // L8
  { small:  300, big:   600 }, // L9
  { small:  400, big:   800 }, // L10
  { small:  500, big:  1000 }, // L11
  { small:  750, big:  1500 }, // L12
  { small: 1000, big:  2000 }, // L13
  { small: 1500, big:  3000 }, // L14
  { small: 2000, big:  4000 }, // L15
];
export const BLIND_LEVEL_DURATION_MS = 15 * 60 * 1000;

// ── Prize structure ───────────────────────────────────────────────────────────
/**
 * Returns prize percentages (0-1) for each paid position based on player count.
 * - sit_and_go 6-max:  65/35
 * - sit_and_go 9-max:  50/30/20
 * - 2-4:  100%
 * - 5-9:  65/35
 * - 10-17: 50/30/20
 * - 18-27: 40/25/15/10/10
 * - 28+:   top 10% paid
 */
export function getPrizePercentages(playerCount: number, tournamentType?: string): number[] {
  if (tournamentType === 'sit_and_go') {
    if (playerCount <= 6) return [0.65, 0.35];
    return [0.50, 0.30, 0.20];
  }
  if (playerCount <= 4) return [1.0];
  if (playerCount <= 9) return [0.65, 0.35];
  if (playerCount <= 17) return [0.50, 0.30, 0.20];
  if (playerCount <= 27) return [0.40, 0.25, 0.15, 0.10, 0.10];

  // 28+: top 10% of field paid, minimum 3 spots
  const paidCount = Math.max(3, Math.ceil(playerCount * 0.10));
  const pcts: number[] = [0.35, 0.20, 0.12];
  if (paidCount > 3) {
    const remaining = 1 - pcts.reduce((a, b) => a + b, 0);
    const perSpot = remaining / (paidCount - 3);
    for (let i = 3; i < paidCount; i++) pcts.push(perSpot);
  }
  // Fix floating-point rounding: add remainder to 1st place
  const total = pcts.reduce((a, b) => a + b, 0);
  if (total !== 1) pcts[0] += 1 - total;
  return pcts;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function assignBountyValue(buyIn: number): number {
  const r = Math.random();
  if (r < 0.05) return buyIn * 10;  // 5%  → 10×
  if (r < 0.20) return buyIn * 5;   // 15% → 5×
  if (r < 0.50) return buyIn * 2;   // 30% → 2×
  return buyIn;                       // 50% → 1×
}

@Injectable()
export class TournamentService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => GameGateway))
    private readonly gateway: GameGateway,
  ) {}

  onModuleInit() {
    setInterval(() => void this.checkAndStart(), 30_000);
  }

  // ── REST ─────────────────────────────────────────────────────────────────────

  async create(adminId: string, dto: CreateTournamentDto) {
    const isSitAndGo = dto.tournamentType === 'sit_and_go';
    // Sit & Go starts only when full, not at a scheduled time
    const startTime = isSitAndGo ? new Date('2099-01-01T00:00:00Z') : new Date(dto.startTime);

    return this.prisma.tournament.create({
      data: {
        name: dto.name,
        gameType: dto.gameType ?? 'holdem',
        tournamentType: dto.tournamentType ?? 'normal',
        status: 'registering',
        buyIn: dto.buyIn,
        startingChips: dto.startingChips,
        maxPlayers: dto.maxPlayers,
        minPlayers: isSitAndGo ? dto.maxPlayers : (dto.minPlayers ?? 2),
        startTime,
        lateRegEndTime: null,
        rebuyAllowed: dto.rebuyAllowed ?? false,
        rebuyChips: dto.rebuyChips ?? 0,
        rebuyCount: dto.rebuyCount ?? 0,
        rebuyDeadlineHand: dto.rebuyDeadlineHand ?? 0,
        addonAllowed: dto.addonAllowed ?? false,
        addonChips: dto.addonChips ?? 0,
      },
    });
  }

  async list(userId: string) {
    const rows = await this.prisma.tournament.findMany({
      orderBy: { startTime: 'asc' },
      include: { players: { select: { userId: true, status: true, finishPosition: true, prizeWon: true } } },
    });

    return rows.map(t => ({
      id: t.id,
      name: t.name,
      gameType: t.gameType,
      tournamentType: t.tournamentType,
      status: t.status,
      buyIn: t.buyIn,
      startingChips: t.startingChips,
      maxPlayers: t.maxPlayers,
      minPlayers: t.minPlayers,
      registeredCount: t.registeredCount,
      startTime: t.startTime.toISOString(),
      lateRegEndTime: t.lateRegEndTime?.toISOString() ?? null,
      rebuyAllowed: t.rebuyAllowed,
      rebuyChips: t.rebuyChips,
      rebuyCount: t.rebuyCount,
      roomCode: t.roomCode,
      prizePool: t.prizePool,
      isRegistered: t.players.some(p => p.userId === userId),
      prizePercentages: getPrizePercentages(Math.max(t.registeredCount, t.minPlayers), t.tournamentType),
      rebuyDeadlineHand: t.rebuyDeadlineHand,
      addonAllowed: t.addonAllowed,
      addonChips: t.addonChips,
    }));
  }

  async register(tournamentId: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Turnuva bulunamadı');

    const isLateReg = t.status === 'running' && t.lateRegEndTime && new Date() <= t.lateRegEndTime;
    if (!['registering', 'upcoming'].includes(t.status) && !isLateReg) {
      throw new BadRequestException('Kayıt süresi doldu');
    }
    if (t.registeredCount >= t.maxPlayers) throw new BadRequestException('Turnuva dolu');

    const already = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_userId: { tournamentId, userId } },
    });
    if (already) throw new BadRequestException('Zaten kayıtlısınız');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < t.buyIn) throw new BadRequestException('Yetersiz çip bakiyesi');

    let bountyValue = 0;
    if (t.tournamentType === 'mystery_bounty') bountyValue = assignBountyValue(t.buyIn);
    else if (t.tournamentType === 'knockout') bountyValue = Math.floor(t.buyIn / 2);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: t.buyIn } },
      }),
      this.prisma.tournamentPlayer.create({
        data: { tournamentId, userId, currentChips: t.startingChips, bountyValue },
      }),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: {
          registeredCount: { increment: 1 },
          prizePool: { increment: t.buyIn },
        },
      }),
    ]);

    // Late registration: add the player to the running game
    if (isLateReg && t.roomCode) {
      await this.gateway.addLateRegPlayer(t.roomCode, userId, t.startingChips);
    }

    // Auto-start when full or when startTime has already passed and minPlayers reached
    const updated = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (updated && updated.status === 'registering') {
      const isFull = updated.registeredCount >= updated.maxPlayers;
      const isPastStartTime = updated.startTime <= new Date() && updated.registeredCount >= updated.minPlayers;
      if (isFull || isPastStartTime) {
        this.startTournament(updated.id).catch(err =>
          console.error(`[register] startTournament ${updated.id} threw:`, err),
        );
      }
    }

    return { success: true };
  }

  async unregister(tournamentId: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Turnuva bulunamadı');
    if (!['registering', 'upcoming'].includes(t.status)) {
      throw new BadRequestException('Turnuva başladıktan sonra kayıt iptali yapılamaz');
    }

    const tp = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_userId: { tournamentId, userId } },
    });
    if (!tp) throw new BadRequestException('Bu turnuvaya kayıtlı değilsiniz');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { increment: t.buyIn } },
      }),
      this.prisma.tournamentPlayer.delete({
        where: { tournamentId_userId: { tournamentId, userId } },
      }),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: {
          registeredCount: { decrement: 1 },
          prizePool: { decrement: t.buyIn },
        },
      }),
    ]);

    return { success: true };
  }

  async rebuy(tournamentId: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Turnuva bulunamadı');
    if (!t.rebuyAllowed) throw new BadRequestException('Bu turnuvada rebuy yapılamaz');
    if (t.status !== 'running') throw new BadRequestException('Turnuva aktif değil');
    if (t.lateRegEndTime && new Date() > t.lateRegEndTime) {
      throw new BadRequestException('Rebuy süresi doldu');
    }

    const tp = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_userId: { tournamentId, userId } },
    });
    if (!tp) throw new NotFoundException('Turnuva oyuncusu bulunamadı');
    if (tp.status !== 'eliminated') throw new BadRequestException('Sadece elenen oyuncular rebuy yapabilir');

    // Check max rebuys
    if (t.rebuyCount > 0 && tp.rebuyCount >= t.rebuyCount) {
      throw new BadRequestException(`Maksimum ${t.rebuyCount} rebuy hakkı doldu`);
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < t.buyIn) throw new BadRequestException('Yetersiz çip bakiyesi');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: t.buyIn } },
      }),
      this.prisma.tournamentPlayer.update({
        where: { tournamentId_userId: { tournamentId, userId } },
        data: {
          status: 'active',
          currentChips: t.rebuyChips,
          finishPosition: null,
          rebuyCount: { increment: 1 },
        },
      }),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: { prizePool: { increment: t.buyIn } },
      }),
    ]);

    // Restore chips in live game state
    if (t.roomCode) {
      await this.gateway.addTournamentRebuyChips(t.roomCode, userId, t.rebuyChips);
    }

    return { success: true, chips: t.rebuyChips };
  }

  async addon(tournamentId: string, userId: string) {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId } });
    if (!t) throw new NotFoundException('Turnuva bulunamadı');
    if (!t.addonAllowed) throw new BadRequestException('Bu turnuvada add-on yok');
    if (t.status !== 'running') throw new BadRequestException('Turnuva henüz başlamadı veya bitti');

    const tp = await this.prisma.tournamentPlayer.findUnique({
      where: { tournamentId_userId: { tournamentId, userId } },
    });
    if (!tp) throw new NotFoundException('Bu turnuvaya kayıtlı değilsiniz');
    if (tp.addonTaken) throw new BadRequestException('Add-on zaten alındı');
    if (tp.status === 'eliminated') throw new BadRequestException('Elenmiş oyuncular add-on alamaz');

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { chipBalance: true } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < t.buyIn) throw new BadRequestException('Yetersiz çip bakiyesi');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: t.buyIn } },
      }),
      this.prisma.tournamentPlayer.update({
        where: { tournamentId_userId: { tournamentId, userId } },
        data: { addonTaken: true, currentChips: { increment: t.addonChips } },
      }),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: { prizePool: { increment: t.buyIn } },
      }),
    ]);

    if (t.roomCode) {
      await this.gateway.addTournamentRebuyChips(t.roomCode, userId, t.addonChips);
    }

    return { success: true, chips: t.addonChips };
  }

  // ── Start logic ───────────────────────────────────────────────────────────────

  async checkAndStart() {
    const now = new Date();
    const due = await this.prisma.tournament.findMany({
      where: { status: { in: ['registering', 'upcoming'] }, startTime: { lte: now } },
    });
    for (const t of due) {
      if (t.registeredCount >= t.minPlayers) {
        this.startTournament(t.id).catch(err =>
          console.error(`[checkAndStart] startTournament ${t.id} threw:`, err),
        );
      }
    }
  }

  async startTournament(tournamentId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: { include: { user: { select: { id: true, username: true, avatar: true } } } } },
    });
    if (!t || !['registering', 'upcoming'].includes(t.status)) return;
    if (t.players.length < t.minPlayers) return;

    const code = await this.generateUniqueRoomCode();
    const hostId = t.players[0].userId;
    const now = new Date();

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
      data: { status: 'active', currentChips: t.startingChips },
    });

    const players = t.players.map((tp, i) => ({
      userId: tp.userId,
      username: tp.user.username,
      avatar: tp.user.avatar ?? '🦁',
      seatNumber: i + 1,
      chips: t.startingChips,
    }));

    let tournamentBounties: Record<string, number> | undefined;
    if (t.tournamentType === 'knockout') {
      tournamentBounties = {};
      for (const tp of t.players) {
        tournamentBounties[tp.userId] = tp.bountyValue;
      }
    }

    await this.gateway.initializeHand(
      code,
      game.id,
      players,
      BLIND_LEVELS[0].small,
      BLIND_LEVELS[0].big,
      t.gameType,
      tournamentId,
      now.getTime(),
      undefined,
      undefined,
      undefined,
      undefined,
      tournamentBounties,
      t.rebuyDeadlineHand || undefined,
      t.addonAllowed || undefined,
      t.addonChips || undefined,
    );
  }

  // ── Elimination & prizes ─────────────────────────────────────────────────────

  async handleEliminations(
    tournamentId: string,
    eliminatedUserIds: string[],
    remainingCount: number,
    eliminatorUserId?: string,
  ): Promise<{ userId: string; position: number; bountyWon?: number; bountyGrowth?: number }[]> {
    const t = await this.prisma.tournament.findUnique({ where: { id: tournamentId }, select: { tournamentType: true } });
    const isMysteryBounty = t?.tournamentType === 'mystery_bounty';
    const isKnockout = t?.tournamentType === 'knockout';

    const results: { userId: string; position: number; bountyWon?: number; bountyGrowth?: number }[] = [];
    for (let i = 0; i < eliminatedUserIds.length; i++) {
      const userId = eliminatedUserIds[i];
      const finishPosition = remainingCount + eliminatedUserIds.length - i;

      const tp = await this.prisma.tournamentPlayer.findUnique({
        where: { tournamentId_userId: { tournamentId, userId } },
        select: { bountyValue: true },
      });

      await this.prisma.tournamentPlayer.updateMany({
        where: { tournamentId, userId },
        data: { status: 'eliminated', finishPosition, currentChips: 0 },
      });

      let bountyWon: number | undefined;
      let bountyGrowth: number | undefined;

      if (isMysteryBounty && eliminatorUserId && tp && tp.bountyValue > 0) {
        bountyWon = tp.bountyValue;
        await this.prisma.user.update({
          where: { id: eliminatorUserId },
          data: { chipBalance: { increment: bountyWon } },
        });
      } else if (isKnockout && eliminatorUserId && tp && tp.bountyValue > 0) {
        // 50% credited immediately, 50% added to eliminator's growing bounty
        bountyWon = Math.floor(tp.bountyValue / 2);
        bountyGrowth = tp.bountyValue - bountyWon;
        await this.prisma.user.update({
          where: { id: eliminatorUserId },
          data: { chipBalance: { increment: bountyWon } },
        });
        if (bountyGrowth > 0) {
          await this.prisma.tournamentPlayer.updateMany({
            where: { tournamentId, userId: eliminatorUserId },
            data: { bountyValue: { increment: bountyGrowth } },
          });
        }
      }

      results.push({ userId, position: finishPosition, bountyWon, bountyGrowth });
    }
    return results;
  }

  async distributePrizes(tournamentId: string, winnerUserId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: { orderBy: { finishPosition: 'asc' } } },
    });
    if (!t) return [];

    const pool = t.prizePool;
    const totalPlayers = t.players.length;
    const pcts = getPrizePercentages(totalPlayers, t.tournamentType);

    // Build ordered list: winner first, then 2nd, 3rd, etc. by finishPosition
    await this.prisma.tournamentPlayer.updateMany({
      where: { tournamentId, userId: winnerUserId },
      data: { status: 'eliminated', finishPosition: 1, currentChips: 0 },
    });

    const others = t.players
      .filter(p => p.userId !== winnerUserId && p.finishPosition !== null)
      .sort((a, b) => (a.finishPosition ?? 99) - (b.finishPosition ?? 99));

    const orderedPlayers = [
      { userId: winnerUserId, position: 1 },
      ...others.map(p => ({ userId: p.userId, position: p.finishPosition! })),
    ];

    const payouts: { userId: string; amount: number; place: number }[] = [];
    let distributed = 0;

    for (let i = 0; i < pcts.length && i < orderedPlayers.length; i++) {
      const amount = i < pcts.length - 1
        ? Math.floor(pool * pcts[i])
        : pool - distributed; // give remainder to last paid position
      distributed += Math.floor(pool * pcts[i]);
      payouts.push({ userId: orderedPlayers[i].userId, amount, place: i + 1 });
    }

    // Give any uncaptured rounding remainder to 1st place
    const totalPaid = payouts.reduce((s, p) => s + p.amount, 0);
    if (totalPaid < pool && payouts.length > 0) {
      payouts[0].amount += pool - totalPaid;
    }

    await Promise.all(
      payouts.map(async p => {
        await this.prisma.user.update({
          where: { id: p.userId },
          data: { chipBalance: { increment: p.amount } },
        });
        await this.prisma.tournamentPlayer.updateMany({
          where: { tournamentId, userId: p.userId },
          data: { prizeWon: p.amount },
        });
      }),
    );

    await this.prisma.tournament.update({
      where: { id: tournamentId },
      data: { status: 'finished' },
    });

    return payouts;
  }

  async getGlobalResults() {
    const tournaments = await this.prisma.tournament.findMany({
      where: { status: 'finished' },
      orderBy: { startTime: 'desc' },
      take: 20,
      include: {
        players: {
          where: { finishPosition: { not: null } },
          orderBy: { finishPosition: 'asc' },
          take: 5,
          include: { user: { select: { username: true, avatar: true, level: true } } },
        },
      },
    });
    return tournaments.map(t => ({
      id: t.id,
      name: t.name,
      type: t.tournamentType,
      buyIn: t.buyIn,
      prizePool: t.prizePool,
      players: t.registeredCount,
      date: t.startTime.toISOString(),
      topFinishers: t.players.map(p => ({
        position: p.finishPosition,
        username: p.user.username,
        avatar: p.user.avatar,
        level: p.user.level ?? 1,
        prizeWon: p.prizeWon,
      })),
    }));
  }

  async getBracket(tournamentId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: {
        players: {
          include: { user: { select: { id: true, username: true, avatar: true } } },
        },
      },
    });
    if (!t) throw new NotFoundException('Turnuva bulunamadı');

    const prizePercentages = getPrizePercentages(t.registeredCount, t.tournamentType);

    return {
      tournamentId: t.id,
      name: t.name,
      status: t.status,
      prizePool: t.prizePool,
      maxPlayers: t.maxPlayers,
      registeredCount: t.registeredCount,
      prizePercentages,
      players: t.players.map(p => ({
        userId: p.userId,
        username: p.user.username,
        avatar: p.user.avatar ?? '🦁',
        status: p.status,
        currentChips: p.currentChips,
        finishPosition: p.finishPosition,
        prizeWon: p.prizeWon,
      })),
    };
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
