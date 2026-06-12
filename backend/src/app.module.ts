import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { RoomModule } from './modules/room/room.module';
import { UserModule } from './modules/user/user.module';
import { TournamentModule } from './modules/tournament/tournament.module';
import { HiloModule } from './modules/hilo/hilo.module';
import { BlackjackModule } from './modules/blackjack/blackjack.module';
import { RouletteModule } from './modules/roulette/roulette.module';
import { SpinGoModule } from './modules/spin-go/spin-go.module';
import { AdminModule } from './modules/admin/admin.module';
import { NotificationModule } from './modules/notification/notification.module';
import { FriendModule } from './modules/friend/friend.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    RoomModule,
    UserModule,
    TournamentModule,
    HiloModule,
    BlackjackModule,
    RouletteModule,
    SpinGoModule,
    AdminModule,
    NotificationModule,
    FriendModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
