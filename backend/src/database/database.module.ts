import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/category.entity';
import { Product } from '../products/product.entity';
import { StockMovement } from '../stock-movements/stock-movement.entity';
import { SeedService } from './seed.service';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '5432')),
        username: config.get<string>('DB_USERNAME', 'postgres'),
        password: config.get<string>('DB_PASSWORD', 'postgres'),
        database: config.get<string>('DB_NAME', 'ivm_db'),
        entities: [Category, Product, StockMovement],
        synchronize:
          config.get<string>('DB_SYNCHRONIZE', 'true').toLowerCase() === 'true',
        logging:
          config.get<string>('DB_LOGGING', 'false').toLowerCase() === 'true',
      }),
    }),
  ],
  providers: [SeedService],
})
export class DatabaseModule {}
