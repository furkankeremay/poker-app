import { BadRequestException, Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { UserService } from './user.service';

@Controller('user')
@UseGuards(JwtAuthGuard)
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('profile')
  getProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getProfile(user.userId);
  }

  @Get('stats')
  getStats(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getStats(user.userId);
  }

  @Get('achievements')
  getAchievements(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getAchievements(user.userId);
  }

  @Get('leaderboard')
  getLeaderboard() {
    return this.userService.getLeaderboard();
  }

  @Get('daily-bonus')
  checkDailyBonus(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.checkDailyBonus(user.userId);
  }

  @Post('daily-bonus')
  @HttpCode(HttpStatus.OK)
  claimDailyBonus(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.claimDailyBonus(user.userId);
  }

  @Get('referral')
  getReferralStats(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getReferralStats(user.userId);
  }

  @Get('hand/:id')
  getHandDetail(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.userService.getHandDetail(id, user.userId);
  }

  @Patch('username')
  updateUsername(
    @CurrentUser() user: AuthenticatedUser,
    @Body('username') username: string,
  ) {
    if (!username || typeof username !== 'string') throw new BadRequestException('Username required');
    return this.userService.updateUsername(user.userId, username.trim());
  }

  @Get('tournaments')
  getTournamentHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getTournamentHistory(user.userId);
  }

  @Post('buy-chips')
  @HttpCode(HttpStatus.OK)
  buyChips(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.buyChips(user.userId);
  }

  @Post('bonus-chips')
  @HttpCode(HttpStatus.OK)
  bonusChips(
    @CurrentUser() user: AuthenticatedUser,
    @Body('phrase') phrase: string,
  ) {
    return this.userService.bonusChips(user.userId, phrase ?? '');
  }

  @Get('balance-history')
  getBalanceHistory(@CurrentUser() user: AuthenticatedUser) {
    return this.userService.getBalanceHistory(user.userId);
  }

  @Get('social/player-of-day')
  getPlayerOfDay() {
    return this.userService.getPlayerOfDay();
  }

  @Get('social/big-hands')
  getBigHands() {
    return this.userService.getBigHands();
  }
}
