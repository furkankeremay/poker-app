import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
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
    @Body('seatNumber') seatNumber?: number,
  ) {
    const { room, game, midGame } = await this.roomService.sit(
      user.userId,
      code.toUpperCase(),
      buyIn,
      seatNumber,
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

  @Get('hand/:handId')
  getHandById(@Param('handId') handId: string) {
    return this.roomService.getHandById(handId);
  }

  @Get('hand/:handId/pokerstars-export')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async exportPokerStars(
    @Param('handId') handId: string,
    @Res() res: Response,
  ) {
    const h = await this.roomService.getHandById(handId);
    const date = new Date(h.createdAt);
    const dateStr = date.toISOString().replace('T', ' ').slice(0, 19);

    const SUIT_MAP: Record<string, string> = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
    const rankSuitFromCard = (card: string) => {
      const rank = card.slice(0, -1);
      const suitChar = card.slice(-1);
      return rank + (SUIT_MAP[suitChar] ?? suitChar);
    };

    const streets: Record<string, string> = {
      PREFLOP: 'HOLE CARDS',
      FLOP: 'FLOP',
      TURN: 'TURN',
      RIVER: 'RIVER',
    };

    const community = h.communityCards.map(rankSuitFromCard);
    const flop = community.slice(0, 3);
    const turn = community[3];
    const river = community[4];

    const actionsByStreet: Record<string, typeof h.actions> = {};
    for (const a of h.actions) {
      if (!actionsByStreet[a.street]) actionsByStreet[a.street] = [];
      actionsByStreet[a.street].push(a);
    }

    const formatAction = (a: { username: string; action: string; amount: number }) => {
      const amt = a.amount ? ` ${a.amount}` : '';
      const verb = a.action === 'allin' ? 'raises' : a.action === 'raise' ? `raises to${amt}` : a.action;
      return `${a.username}: ${verb}${a.action === 'call' ? ` ${a.amount}` : a.action === 'allin' ? ` ${a.amount} and is all-in` : ''}`;
    };

    let txt = `PokerStars Hand #${h.handNumber}: Hold'em No Limit (${h.smallBlind}/${h.bigBlind}) - ${dateStr} UTC\n`;
    txt += `Table '91Poker ${h.roomCode}' ${h.players.length}-max\n`;
    for (const p of h.players) {
      txt += `Seat ${p.position + 1}: ${p.username}\n`;
    }
    txt += `*** HOLE CARDS ***\n`;
    for (const a of (actionsByStreet['PREFLOP'] ?? [])) txt += formatAction(a) + '\n';
    if (flop.length === 3) {
      txt += `*** FLOP *** [${flop.join(' ')}]\n`;
      for (const a of (actionsByStreet['FLOP'] ?? [])) txt += formatAction(a) + '\n';
    }
    if (turn) {
      txt += `*** TURN *** [${flop.join(' ')}] [${turn}]\n`;
      for (const a of (actionsByStreet['TURN'] ?? [])) txt += formatAction(a) + '\n';
    }
    if (river) {
      txt += `*** RIVER *** [${flop.join(' ')} ${turn}] [${river}]\n`;
      for (const a of (actionsByStreet['RIVER'] ?? [])) txt += formatAction(a) + '\n';
    }
    txt += `*** SHOW DOWN ***\n`;
    for (const p of h.players) {
      txt += `${p.username}: shows [${p.holeCards.map(rankSuitFromCard).join(' ')}]\n`;
    }
    txt += `*** SUMMARY ***\n`;
    txt += `Total pot ${h.pot}\n`;
    txt += `Board [${community.join(' ')}]\n`;
    for (const p of h.players) {
      const sign = p.chipDelta >= 0 ? '+' : '';
      txt += `Seat ${p.position + 1}: ${p.username} (${sign}${p.chipDelta})\n`;
    }

    res.set('Content-Disposition', `attachment; filename="hand-${h.handNumber}.txt"`);
    res.send(txt);
  }

  @Get(':code')
  getRoom(@Param('code') code: string) {
    return this.roomService.findByCode(code.toUpperCase());
  }
}
