import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';

@Injectable()
export class AppService {
  constructor(private readonly prisma: PrismaService) {}

  getHello(): string {
    return 'Hello World!';
  }

  async getPublicStats() {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [activePlayers, handsToday, totalUsers, totalHands] = await Promise.all([
      this.prisma.roomPlayer.count(),
      this.prisma.handHistory.count({ where: { createdAt: { gte: todayStart } } }),
      this.prisma.user.count({ where: { username: { not: { startsWith: 'Bot_' } } } }),
      this.prisma.handHistory.count(),
    ]);

    return { activePlayers, handsToday, totalUsers, totalHands };
  }
}
