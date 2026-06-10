import { Module } from '@nestjs/common';
import { HiloController } from './hilo.controller';
import { HiloService } from './hilo.service';
import { GameModule } from '../game/game.module';

@Module({
  imports: [GameModule],
  controllers: [HiloController],
  providers: [HiloService],
})
export class HiloModule {}
