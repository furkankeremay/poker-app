import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisStateService } from '../game/redis-state.service';
import { CreateRoomDto } from './dto/create-room.dto';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const ROOM_INCLUDE = {
  host: { select: { id: true, username: true } },
  roomPlayers: {
    orderBy: { seatNumber: 'asc' as const },
    include: {
      user: { select: { id: true, username: true, chipBalance: true, avatar: true } },
    },
  },
} as const;

@Injectable()
export class RoomService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisState: RedisStateService,
  ) {}

  async create(userId: string, dto: CreateRoomDto) {
    const code = await this.generateUniqueCode();
    const room = await this.prisma.room.create({
      data: {
        code,
        name: dto.name,
        hostId: userId,
        smallBlind: dto.smallBlind,
        bigBlind: dto.bigBlind,
        maxPlayers: dto.maxPlayers,
        gameType: dto.gameType ?? 'holdem',
        speed: dto.speed ?? 'normal',
      },
      include: ROOM_INCLUDE,
    });
    void this.invalidateRoomsCache();
    return room;
  }

  async sit(userId: string, code: string, buyIn: number, preferredSeat?: number) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');

    const already = room.roomPlayers.find(p => p.userId === userId);
    if (already) throw new BadRequestException('Already seated');

    if (room.roomPlayers.length >= room.maxPlayers) {
      throw new BadRequestException('Room is full');
    }

    const minBuyIn = room.bigBlind * 20;
    const maxBuyIn = room.bigBlind * 100;
    if (buyIn < minBuyIn || buyIn > maxBuyIn) {
      throw new BadRequestException(
        `Buy-in must be between ${minBuyIn} and ${maxBuyIn} chips (20x–100x BB)`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.chipBalance < buyIn) {
      throw new BadRequestException('Insufficient chip balance');
    }

    const takenSeats = room.roomPlayers.map(p => p.seatNumber);
    let seatNumber: number;
    if (preferredSeat !== undefined) {
      if (takenSeats.includes(preferredSeat)) throw new BadRequestException('Seat already taken');
      if (preferredSeat < 1 || preferredSeat > 9) throw new BadRequestException('Invalid seat number');
      seatNumber = preferredSeat;
    } else {
      seatNumber = this.nextAvailableSeat(takenSeats);
    }
    const midGame = room.status === 'PLAYING';

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { decrement: buyIn } },
      }),
      this.prisma.roomPlayer.create({
        data: {
          roomId: room.id,
          userId,
          seatNumber,
          chips: buyIn,
          // Sit out until player chooses BB option (mid-game) or game starts (waiting)
          isSittingOut: midGame,
        },
      }),
    ]);

    void this.invalidateRoomsCache();

    if (midGame) {
      return { room: await this.findByCode(code), game: null, midGame: true };
    }

    const newPlayerCount = room.roomPlayers.length + 1;
    if (newPlayerCount >= 2) {
      return { ...(await this.autoStart(code)), midGame: false as const };
    }

    return { room: await this.findByCode(code), game: null, midGame: false as const };
  }

  async bbChoice(userId: string, code: string, choice: 'wait' | 'post') {
    const seat = await this.prisma.roomPlayer.findFirst({
      where: { userId, room: { code } },
      include: { user: { select: { username: true, avatar: true } } },
    });
    if (!seat) throw new BadRequestException('Not seated in this room');

    await this.prisma.roomPlayer.update({
      where: { id: seat.id },
      data: {
        isSittingOut:  choice === 'wait',
        waitingForBB:  choice === 'wait',
        pendingPostBB: choice === 'post',
      },
    });

    return {
      userId,
      seatNumber: seat.seatNumber,
      chips: seat.chips,
      username: seat.user.username,
      avatar: seat.user.avatar,
      choice,
    };
  }

  async leave(userId: string, code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');

    const seat = room.roomPlayers.find(p => p.userId === userId);
    if (!seat) throw new BadRequestException('Not seated in this room');

    // Use the live chip count from Redis game state when available so players
    // get back what they actually have at the table, not just their buy-in.
    const gameState = await this.redisState.getGameState(code).catch(() => null);
    const livePlayer = gameState?.players.find(p => p.userId === userId);
    const chipsToReturn = livePlayer?.chips ?? seat.chips;

    console.log(`[leave] ${userId} from ${code}: returning ${chipsToReturn} chips (liveRedis=${!!livePlayer})`);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { chipBalance: { increment: chipsToReturn } },
      }),
      this.prisma.roomPlayer.delete({ where: { id: seat.id } }),
    ]);

    void this.invalidateRoomsCache();
    return { success: true };
  }

  async deleteRoom(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');

    // Game has no cascade from Room, so delete games first (GamePlayers cascade).
    await this.prisma.game.deleteMany({ where: { roomId: room.id } });

    // Refund seated players' chips, then cascade-delete room + roomPlayers.
    await this.prisma.$transaction([
      ...room.roomPlayers.map(p =>
        this.prisma.user.update({
          where: { id: p.userId },
          data: { chipBalance: { increment: p.chips } },
        }),
      ),
      this.prisma.room.delete({ where: { code } }),
    ]);

    void this.invalidateRoomsCache();
    return { success: true };
  }

  async findByCode(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: ROOM_INCLUDE,
    });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  async startGame(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.status !== 'WAITING') throw new BadRequestException('Game already started');
    if (room.roomPlayers.length < 2) throw new BadRequestException('Need at least 2 players');

    const game = await this.prisma.game.create({
      data: {
        roomId: room.id,
        gamePlayers: {
          create: room.roomPlayers.map(rp => ({
            userId: rp.userId,
            seatNumber: rp.seatNumber,
            chips: rp.chips,
          })),
        },
      },
      include: {
        gamePlayers: {
          orderBy: { seatNumber: 'asc' },
          include: { user: { select: { id: true, username: true, avatar: true } } },
        },
      },
    });

    const updatedRoom = await this.prisma.room.update({
      where: { code },
      data: { status: 'PLAYING' },
      include: ROOM_INCLUDE,
    });

    return { room: updatedRoom, game };
  }

  async listRooms(userId?: string) {
    const CACHE_KEY = 'rooms:list:v1';
    const CACHE_TTL = 5;

    type CachedRoom = {
      id: string; code: string; name: string; status: string;
      gameType: string; speed: string; smallBlind: number; bigBlind: number;
      maxPlayers: number; playerCount: number; hostUsername: string;
      playerIds: string[]; waitingCount: number;
    };

    const cached = await this.redisState.getRaw(CACHE_KEY);
    if (cached) {
      const base = JSON.parse(cached) as CachedRoom[];
      return base.map(r => ({
        ...r,
        playerIds: undefined,
        isSeatedHere: userId ? r.playerIds.includes(userId) : false,
        waitingCount: r.waitingCount,
      }));
    }

    const rooms = await this.prisma.room.findMany({
      where: { status: { in: ['WAITING', 'PLAYING'] } },
      orderBy: [{ smallBlind: 'asc' }, { maxPlayers: 'asc' }],
      include: {
        host: { select: { username: true } },
        roomPlayers: { select: { userId: true } },
        waitingList: { select: { id: true } },
      },
    });
    const base: CachedRoom[] = rooms.map(r => ({
      id: r.id,
      code: r.code,
      name: r.name,
      status: r.status,
      gameType: r.gameType,
      speed: r.speed ?? 'normal',
      smallBlind: r.smallBlind,
      bigBlind: r.bigBlind,
      maxPlayers: r.maxPlayers,
      playerCount: r.roomPlayers.length,
      hostUsername: r.host.username,
      playerIds: r.roomPlayers.map(p => p.userId),
      waitingCount: r.waitingList.length,
    }));
    await this.redisState.setRaw(CACHE_KEY, JSON.stringify(base), CACHE_TTL);
    return base.map(r => ({
      ...r,
      playerIds: undefined,
      isSeatedHere: userId ? r.playerIds.includes(userId) : false,
    }));
  }

  async quickSeat(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { chipBalance: true } });
    if (!user) throw new NotFoundException('User not found');

    const existingSeat = await this.prisma.roomPlayer.findFirst({ where: { userId } });
    if (existingSeat) {
      const room = await this.prisma.room.findUnique({ where: { id: existingSeat.roomId }, select: { code: true } });
      if (room) throw new BadRequestException(`Zaten ${room.code} masasındasınız`);
    }

    const rooms = await this.prisma.room.findMany({
      where: { status: { in: ['WAITING', 'PLAYING'] } },
      include: { roomPlayers: { select: { userId: true } } },
      orderBy: [{ bigBlind: 'desc' }, { smallBlind: 'desc' }],
    });

    for (const room of rooms) {
      if (room.roomPlayers.length >= room.maxPlayers) continue;
      if (room.roomPlayers.some(p => p.userId === userId)) continue;
      const minBuyIn = room.bigBlind * 20;
      if (user.chipBalance < minBuyIn) continue;
      const buyIn = Math.min(room.bigBlind * 40, Math.min(room.bigBlind * 100, user.chipBalance));
      return await this.sit(userId, room.code, buyIn);
    }

    throw new BadRequestException('Uygun masa bulunamadı. Çip bakiyenizi artırın veya masa oluşturun.');
  }

  async kickBot(requestingUserId: string, roomId: string, botUserId: string): Promise<{ success: boolean; roomCode: string }> {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      select: { id: true, code: true },
    });
    if (!room) throw new NotFoundException('Room not found');

    // Any seated player may kick a bot
    const requesterSeat = await this.prisma.roomPlayer.findFirst({
      where: { roomId: room.id, userId: requestingUserId },
    });
    if (!requesterSeat) throw new ForbiddenException('You are not seated at this table');

    const seat = await this.prisma.roomPlayer.findFirst({
      where: { roomId: room.id, userId: botUserId },
      include: { user: { select: { username: true } } },
    });
    if (!seat) throw new BadRequestException('Player not seated in this room');
    if (!seat.user.username.startsWith('Bot_')) {
      throw new BadRequestException('Player is not a bot');
    }

    const gameState = await this.redisState.getGameState(room.code).catch(() => null);
    const livePlayer = gameState?.players.find(p => p.userId === botUserId);
    const chipsToReturn = livePlayer?.chips ?? seat.chips;

    console.log(`[kickBot] ${seat.user.username} from ${room.code}: returning ${chipsToReturn} chips (liveRedis=${!!livePlayer})`);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: botUserId },
        data: { chipBalance: { increment: chipsToReturn } },
      }),
      this.prisma.roomPlayer.delete({ where: { id: seat.id } }),
    ]);

    return { success: true, roomCode: room.code };
  }

  async hasHumanPlayers(roomCode: string): Promise<boolean> {
    const count = await this.prisma.roomPlayer.count({
      where: {
        room: { code: roomCode },
        user: { username: { not: { startsWith: 'Bot_' } } },
      },
    });
    return count > 0;
  }

  async setSitOut(userId: string, code: string, sittingOut: boolean) {
    const seat = await this.prisma.roomPlayer.findFirst({
      where: { userId, room: { code } },
    });
    if (!seat) throw new BadRequestException('Not seated in this room');

    const updated = await this.prisma.roomPlayer.update({
      where: { id: seat.id },
      data: {
        isSittingOut: sittingOut,
        // Preserve original start time so 10-min timer isn't reset on re-toggle
        sitOutStartTime: sittingOut ? (seat.sitOutStartTime ?? new Date()) : null,
      },
    });
    return { isSittingOut: updated.isSittingOut };
  }

  async addBot(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.roomPlayers.length >= room.maxPlayers) throw new BadRequestException('Room is full');

    const rnd = Math.random().toString(36).slice(2, 7);
    const botAvatars = ['🤖', '👾', '🎮', '🃏', '🎯', '🎲'];
    const passwordHash = await bcrypt.hash(`bot-${rnd}`, 4);
    const bot = await this.prisma.user.create({
      data: {
        username: `Bot_${rnd}`,
        email: `bot_${rnd}@system.local`,
        passwordHash,
        chipBalance: 0,
        avatar: botAvatars[Math.floor(Math.random() * botAvatars.length)],
      },
    });

    const buyIn = room.bigBlind * 40;
    const seatNumber = this.nextAvailableSeat(room.roomPlayers.map(p => p.seatNumber));

    // Mid-game: bot joins as pending and will post next hand
    if (room.status === 'PLAYING') {
      await this.prisma.roomPlayer.create({
        data: { roomId: room.id, userId: bot.id, seatNumber, chips: buyIn, pendingPostBB: true },
      });
      return {
        room: await this.findByCode(code),
        game: null,
        midGame: true as const,
        botInfo: { userId: bot.id, seatNumber, chips: buyIn, username: bot.username, avatar: bot.avatar },
      };
    }

    await this.prisma.roomPlayer.create({
      data: { roomId: room.id, userId: bot.id, seatNumber, chips: buyIn },
    });

    const newPlayerCount = room.roomPlayers.length + 1;
    if (newPlayerCount >= 2) {
      const started = await this.autoStart(code);
      return { ...started, midGame: false as const, botInfo: undefined };
    }

    return { room: await this.findByCode(code), game: null, midGame: false as const, botInfo: undefined };
  }

  private async invalidateRoomsCache(): Promise<void> {
    await this.redisState.deleteRaw('rooms:list:v1').catch(() => {});
  }

  private async autoStart(code: string) {
    return this.startGame(code);
  }

  private async generateUniqueCode(): Promise<string> {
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

  async getPlayerStats(roomCode: string) {
    const seats = await this.prisma.roomPlayer.findMany({
      where: { room: { code: roomCode } },
      include: {
        user: {
          select: { id: true, username: true, playerStats: true },
        },
      },
    });
    return seats.map(s => {
      const ps = s.user.playerStats;
      return {
        userId: s.user.id,
        username: s.user.username,
        handsPlayed: ps?.handsPlayed ?? 0,
        vpip: ps && ps.handsPlayed > 0 ? Math.round((ps.vpipCount / ps.handsPlayed) * 100) : 0,
        pfr: ps && ps.handsPlayed > 0 ? Math.round((ps.pfrCount / ps.handsPlayed) * 100) : 0,
        winRate: ps && ps.handsPlayed > 0 ? Math.round((ps.winCount / ps.handsPlayed) * 100) : 0,
        totalWon: ps?.totalWon ?? 0,
        biggestPot: ps?.biggestPot ?? 0,
      };
    });
  }

  async getHandHistory(roomCode: string) {
    const rows = await this.prisma.handHistory.findMany({
      where: { roomCode },
      orderBy: { handNumber: 'desc' },
      take: 20,
      include: {
        players: true,
        actions: { orderBy: { order: 'asc' } },
      },
    });
    return rows.map(h => ({
      id: h.id,
      handNumber: h.handNumber,
      pot: h.pot,
      smallBlind: h.smallBlind,
      bigBlind: h.bigBlind,
      winnerIds: JSON.parse(h.winnerIds) as string[],
      winnerNames: JSON.parse(h.winnerNames) as string[],
      communityCards: JSON.parse(h.communityCards) as string[],
      createdAt: h.createdAt.toISOString(),
      players: h.players.map(p => ({
        userId: p.userId,
        username: p.username,
        holeCards: JSON.parse(p.holeCards) as string[],
        chipDelta: p.chipDelta,
        position: p.position,
      })),
      actions: h.actions.map(a => ({
        street: a.street,
        username: a.username,
        action: a.action,
        amount: a.amount,
      })),
    }));
  }

  async getHandById(handId: string) {
    const h = await this.prisma.handHistory.findUnique({
      where: { id: handId },
      include: {
        players: true,
        actions: { orderBy: { order: 'asc' } },
      },
    });
    if (!h) throw new NotFoundException('Hand not found');
    return {
      id: h.id,
      roomCode: h.roomCode,
      handNumber: h.handNumber,
      pot: h.pot,
      smallBlind: h.smallBlind,
      bigBlind: h.bigBlind,
      winnerIds: JSON.parse(h.winnerIds) as string[],
      winnerNames: JSON.parse(h.winnerNames) as string[],
      communityCards: JSON.parse(h.communityCards) as string[],
      createdAt: h.createdAt.toISOString(),
      players: h.players.map(p => ({
        userId: p.userId,
        username: p.username,
        holeCards: JSON.parse(p.holeCards) as string[],
        chipDelta: p.chipDelta,
        position: p.position,
      })),
      actions: h.actions.map(a => ({
        street: a.street,
        username: a.username,
        action: a.action,
        amount: a.amount,
      })),
    };
  }

  async joinWaitingList(userId: string, code: string): Promise<{ position: number; total: number }> {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');

    const alreadySeated = room.roomPlayers.some(p => p.userId === userId);
    if (alreadySeated) throw new BadRequestException('Already seated at this table');

    const existing = await this.prisma.waitingList.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (existing) return { position: existing.position, total: await this.prisma.waitingList.count({ where: { roomId: room.id } }) };

    const total = await this.prisma.waitingList.count({ where: { roomId: room.id } });
    const entry = await this.prisma.waitingList.create({
      data: { roomId: room.id, userId, position: total + 1 },
    });
    return { position: entry.position, total: total + 1 };
  }

  async leaveWaitingList(userId: string, code: string): Promise<{ success: boolean }> {
    const room = await this.prisma.room.findUnique({ where: { code } });
    if (!room) throw new NotFoundException('Room not found');

    const entry = await this.prisma.waitingList.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (!entry) return { success: true };

    await this.prisma.waitingList.delete({ where: { id: entry.id } });

    // Re-number remaining entries
    const remaining = await this.prisma.waitingList.findMany({
      where: { roomId: room.id },
      orderBy: { position: 'asc' },
    });
    for (let i = 0; i < remaining.length; i++) {
      await this.prisma.waitingList.update({
        where: { id: remaining[i].id },
        data: { position: i + 1 },
      });
    }

    return { success: true };
  }

  async getWaitingListInfo(code: string, userId?: string) {
    const room = await this.prisma.room.findUnique({ where: { code } });
    if (!room) throw new NotFoundException('Room not found');

    const list = await this.prisma.waitingList.findMany({
      where: { roomId: room.id },
      orderBy: { position: 'asc' },
      include: { user: { select: { username: true, avatar: true } } },
    });

    const myPosition = userId ? (list.find(e => e.userId === userId)?.position ?? null) : null;

    return {
      total: list.length,
      myPosition,
      entries: list.map(e => ({ position: e.position, username: e.user.username, avatar: e.user.avatar })),
    };
  }

  async notifyNextInWaitingList(roomCode: string): Promise<string | null> {
    const room = await this.prisma.room.findUnique({ where: { code: roomCode } });
    if (!room) return null;

    const first = await this.prisma.waitingList.findFirst({
      where: { roomId: room.id },
      orderBy: { position: 'asc' },
    });
    if (!first) return null;

    return first.userId;
  }

  async getMyTables(userId: string) {
    const seats = await this.prisma.roomPlayer.findMany({
      where: { userId },
      include: { room: { select: { code: true, name: true, status: true, smallBlind: true, bigBlind: true, gameType: true } } },
    });
    return seats.map(s => ({
      code: s.room.code,
      name: s.room.name,
      status: s.room.status,
      smallBlind: s.room.smallBlind,
      bigBlind: s.room.bigBlind,
      gameType: s.room.gameType,
      chips: s.chips,
    }));
  }

  private nextAvailableSeat(taken: number[]): number {
    const takenSet = new Set(taken);
    for (let i = 1; i <= 9; i++) {
      if (!takenSet.has(i)) return i;
    }
    throw new BadRequestException('No seats available');
  }
}
