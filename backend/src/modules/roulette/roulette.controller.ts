import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsArray } from 'class-validator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { RouletteService, RouletteBet } from './roulette.service';

class SpinDto {
  @IsArray()
  bets!: RouletteBet[];
}

@Controller('games/roulette')
@UseGuards(JwtAuthGuard)
export class RouletteController {
  constructor(private readonly roulette: RouletteService) {}

  @Post('spin')
  spin(@CurrentUser() u: AuthenticatedUser, @Body() dto: SpinDto) {
    return this.roulette.spin(u.userId, dto.bets);
  }
}
