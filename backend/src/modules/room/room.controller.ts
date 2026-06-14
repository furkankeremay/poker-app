import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import type { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RoomService } from './room.service';
import { CreateRoomDto } from './dto/create-room.dto';
import { GameGateway } from '../gateway/game.gateway';

@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class RoomController {
  constructor(
    private readonly roomService: RoomService,
    private readonly gameGateway: GameGateway,
  ) {}

  @Get()
  listRooms(@CurrentUser() user: AuthenticatedUser) {
    return this.roomService.listRooms(user.userId);
  }

  @Get('my-tables')
  getMyTables(@CurrentUser() user: AuthenticatedUser) {
    return this.roomService.getMyTables(user.userId);
  }

  @Post('quick-seat')
  async quickSeat(@CurrentUser() user: AuthenticatedUser) {
    const { room, game, midGame } = await this.roomService.quickSeat(user.userId);

    if (game) {
      const players = game.gamePlayers.map((gp: {
        userId: string; seatNumber: number; chips: number;
        user: { id: string; username: string; avatar: string };
      }) => ({
        userId: gp.userId,
        username: gp.user.username,
        avatar: gp.user.avatar,
        seatNumber: gp.seatNumber,
        chips: gp.chips,
      }));
      const code = room.code.toUpperCase();
      await this.gameGateway.initializeHand(
        code,
        game.id,
        players,
        room.smallBlind,
        room.bigBlind,
        (room as { gameType?: string }).gameType ?? 'holdem',
        undefined, undefined, undefined, undefined, undefined,
        (room as { speed?: string }).speed ?? 'normal',
      );
    }

    return { ...room, midGame: midGame ?? false };
  }

  @Post('create')
  @UseGuards(AdminGuard)
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRoomDto) {
    return this.roomService.create(user.userId, dto);
  }

  @Post(':code/sit')
  async sit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body('buyIn') buyIn: number,
  ) {
    const { room, game, midGame } = await this.roomService.sit(
      user.userId,
      code.toUpperCase(),
      buyIn,
    );

    if (game) {
      const players = game.gamePlayers.map((gp: {
        userId: string;
        seatNumber: number;
        chips: number;
        user: { id: string; username: string; avatar: string };
      }) => ({
        userId: gp.userId,
        username: gp.user.username,
        avatar: gp.user.avatar,
        seatNumber: gp.seatNumber,
        chips: gp.chips,
      }));

      await this.gameGateway.initializeHand(
        code.toUpperCase(),
        game.id,
        players,
        room.smallBlind,
        room.bigBlind,
        (room as { gameType?: string }).gameType ?? 'holdem',
        undefined, undefined, undefined, undefined, undefined,
        (room as { speed?: string }).speed ?? 'normal',
      );
    }

    return { ...room, midGame: midGame ?? false };
  }

  @Post(':code/bb-choice')
  async bbChoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body('choice') choice: 'wait' | 'post',
  ) {
    const upperCode = code.toUpperCase();
    const playerInfo = await this.roomService.bbChoice(user.userId, upperCode, choice);
    await this.gameGateway.addMidGamePlayer(upperCode, playerInfo);
    return { success: true };
  }

  @Post(':code/add-bot')
  @UseGuards(AdminGuard)
  async addBot(@Param('code') code: string) {
    const { room, game, midGame, botInfo } = await this.roomService.addBot(code.toUpperCase());

    if (game) {
      const players = game.gamePlayers.map((gp: {
        userId: string;
        seatNumber: number;
        chips: number;
        user: { id: string; username: string; avatar: string };
      }) => ({
        userId: gp.userId,
        username: gp.user.username,
        avatar: gp.user.avatar,
        seatNumber: gp.seatNumber,
        chips: gp.chips,
      }));

      await this.gameGateway.initializeHand(
        code.toUpperCase(),
        game.id,
        players,
        room.smallBlind,
        room.bigBlind,
        (room as { gameType?: string }).gameType ?? 'holdem',
        undefined, undefined, undefined, undefined, undefined,
        (room as { speed?: string }).speed ?? 'normal',
      );
    } else if (midGame && botInfo) {
      await this.gameGateway.addMidGamePlayer(code.toUpperCase(), { ...botInfo, choice: 'post' });
    }

    return room;
  }

  @Patch(':code/sit-out')
  async setSitOut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
    @Body('sittingOut') sittingOut: boolean,
  ) {
    const upperCode = code.toUpperCase();
    const result = await this.roomService.setSitOut(user.userId, upperCode, sittingOut);
    this.gameGateway.server?.to(`room:${upperCode}`).emit('sit-out:changed', {
      userId: user.userId,
      isSittingOut: result.isSittingOut,
    });
    return result;
  }

  @Post(':code/leave')
  async leave(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    const upperCode = code.toUpperCase();
    const result = await this.roomService.leave(user.userId, upperCode);
    void this.gameGateway.handlePlayerLeave(upperCode, user.userId);
    this.gameGateway.server?.to(`room:${upperCode}`).emit('player-left', { userId: user.userId });
    // Notify next in waiting list that a seat is available
    const nextUserId = await this.roomService.notifyNextInWaitingList(upperCode);
    if (nextUserId) {
      this.gameGateway.server?.to(`user:${nextUserId}`).emit('waiting-list:seat-available', {
        roomCode: upperCode,
        expiresAt: Date.now() + 30000,
      });
    }
    // If no humans remain, clear all bots so the table doesn't run bot-only forever
    const hasHumans = await this.roomService.hasHumanPlayers(upperCode);
    if (!hasHumans) void this.gameGateway.clearBotOnlyTable(upperCode);
    return result;
  }

  @Delete(':roomId/kick-bot/:userId')
  async kickBot(
    @CurrentUser() user: AuthenticatedUser,
    @Param('roomId') roomId: string,
    @Param('userId') userId: string,
  ) {
    console.log(`[kick-bot] requester=${user.userId} room=${roomId} bot=${userId}`);
    const { roomCode } = await this.roomService.kickBot(user.userId, roomId, userId);
    const upperCode = roomCode.toUpperCase();
    void this.gameGateway.handlePlayerLeave(upperCode, userId);
    this.gameGateway.server?.to(`room:${upperCode}`).emit('player-left', { userId });
    // If no humans remain after kicking the bot, clear the whole table
    const hasHumans = await this.roomService.hasHumanPlayers(upperCode);
    if (!hasHumans) void this.gameGateway.clearBotOnlyTable(upperCode);
    return { success: true };
  }

  @Delete(':code')
  @UseGuards(AdminGuard)
  async deleteRoom(@Param('code') code: string) {
    const result = await this.roomService.deleteRoom(code.toUpperCase());
    this.gameGateway.server?.to(`room:${code.toUpperCase()}`).emit('room-deleted', {});
    return result;
  }

  @Post(':code/waiting-list')
  async joinWaitingList(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    return this.roomService.joinWaitingList(user.userId, code.toUpperCase());
  }

  @Delete(':code/waiting-list')
  async leaveWaitingList(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    return this.roomService.leaveWaitingList(user.userId, code.toUpperCase());
  }

  @Get(':code/waiting-list')
  async getWaitingList(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    return this.roomService.getWaitingListInfo(code.toUpperCase(), user.userId);
  }

  @Get(':code/player-stats')
  getPlayerStats(@Param('code') code: string) {
    return this.roomService.getPlayerStats(code.toUpperCase());
  }

  @Get(':code/hand-history')
  getHandHistory(@Param('code') code: string) {
    return this.roomService.getHandHistory(code.toUpperCase());
  }

  @Get(':code')
  getRoom(@Param('code') code: string) {
    return this.roomService.findByCode(code.toUpperCase());
  }
}
