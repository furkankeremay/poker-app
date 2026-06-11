import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, chipBalance: true, playerStats: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const ps = user.playerStats;
    return {
      username: user.username,
      chipBalance: user.chipBalance,
      handsPlayed: ps?.handsPlayed ?? 0,
      vpip: ps && ps.handsPlayed > 0 ? Math.round((ps.vpipCount / ps.handsPlayed) * 100) : 0,
      pfr: ps && ps.handsPlayed > 0 ? Math.round((ps.pfrCount / ps.handsPlayed) * 100) : 0,
      winRate: ps && ps.handsPlayed > 0 ? Math.round((ps.winCount / ps.handsPlayed) * 100) : 0,
      totalWon: ps?.totalWon ?? 0,
      totalLost: ps?.totalLost ?? 0,
      biggestPot: ps?.biggestPot ?? 0,
    };
  }

  async buyChips(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chipBalance: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.chipBalance >= 500) throw new BadRequestException('You have enough chips');

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: 1000 } },
      select: { chipBalance: true },
    });
    return { chipBalance: updated.chipBalance };
  }

  async bonusChips(userId: string, phrase: string) {
    const SECRET = 'furkanın taşşaklarını yalıyayım';
    if (phrase.trim().toLowerCase() !== SECRET) {
      throw new BadRequestException('WRONG_PHRASE');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { chipBalance: true, lastBonusClaim: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    if (user.lastBonusClaim) {
      const lastMidnight = new Date(now);
      lastMidnight.setHours(0, 0, 0, 0);
      if (user.lastBonusClaim >= lastMidnight) {
        throw new BadRequestException('ALREADY_CLAIMED');
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { chipBalance: { increment: 1000 }, lastBonusClaim: now },
      select: { chipBalance: true },
    });
    return { chipBalance: updated.chipBalance };
  }
}
