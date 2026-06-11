import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateRoomDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  name: string;

  @IsInt()
  @Min(1)
  @Max(500)
  @Type(() => Number)
  smallBlind: number;

  @IsInt()
  @Min(2)
  @Max(1000)
  @Type(() => Number)
  bigBlind: number;

  @IsInt()
  @Min(2)
  @Max(9)
  @Type(() => Number)
  maxPlayers: number;

  @IsOptional()
  @IsString()
  @IsIn(['holdem', 'omaha'])
  gameType?: string;

  @IsOptional()
  @IsString()
  @IsIn(['normal', 'fast', 'turbo'])
  speed?: string;
}
