import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class QueryProductsDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsUUID('all', { message: 'categoryId must be a valid UUID' })
  categoryId?: string;

  @IsOptional()
  @IsIn(['all', 'in_stock', 'low_stock', 'out_of_stock'])
  stockStatus?: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock' = 'all';

  @IsOptional()
  @IsIn(['name', 'sku', 'price', 'quantity', 'updatedAt', 'createdAt'])
  sortBy?: 'name' | 'sku' | 'price' | 'quantity' | 'updatedAt' | 'createdAt' = 'updatedAt';

  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortOrder?: 'ASC' | 'DESC' = 'DESC';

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
  limit?: number = 20;
}
