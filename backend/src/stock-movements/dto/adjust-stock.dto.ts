import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { StockMovementType } from '../stock-movement.entity';

export class AdjustStockDto {
  @IsEnum(StockMovementType, {
    message: 'type must be one of IN, OUT, or ADJUSTMENT',
  })
  type: StockMovementType;

  @Type(() => Number)
  @IsInt({ message: 'amount must be a whole integer' })
  @Min(0, { message: 'amount must be 0 or greater' })
  amount: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Reason is required for inventory audit compliance' })
  @MinLength(3, { message: 'Reason must be at least 3 characters' })
  @MaxLength(255, { message: 'Reason cannot exceed 255 characters' })
  reason: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(64, { message: 'Reference code cannot exceed 64 characters' })
  referenceCode?: string;
}
