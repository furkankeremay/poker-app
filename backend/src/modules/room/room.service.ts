import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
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
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateRoomDto) {
    const code = await this.generateUniqueCode();
    return this.prisma.room.create({
      data: {
        code,
        name: dto.name,
        hostId: userId,
        smallBlind: dto.smallBlind,
        bigBlind: dto.bigBlind,
        maxPlayers: dto.maxPlayers,
        roomPlayers: {
          create: { userId, seatNumber: 1, chips: 1000 },
        },
      },
      include: ROOM_INCLUDE,
    });
  }

  async join(userId: string, code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.status !== 'WAITING') throw new BadRequestException('Game already in progress');

    const alreadyIn = room.roomPlayers.some((p) => p.userId === userId);
    if (!alreadyIn) {
      if (room.roomPlayers.length >= room.maxPlayers) {
        throw new BadRequestException('Room is full');
      }
      const seatNumber = this.nextAvailableSeat(room.roomPlayers.map((p) => p.seatNumber));
      await this.prisma.roomPlayer.create({
        data: { roomId: room.id, userId, seatNumber, chips: 1000 },
      });
    }

    return this.findByCode(code);
  }

  async findByCode(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: ROOM_INCLUDE,
    });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  async startGame(userId: string, code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.hostId !== userId) throw new ForbiddenException('Only the host can start the game');
    if (room.status !== 'WAITING') throw new BadRequestException('Game already started');
    if (room.roomPlayers.length < 1) throw new BadRequestException('Need at least 1 player');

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

  async addBot(hostId: string, code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: true },
    });
    if (!room) throw new NotFoundException('Room not found');
    if (room.hostId !== hostId) throw new ForbiddenException('Only the host can add bots');
    if (room.status !== 'WAITING') throw new BadRequestException('Cannot add bots after game started');
    if (room.roomPlayers.length >= room.maxPlayers) throw new BadRequestException('Room is full');

    const tag = Date.now().toString(36).toUpperCase().slice(-5);
    const username = `Bot_${tag}`;
    const email = `${username.toLowerCase()}@poker-bot.local`;
    const passwordHash = await bcrypt.hash(`bot-${tag}`, 4);

    const botUser = await this.prisma.user.create({
      data: { username, email, passwordHash, chipBalance: 0 },
    });

    const seatNumber = this.nextAvailableSeat(room.roomPlayers.map(p => p.seatNumber));
    await this.prisma.roomPlayer.create({
      data: { roomId: room.id, userId: botUser.id, seatNumber, chips: 1000 },
    });

    return this.findByCode(code);
  }

  async listRooms() {
    const rooms = await this.prisma.room.findMany({
      where: { status: { in: ['WAITING', 'PLAYING'] } },
      orderBy: { createdAt: 'desc' },
      include: {
        host: { select: { username: true } },
        roomPlayers: { select: { userId: true } },
      },
    });
    return rooms.map(r => ({
      id: r.id,
      code: r.code,
      name: r.name,
      status: r.status,
      smallBlind: r.smallBlind,
      bigBlind: r.bigBlind,
      maxPlayers: r.maxPlayers,
      playerCount: r.roomPlayers.length,
      hostUsername: r.host.username,
    }));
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

  private nextAvailableSeat(taken: number[]): number {
    const takenSet = new Set(taken);
    for (let i = 1; i <= 9; i++) {
      if (!takenSet.has(i)) return i;
    }
    throw new BadRequestException('No seats available');
  }
}
