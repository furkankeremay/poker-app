import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { SpinGoService } from './spin-go.service';

@Controller('spin-go')
@UseGuards(JwtAuthGuard)
export class SpinGoController {
  constructor(private readonly spinGoService: SpinGoService) {}

  @Get('lobby')
  getLobby() {
    return this.spinGoService.getLobby();
  }

  @Post('join')
  join(@CurrentUser() user: AuthenticatedUser, @Body() body: { buyIn: number }) {
    return this.spinGoService.join(user.userId, body.buyIn);
  }

  @Get('status/:id')
  getStatus(@Param('id') id: string) {
    return this.spinGoService.getStatus(id);
  }

  @Delete('leave/:id')
  leave(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.spinGoService.leave(user.userId, id);
  }
}
