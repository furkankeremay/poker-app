import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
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
  listRooms() {
    return this.roomService.listRooms();
  }

  @Post('create')
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateRoomDto) {
    return this.roomService.create(user.userId, dto);
  }

  @Post('join/:code')
  join(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    return this.roomService.join(user.userId, code.toUpperCase());
  }

  @Get(':code')
  getRoom(@Param('code') code: string) {
    return this.roomService.findByCode(code.toUpperCase());
  }

  @Post(':code/add-bot')
  addBot(@CurrentUser() user: AuthenticatedUser, @Param('code') code: string) {
    return this.roomService.addBot(user.userId, code.toUpperCase());
  }

  @Patch(':code/start')
  async startGame(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: string,
  ) {
    const { room, game } = await this.roomService.startGame(user.userId, code.toUpperCase());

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
    );

    return room;
  }
}
