import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GameGateway } from '../gateway/game.gateway';
import { BLIND_LEVELS } from '../tournament/tournament.service';

export const SPIN_GO_BUY_INS = [50, 100, 250, 500] as const;
export const SPIN_GO_STARTING_CHIPS = 500;
export const SPIN_GO_PLAYERS = 3;
const SPIN_GO_BLIND_DURATION_MS = 3 * 60 * 1000;

const MULTIPLIER_TABLE = [
  { value: 2,   weight: 50 },
  { value: 5,   weight: 30 },
  { value: 10,  weight: 15 },
  { value: 100, weight: 5  },
];

const SPIN_GO_BLIND_LEVELS = [
  { small: 10,  big: 20  },
  { small: 20,  big: 40  },
  { small: 50,  big: 100 },
  { small: 100, big: 200 },
  { small: 200, big: 400 },
];

function rollMultiplier(): number {
  const total = MULTIPLIER_TABLE.reduce((s, m) => s + m.weight, 0);
  let roll = Math.random() * total;
  for (const m of MULTIPLIER_TABLE) {
    roll -= m.weight;
    if (roll < 0) return m.value;
  }
  return MULTIPLIER_TABLE[0].value;
}

function generateCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

@Injectable()
export class SpinGoService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => GameGateway))
    private readonly gateway: GameGateway,
  ) {}

  async getLobby() {
    const games = await this.prisma.spinGoGame.findMany({
      where: { status: 'WAITING' },
      include: { players: { select: { userId: true } } },
      orderBy: { createdAt: 'asc' },
    });

    return SPIN_GO_BUY_INS.map(buyIn => {
      const game = games.find(g => g.buyIn === buyIn && g.players.length < SPIN_GO_PLAYERS);
      return {
        buyIn,
        playerCount: game ? game.players.length : 0,
        spinGoId: game?.id ?? null,
      };
    });
  }

  async join(userId: string, buyIn: number) {
    if (!(SPIN_GO_BUY_INS as readonly number[]).includes(buyIn)) {
      throw new BadRequestException('Geçersiz buy-in miktarı');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı');
    if (user.chipBalance < buyIn) throw new BadRequestException('Yetersiz çip bakiyesi');

    // Check if user is already waiting in any spin-go
    const existing = await this.prisma.spinGoPlayer.findFirst({
      where: { userId, spinGo: { status: 'WAITING' } },
      include: { spinGo: true },
    });
    if (existing) throw new BadRequestException('Zaten bir Spin & Go bekliyorsunuz');

    // Find or create a WAITING game for this buy-in
    let game = await this.prisma.spinGoGame.findFirst({
      where: { status: 'WAITING', buyIn },
      include: { players: true },
      orderBy: { createdAt: 'asc' },
    });

    if (!game || game.players.length >= SPIN_GO_PLAYERS) {
      game = await this.prisma.spinGoGame.create({
        data: { buyIn },
        include: { players: true },
      });
    }

    // Deduct buy-in and add player
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: buyIn } },
      }),
      this.prisma.spinGoPlayer.create({
        data: { spinGoId: game.id, userId },
      }),
    ]);

    const updatedGame = await this.prisma.spinGoGame.findUniqueOrThrow({
      where: { id: game.id },
      include: { players: { include: { user: { select: { id: true, username: true, avatar: true } } } } },
    });

    if (updatedGame.players.length >= SPIN_GO_PLAYERS) {
      // All 3 players — start the sequence
      void this.startSequence(updatedGame.id);
    }

    return { spinGoId: game.id, playerCount: updatedGame.players.length, status: updatedGame.status };
  }

  async leave(userId: string, spinGoId: string) {
    const game = await this.prisma.spinGoGame.findUnique({
      where: { id: spinGoId },
      include: { players: true },
    });
    if (!game) throw new NotFoundException('Oyun bulunamadı');
    if (game.status !== 'WAITING') throw new BadRequestException('Oyun başladıktan sonra çıkamazsınız');

    const player = game.players.find(p => p.userId === userId);
    if (!player) throw new BadRequestException('Bu oyunda değilsiniz');

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { increment: game.buyIn } },
      }),
      this.prisma.spinGoPlayer.delete({ where: { id: player.id } }),
    ]);

    return { success: true };
  }

  private async startSequence(spinGoId: string): Promise<void> {
    const game = await this.prisma.spinGoGame.findUniqueOrThrow({
      where: { id: spinGoId },
      include: { players: { include: { user: { select: { id: true, username: true, avatar: true } } } } },
    });

    const multiplier = rollMultiplier();
    const prizePool = game.buyIn * SPIN_GO_PLAYERS * multiplier;

    await this.prisma.spinGoGame.update({
      where: { id: spinGoId },
      data: { status: 'STARTING', multiplier, prizePool },
    });

    // Notify all 3 players about the multiplier reveal
    for (const p of game.players) {
      this.gateway.server?.to(`user:${p.userId}`).emit('spin-go:starting', {
        spinGoId,
        multiplier,
        prizePool,
        buyIn: game.buyIn,
      });
    }

    // After 6 seconds (reveal animation), launch the actual game
    setTimeout(() => void this.launchGame(spinGoId), 6000);
  }

  private async launchGame(spinGoId: string): Promise<void> {
    const game = await this.prisma.spinGoGame.findUniqueOrThrow({
      where: { id: spinGoId },
      include: { players: { include: { user: { select: { id: true, username: true, avatar: true } } } } },
    });
    if (game.status !== 'STARTING') return;

    // Generate unique room code
    let code = generateCode();
    while (await this.prisma.room.findUnique({ where: { code } })) {
      code = generateCode();
    }

    const hostId = game.players[0].userId;
    const now = new Date();

    const room = await this.prisma.room.create({
      data: {
        code,
        name: `Spin & Go ${game.buyIn} - ${game.multiplier}x`,
        hostId,
        smallBlind: SPIN_GO_BLIND_LEVELS[0].small,
        bigBlind: SPIN_GO_BLIND_LEVELS[0].big,
        maxPlayers: SPIN_GO_PLAYERS,
        status: 'PLAYING',
        gameType: 'holdem',
      },
    });

    for (let i = 0; i < game.players.length; i++) {
      await this.prisma.roomPlayer.create({
        data: {
          roomId: room.id,
          userId: game.players[i].userId,
          seatNumber: i + 1,
          chips: SPIN_GO_STARTING_CHIPS,
        },
      });
    }

    // Create a tournament record for prize tracking
    const tournament = await this.prisma.tournament.create({
      data: {
        name: `Spin & Go ${game.buyIn}`,
        gameType: 'holdem',
        status: 'running',
        buyIn: game.buyIn,
        startingChips: SPIN_GO_STARTING_CHIPS,
        maxPlayers: SPIN_GO_PLAYERS,
        minPlayers: SPIN_GO_PLAYERS,
        registeredCount: SPIN_GO_PLAYERS,
        startTime: now,
        prizePool: game.prizePool,
        roomCode: code,
        blindStartTime: now,
        players: {
          create: game.players.map(p => ({
            userId: p.userId,
            status: 'active',
            currentChips: SPIN_GO_STARTING_CHIPS,
          })),
        },
      },
    });

    const gameRecord = await this.prisma.game.create({
      data: {
        roomId: room.id,
        gamePlayers: {
          create: game.players.map((p, i) => ({
            userId: p.userId,
            seatNumber: i + 1,
            chips: SPIN_GO_STARTING_CHIPS,
          })),
        },
      },
      include: { gamePlayers: true },
    });

    await this.prisma.spinGoGame.update({
      where: { id: spinGoId },
      data: { status: 'PLAYING', roomCode: code },
    });

    const players = game.players.map((p, i) => ({
      userId: p.userId,
      username: p.user.username,
      avatar: p.user.avatar ?? '🦁',
      seatNumber: i + 1,
      chips: SPIN_GO_STARTING_CHIPS,
    }));

    await this.gateway.initializeHand(
      code,
      gameRecord.id,
      players,
      SPIN_GO_BLIND_LEVELS[0].small,
      SPIN_GO_BLIND_LEVELS[0].big,
      'holdem',
      tournament.id,
      now.getTime(),
      true,
      game.multiplier ?? 1,
      game.prizePool,
    );

    // Notify players to navigate to the room
    for (const p of game.players) {
      this.gateway.server?.to(`user:${p.userId}`).emit('spin-go:room-ready', {
        spinGoId,
        roomCode: code,
      });
    }
  }

  async getStatus(spinGoId: string) {
    const game = await this.prisma.spinGoGame.findUnique({
      where: { id: spinGoId },
      include: { players: { select: { userId: true } } },
    });
    if (!game) throw new NotFoundException('Oyun bulunamadı');
    return {
      id: game.id,
      status: game.status,
      buyIn: game.buyIn,
      multiplier: game.multiplier,
      prizePool: game.prizePool,
      roomCode: game.roomCode,
      playerCount: game.players.length,
    };
  }
}
