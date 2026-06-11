import {
  Body, Controller, Delete, Get, Param, Patch, Query, UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }

  @Get('users')
  getUsers(
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.adminService.getUsers(search, page ? +page : 1, limit ? +limit : 20);
  }

  @Patch('users/:id/chips')
  adjustChips(
    @Param('id') id: string,
    @Body('delta') delta: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.adjustChips(id, delta, user.userId);
  }

  @Patch('users/:id/admin')
  toggleAdmin(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.adminService.toggleAdmin(id, user.userId);
  }

  @Get('rooms')
  getRooms() {
    return this.adminService.getRooms();
  }

  @Delete('rooms/:code')
  closeRoom(@Param('code') code: string) {
    return this.adminService.closeRoom(code);
  }

  @Get('tournaments')
  getTournaments() {
    return this.adminService.getTournaments();
  }

  @Delete('tournaments/:id')
  cancelTournament(@Param('id') id: string) {
    return this.adminService.cancelTournament(id);
  }

  @Get('logs')
  getActivityLog() {
    return this.adminService.getActivityLog();
  }
}
