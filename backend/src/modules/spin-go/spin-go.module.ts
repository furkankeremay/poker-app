import { forwardRef, Module } from '@nestjs/common';
import { SpinGoService } from './spin-go.service';
import { SpinGoController } from './spin-go.controller';
import { PrismaModule } from '../../prisma/prisma.module';
import { GatewayModule } from '../gateway/gateway.module';

@Module({
  imports: [PrismaModule, forwardRef(() => GatewayModule)],
  controllers: [SpinGoController],
  providers: [SpinGoService],
  exports: [SpinGoService],
})
export class SpinGoModule {}
