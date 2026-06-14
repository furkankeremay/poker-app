import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateTournamentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  name: string;

  @IsOptional()
  @IsString()
  @IsIn(['holdem', 'omaha'])
  gameType?: string;

  @IsOptional()
  @IsString()
  @IsIn(['normal', 'mystery_bounty', 'sit_and_go', 'knockout'])
  tournamentType?: string;

  @IsInt()
  @Min(0)
  @Type(() => Number)
  buyIn: number;

  @IsInt()
  @Min(100)
  @Max(100_000)
  @Type(() => Number)
  startingChips: number;

  @IsInt()
  @Min(2)
  @Max(9)
  @Type(() => Number)
  maxPlayers: number;

  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(9)
  @Type(() => Number)
  minPlayers?: number;

  @IsDateString()
  startTime: string;

  /** Minutes of late registration after startTime (0 = none) */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  @Type(() => Number)
  lateRegDuration?: number;

  @IsOptional()
  @IsBoolean()
  rebuyAllowed?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  @Type(() => Number)
  rebuyChips?: number;

  /** Max rebuys per player (0 = unlimited) */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  @Type(() => Number)
  rebuyCount?: number;

  /** Hand number after which rebuys close (0 = no deadline) */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  @Type(() => Number)
  rebuyDeadlineHand?: number;

  @IsOptional()
  @IsBoolean()
  addonAllowed?: boolean;

  /** Chips granted by add-on purchase */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000)
  @Type(() => Number)
  addonChips?: number;
}
