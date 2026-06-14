import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats() {
    const [userCount, roomCount, activeTournaments, chipAgg, handCount] = await Promise.all([
      this.prisma.user.count({ where: { username: { not: { startsWith: 'Bot_' } } } }),
      this.prisma.room.count({ where: { status: 'PLAYING' } }),
      this.prisma.tournament.count({ where: { status: { in: ['registering', 'running'] } } }),
      this.prisma.user.aggregate({ _sum: { chipBalance: true } }),
      this.prisma.handHistory.count(),
    ]);
    return {
      userCount,
      activeRooms: roomCount,
      activeTournaments,
      totalChipsInCirculation: chipAgg._sum.chipBalance ?? 0,
      handsDealt: handCount,
    };
  }

  async getUsers(search?: string, page = 1, limit = 20) {
    const where = search
      ? { OR: [{ username: { contains: search } }, { email: { contains: search } }] }
      : {};
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          username: true,
          email: true,
          avatar: true,
          chipBalance: true,
          isAdmin: true,
          createdAt: true,
          lastDailyBonus: true,
          playerStats: { select: { handsPlayed: true, winCount: true } },
          _count: { select: { achievements: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      users: users.map(u => ({
        id: u.id,
        username: u.username,
        email: u.email,
        avatar: u.avatar,
        chipBalance: u.chipBalance,
        isAdmin: u.isAdmin,
        createdAt: u.createdAt.toISOString(),
        lastActive: u.lastDailyBonus?.toISOString() ?? null,
        handsPlayed: u.playerStats?.handsPlayed ?? 0,
        winCount: u.playerStats?.winCount ?? 0,
        achievementCount: u._count.achievements,
        isBot: u.username.startsWith('Bot_'),
      })),
      total,
      page,
      pages: Math.ceil(total / limit),
    };
  }

  async adjustChips(userId: string, delta: number, adminId: string) {
    if (delta === 0) throw new BadRequestException('Delta cannot be zero');
    if (Math.abs(delta) > 10_000_000) throw new BadRequestException('Delta too large');
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: delta } },
      select: { username: true, chipBalance: true },
    });
    console.log(`[admin] ${adminId} adjusted chips for ${updated.username} by ${delta} → ${updated.chipBalance}`);
    return { username: updated.username, chipBalance: updated.chipBalance };
  }

  async toggleAdmin(userId: string, adminId: string) {
    if (userId === adminId) throw new BadRequestException('Cannot modify your own admin status');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { isAdmin: true, username: true } });
    if (!user) throw new NotFoundException('User not found');
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { isAdmin: !user.isAdmin },
      select: { isAdmin: true, username: true },
    });
    console.log(`[admin] ${adminId} toggled admin for ${updated.username} → ${updated.isAdmin}`);
    return { username: updated.username, isAdmin: updated.isAdmin };
  }

  async getRooms() {
    const rooms = await this.prisma.room.findMany({
      where: { status: { in: ['WAITING', 'PLAYING'] } },
      include: {
        host: { select: { username: true } },
        roomPlayers: {
          select: {
            user: { select: { id: true, username: true, avatar: true } },
            chips: true,
            seatNumber: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rooms.map(r => ({
      id: r.id,
      code: r.code,
      name: r.name,
      status: r.status,
      host: r.host.username,
      playerCount: r.roomPlayers.length,
      maxPlayers: r.maxPlayers,
      smallBlind: r.smallBlind,
      bigBlind: r.bigBlind,
      gameType: r.gameType,
      players: r.roomPlayers.map(p => ({
        userId: p.user.id,
        username: p.user.username,
        avatar: p.user.avatar,
        chips: p.chips,
        seat: p.seatNumber,
      })),
    }));
  }

  async closeRoom(code: string) {
    const room = await this.prisma.room.findUnique({
      where: { code },
      include: { roomPlayers: { select: { userId: true, chips: true } } },
    });
    if (!room) throw new NotFoundException('Room not found');

    // Return chips to all players
    await this.prisma.$transaction([
      ...room.roomPlayers.map(p =>
        this.prisma.user.update({
          where: { id: p.userId },
          data: { chipBalance: { increment: p.chips } },
        }),
      ),
      this.prisma.roomPlayer.deleteMany({ where: { roomId: room.id } }),
      this.prisma.room.update({ where: { id: room.id }, data: { status: 'WAITING' } }),
    ]);
    return { success: true };
  }

  async getTournaments() {
    const ts = await this.prisma.tournament.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        players: { select: { userId: true, status: true, prizeWon: true }, take: 5 },
      },
    });
    return ts.map(t => ({
      id: t.id,
      name: t.name,
      status: t.status,
      buyIn: t.buyIn,
      prizePool: t.prizePool,
      registeredCount: t.registeredCount,
      maxPlayers: t.maxPlayers,
      startTime: t.startTime.toISOString(),
      gameType: t.gameType,
      tournamentType: t.tournamentType,
      roomCode: t.roomCode,
    }));
  }

  async cancelTournament(tournamentId: string) {
    const t = await this.prisma.tournament.findUnique({
      where: { id: tournamentId },
      include: { players: { select: { userId: true } } },
    });
    if (!t) throw new NotFoundException('Tournament not found');
    if (t.status === 'finished') throw new BadRequestException('Tournament already finished');

    // Refund buy-ins
    await this.prisma.$transaction([
      ...t.players.map(p =>
        this.prisma.user.update({
          where: { id: p.userId },
          data: { chipBalance: { increment: t.buyIn } },
        }),
      ),
      this.prisma.tournament.update({
        where: { id: tournamentId },
        data: { status: 'finished' },
      }),
    ]);
    return { success: true, refunded: t.players.length };
  }

  async getActivityLog() {
    const hands = await this.prisma.handHistory.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: {
        id: true,
        handNumber: true,
        roomCode: true,
        pot: true,
        winnerNames: true,
        createdAt: true,
      },
    });
    return hands.map(h => ({
      id: h.id,
      handNumber: h.handNumber,
      roomCode: h.roomCode,
      pot: h.pot,
      winnerNames: JSON.parse(h.winnerNames) as string[],
      createdAt: h.createdAt.toISOString(),
    }));
  }
}
