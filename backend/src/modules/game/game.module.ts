import { Module } from '@nestjs/common';
import { RedisStateService } from './redis-state.service';
import { BotService } from './bot.service';

@Module({
  providers: [RedisStateService, BotService],
  exports: [RedisStateService, BotService],
})
export class GameModule {}
