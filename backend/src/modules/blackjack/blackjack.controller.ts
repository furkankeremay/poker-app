import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsInt, Min } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { BlackjackService } from './blackjack.service';

class StartDto {
  @IsInt() @Min(1) bet!: number;
}

@Controller('games/blackjack')
@UseGuards(JwtAuthGuard)
export class BlackjackController {
  constructor(private readonly bj: BlackjackService) {}

  @Get('status')
  status(@CurrentUser() u: AuthenticatedUser) { return this.bj.getStatus(u.userId); }

  @Post('start')
  start(@CurrentUser() u: AuthenticatedUser, @Body() dto: StartDto) { return this.bj.start(u.userId, dto.bet); }

  @Post('hit')
  hit(@CurrentUser() u: AuthenticatedUser) { return this.bj.hit(u.userId); }

  @Post('stand')
  stand(@CurrentUser() u: AuthenticatedUser) { return this.bj.stand(u.userId); }

  @Post('double')
  double(@CurrentUser() u: AuthenticatedUser) { return this.bj.double(u.userId); }
}
