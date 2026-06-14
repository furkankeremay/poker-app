import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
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
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.tournamentService.list(user.userId);
  }

  @Get('results')
  getGlobalResults() {
    return this.tournamentService.getGlobalResults();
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

  @Delete(':id/register')
  unregister(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tournamentService.unregister(id, user.userId);
  }

  @Post(':id/rebuy')
  rebuy(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tournamentService.rebuy(id, user.userId);
  }

  @Post(':id/addon')
  addon(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tournamentService.addon(id, user.userId);
  }

  @Get(':id/bracket')
  getBracket(@Param('id') id: string) {
    return this.tournamentService.getBracket(id);
  }
}
