import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, type: string, message: string) {
    return this.prisma.appNotification.create({
      data: { userId, type, message },
      select: { id: true, type: true, message: true, read: true, createdAt: true },
    });
  }

  async getForUser(userId: string) {
    const rows = await this.prisma.appNotification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, type: true, message: true, read: true, createdAt: true },
    });
    return rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async markAllRead(userId: string) {
    await this.prisma.appNotification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });
    return { success: true };
  }

  async getUnreadCount(userId: string) {
    return this.prisma.appNotification.count({ where: { userId, read: false } });
  }
}
