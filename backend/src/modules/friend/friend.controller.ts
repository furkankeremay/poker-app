import { Body, Controller, Delete, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { FriendService } from './friend.service';

interface AuthRequest { user: { id: string } }

@UseGuards(JwtAuthGuard)
@Controller('friends')
export class FriendController {
  constructor(private readonly friendService: FriendService) {}

  @Get('search')
  search(@Query('q') q: string, @Request() req: AuthRequest) {
    return this.friendService.searchUsers(q, req.user.id);
  }

  @Get()
  list(@Request() req: AuthRequest) {
    return this.friendService.getFriends(req.user.id);
  }

  @Get('pending/received')
  pendingReceived(@Request() req: AuthRequest) {
    return this.friendService.getPendingReceived(req.user.id);
  }

  @Get('pending/sent')
  pendingSent(@Request() req: AuthRequest) {
    return this.friendService.getPendingSent(req.user.id);
  }

  @Post('request')
  sendRequest(@Body('addresseeId') addresseeId: string, @Request() req: AuthRequest) {
    return this.friendService.sendRequest(req.user.id, addresseeId);
  }

  @Post(':friendshipId/accept')
  accept(@Param('friendshipId') friendshipId: string, @Request() req: AuthRequest) {
    return this.friendService.acceptRequest(req.user.id, friendshipId);
  }

  @Post(':friendshipId/decline')
  decline(@Param('friendshipId') friendshipId: string, @Request() req: AuthRequest) {
    return this.friendService.declineRequest(req.user.id, friendshipId);
  }

  @Delete(':friendId')
  remove(@Param('friendId') friendId: string, @Request() req: AuthRequest) {
    return this.friendService.removeFriend(req.user.id, friendId);
  }

  @Post('invite')
  invite(
    @Body('friendId') friendId: string,
    @Body('roomCode') roomCode: string,
    @Request() req: AuthRequest,
  ) {
    return this.friendService.inviteToTable(req.user.id, friendId, roomCode);
  }
}
