import { Module } from '@nestjs/common';
import { GameModule } from '../game/game.module';
import { BlackjackService } from './blackjack.service';
import { BlackjackController } from './blackjack.controller';

@Module({
  imports: [GameModule],
  controllers: [BlackjackController],
  providers: [BlackjackService],
})
export class BlackjackModule {}
