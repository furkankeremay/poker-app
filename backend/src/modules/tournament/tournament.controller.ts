import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { TournamentService } from './tournament.service';
import { CreateTournamentDto } from './dto/create-tournament.dto';

@Controller('tournaments')
@UseGuards(JwtAuthGuard)
export class TournamentController {
  constructor(private readonly tournamentService: TournamentService) {}

  @Get()
  list() {
    return this.tournamentService.list();
  }

  @Post()
  @UseGuards(AdminGuard)
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateTournamentDto) {
    return this.tournamentService.create(user.userId, dto);
  }

  @Post(':id/register')
  register(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tournamentService.register(id, user.userId);
  }
}
