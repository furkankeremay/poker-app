import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { UserService } from './user.service';

@Controller('user')
@UseGuards(JwtAuthGuard)
export class UserController {
  constructor(private readonly userService: UserService) {}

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
}
