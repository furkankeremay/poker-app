import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

export class CreateTournamentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name: string;

  @IsOptional()
  @IsString()
  @IsIn(['holdem', 'omaha'])
  gameType?: string;

  @IsInt()
  @Min(0)
  @Type(() => Number)
  buyIn: number;

  @IsInt()
  @Min(100)
  @Max(100000)
  @Type(() => Number)
  startingChips: number;

  @IsInt()
  @Min(2)
  @Max(9)
  @Type(() => Number)
  maxPlayers: number;

  @IsDateString()
  startTime: string;
}
