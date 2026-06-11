import { forwardRef, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { GameGateway } from './game.gateway';
import { AchievementService } from './achievement.service';
import { GameModule } from '../game/game.module';
import { TournamentModule } from '../tournament/tournament.module';
import { NotificationModule } from '../notification/notification.module';

@Module({
  imports: [
    GameModule,
    forwardRef(() => TournamentModule),
    NotificationModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET!,
        signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN ?? '7d') as import('ms').StringValue },
      }),
    }),
  ],
  providers: [GameGateway, AchievementService],
  exports: [GameGateway, AchievementService],
})
export class GatewayModule {}
