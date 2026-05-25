import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { GameGateway } from './game.gateway';
import { GameModule } from '../game/game.module';

@Module({
  imports: [
    GameModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET!,
        signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN ?? '7d') as import('ms').StringValue },
      }),
    }),
  ],
  providers: [GameGateway],
  exports: [GameGateway],
})
export class GatewayModule {}
