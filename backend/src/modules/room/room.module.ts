import { Module } from '@nestjs/common';
import { RoomController } from './room.controller';
import { RoomService } from './room.service';
import { GatewayModule } from '../gateway/gateway.module';
import { GameModule } from '../game/game.module';

@Module({
  imports: [GatewayModule, GameModule],
  controllers: [RoomController],
  providers: [RoomService],
})
export class RoomModule {}
