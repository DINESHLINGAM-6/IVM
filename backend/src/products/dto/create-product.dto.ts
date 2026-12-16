import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateProductDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'SKU is required' })
  @MinLength(2, { message: 'SKU must be at least 2 characters' })
  @MaxLength(50, { message: 'SKU cannot exceed 50 characters' })
  sku: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Product name is required' })
  @MinLength(2, { message: 'Product name must be at least 2 characters' })
  @MaxLength(140, { message: 'Product name cannot exceed 140 characters' })
  name: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(2000, { message: 'Description cannot exceed 2000 characters' })
  description?: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Price must be a valid number with up to 2 decimal places' })
  @Min(0, { message: 'Price must be 0 or greater' })
  price: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Initial quantity must be a whole integer' })
  @Min(0, { message: 'Initial quantity cannot be negative' })
  quantity?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Low stock threshold must be a whole integer' })
  @Min(0, { message: 'Low stock threshold cannot be negative' })
  lowStockThreshold?: number;

  @IsUUID('all', { message: 'categoryId must be a valid UUID' })
  categoryId: string;
}
