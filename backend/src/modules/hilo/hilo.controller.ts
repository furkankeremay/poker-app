import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, Min } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { HiloService } from './hilo.service';

class StartDto {
  @IsInt()
  @Min(1)
  bet!: number;
}

class GuessDto {
  @IsIn(['higher', 'lower', 'same'])
  direction!: 'higher' | 'lower' | 'same';
}

@Controller('games/hilo')
@UseGuards(JwtAuthGuard)
export class HiloController {
  constructor(private readonly hiloService: HiloService) {}

  @Get('status')
  status(@CurrentUser() user: AuthenticatedUser) {
    return this.hiloService.getStatus(user.userId);
  }

  @Post('start')
  start(@CurrentUser() user: AuthenticatedUser, @Body() dto: StartDto) {
    return this.hiloService.start(user.userId, dto.bet);
  }

  @Post('guess')
  guess(@CurrentUser() user: AuthenticatedUser, @Body() dto: GuessDto) {
    return this.hiloService.guess(user.userId, dto.direction);
  }

  @Post('collect')
  collect(@CurrentUser() user: AuthenticatedUser) {
    return this.hiloService.collect(user.userId);
  }
}
