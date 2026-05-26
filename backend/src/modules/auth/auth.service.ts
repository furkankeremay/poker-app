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

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: dto.username }] },
    });
    if (existing) {
      throw new ConflictException('Email or username already in use');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];

    const user = await this.prisma.user.create({
      data: { username: dto.username, email: dto.email, passwordHash, avatar },
      select: USER_SELECT,
    });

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
    if (!AVATARS.includes(avatar)) {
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
