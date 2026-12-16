import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import { StockMovementType } from '../stock-movement.entity';

export class QueryMovementsDto {
  @IsOptional()
  @IsUUID('all', { message: 'productId must be a valid UUID' })
  productId?: string;

  @IsOptional()
  @IsEnum(StockMovementType, {
    message: 'type must be one of IN, OUT, or ADJUSTMENT',
  })
  type?: StockMovementType;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 25;
}
