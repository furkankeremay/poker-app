import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

export const AVATARS = [
  '🦁', '🐯', '🦊', '🐺', '🦝', '🐻',
  '🦈', '🐲', '👽', '🤖', '💀', '🎭',
];

const USER_SELECT = {
  id: true,
  username: true,
  email: true,
  chipBalance: true,
  avatar: true,
  isAdmin: true,
} as const;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private generateReferralCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });
    if (existing) {
      throw new ConflictException('Email or username already in use');
    }

    // Resolve referrer if a refCode was supplied
    let referrer: { id: string } | null = null;
    if (dto.refCode) {
      referrer = await this.prisma.user.findUnique({
        where: { referralCode: dto.refCode.toUpperCase() },
        select: { id: true },
      });
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];

    // Generate a unique referral code for the new user
    let referralCode: string;
    for (;;) {
      referralCode = this.generateReferralCode();
      const clash = await this.prisma.user.findUnique({ where: { referralCode } });
      if (!clash) break;
    }

    const bonusChips = referrer ? 500 : 0;

    const user = await this.prisma.user.create({
      data: {
        username: dto.username,
        email: dto.email,
        passwordHash,
        avatar,
        referralCode,
        referredBy: referrer?.id ?? null,
        chipBalance: 10000 + bonusChips,
      },
      select: USER_SELECT,
    });

    // Credit referrer bonus
    if (referrer) {
      await this.prisma.user.update({
        where: { id: referrer.id },
        data: { chipBalance: { increment: 500 } },
      });
    }

    const accessToken = this.jwt.sign({
      sub: user.id,
      username: user.username,
      email: user.email,
      isAdmin: user.isAdmin,
    });

    return { accessToken, user };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, username: true, email: true, passwordHash: true, chipBalance: true, avatar: true, isAdmin: true },
    });
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const accessToken = this.jwt.sign({
      sub: user.id,
      username: user.username,
      email: user.email,
      isAdmin: user.isAdmin,
    });

    return {
      accessToken,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        chipBalance: user.chipBalance,
        avatar: user.avatar,
        isAdmin: user.isAdmin,
      },
    };
  }

  async updateProfile(userId: string, avatar: string) {
    const isEmoji = AVATARS.includes(avatar);
    // Accept base64 PNG/JPEG/WebP data URLs up to ~300KB base64 (~220KB raw)
    const isCustomImage = /^data:image\/(png|jpeg|webp);base64,/.test(avatar) && avatar.length <= 400_000;
    if (!isEmoji && !isCustomImage) {
      throw new ConflictException('Invalid avatar');
    }
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { avatar },
      select: USER_SELECT,
    });
    return user;
  }
}
