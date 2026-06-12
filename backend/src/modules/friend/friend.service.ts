import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';

@Injectable()
export class FriendService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationService: NotificationService,
  ) {}

  async searchUsers(query: string, requesterId: string) {
    if (!query || query.trim().length < 2) return [];
    const users = await this.prisma.user.findMany({
      where: {
        username: { contains: query.trim(), mode: 'insensitive' },
        id: { not: requesterId },
      },
      select: { id: true, username: true, avatar: true },
      take: 10,
    });
    return users;
  }

  async sendRequest(requesterId: string, addresseeId: string) {
    if (requesterId === addresseeId) throw new BadRequestException('Kendinize istek gönderemezsiniz');
    const addressee = await this.prisma.user.findUnique({ where: { id: addresseeId }, select: { id: true, username: true } });
    if (!addressee) throw new NotFoundException('Kullanıcı bulunamadı');

    const existing = await this.prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId, addresseeId },
          { requesterId: addresseeId, addresseeId: requesterId },
        ],
      },
    });
    if (existing) {
      if (existing.status === 'ACCEPTED') throw new BadRequestException('Zaten arkadaşsınız');
      throw new BadRequestException('İstek zaten gönderildi');
    }

    const friendship = await this.prisma.friendship.create({
      data: { requesterId, addresseeId, status: 'PENDING' },
    });

    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, select: { username: true, avatar: true } });
    await this.notificationService.create(
      addresseeId,
      'friend_request',
      `${requester?.avatar ?? '👤'} ${requester?.username ?? 'Birisi'} sana arkadaşlık isteği gönderdi`,
    );

    return { id: friendship.id };
  }

  async acceptRequest(addresseeId: string, friendshipId: string) {
    const friendship = await this.prisma.friendship.findUnique({ where: { id: friendshipId } });
    if (!friendship || friendship.addresseeId !== addresseeId) throw new NotFoundException('İstek bulunamadı');
    if (friendship.status !== 'PENDING') throw new BadRequestException('İstek zaten işlendi');

    await this.prisma.friendship.update({ where: { id: friendshipId }, data: { status: 'ACCEPTED' } });

    const addressee = await this.prisma.user.findUnique({ where: { id: addresseeId }, select: { username: true, avatar: true } });
    await this.notificationService.create(
      friendship.requesterId,
      'friend_accepted',
      `${addressee?.avatar ?? '👤'} ${addressee?.username ?? 'Birisi'} arkadaşlık isteğini kabul etti`,
    );

    return { ok: true };
  }

  async declineRequest(addresseeId: string, friendshipId: string) {
    const friendship = await this.prisma.friendship.findUnique({ where: { id: friendshipId } });
    if (!friendship || friendship.addresseeId !== addresseeId) throw new NotFoundException('İstek bulunamadı');
    await this.prisma.friendship.delete({ where: { id: friendshipId } });
    return { ok: true };
  }

  async removeFriend(userId: string, friendId: string) {
    const friendship = await this.prisma.friendship.findFirst({
      where: {
        OR: [
          { requesterId: userId, addresseeId: friendId },
          { requesterId: friendId, addresseeId: userId },
        ],
        status: 'ACCEPTED',
      },
    });
    if (!friendship) throw new NotFoundException('Arkadaşlık bulunamadı');
    await this.prisma.friendship.delete({ where: { id: friendship.id } });
    return { ok: true };
  }

  async getFriends(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: userId, status: 'ACCEPTED' },
          { addresseeId: userId, status: 'ACCEPTED' },
        ],
      },
      include: {
        requester: { select: { id: true, username: true, avatar: true } },
        addressee: { select: { id: true, username: true, avatar: true } },
      },
    });
    return rows.map(r => {
      const friend = r.requesterId === userId ? r.addressee : r.requester;
      return { friendshipId: r.id, ...friend };
    });
  }

  async getPendingReceived(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { addresseeId: userId, status: 'PENDING' },
      include: { requester: { select: { id: true, username: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(r => ({ friendshipId: r.id, ...r.requester }));
  }

  async getPendingSent(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { requesterId: userId, status: 'PENDING' },
      include: { addressee: { select: { id: true, username: true, avatar: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(r => ({ friendshipId: r.id, ...r.addressee }));
  }

  async inviteToTable(userId: string, friendId: string, roomCode: string) {
    const inviter = await this.prisma.user.findUnique({ where: { id: userId }, select: { username: true, avatar: true } });
    await this.notificationService.create(
      friendId,
      'table_invite',
      `${inviter?.avatar ?? '👤'} ${inviter?.username ?? 'Birisi'} seni ${roomCode} masasına davet etti`,
    );
    return { ok: true };
  }
}
