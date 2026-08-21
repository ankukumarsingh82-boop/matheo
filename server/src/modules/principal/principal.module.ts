import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { StringValue } from 'ms';
import { PrincipalController } from './principal.controller';
import { PrincipalService } from './principal.service';
import { PrincipalGuard } from './guards/principal.guard';

@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('jwt.accessSecret'),
        signOptions: { expiresIn: config.getOrThrow<string>('jwt.accessTtl') as StringValue },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [PrincipalController],
  providers: [PrincipalService, PrincipalGuard],
})
export class PrincipalModule {}
