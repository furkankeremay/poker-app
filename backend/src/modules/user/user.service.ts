import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async getStats(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, chipBalance: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const handsPlayed = await this.prisma.gamePlayer.count({ where: { userId } });

    return { username: user.username, chipBalance: user.chipBalance, handsPlayed };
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
}
