import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/category.entity';
import { OrderNotification } from '../consumers/order-notification.entity';
import { DeadLetterEvent } from '../messaging/dead-letter-event.entity';
import { OutboxEvent } from '../messaging/outbox-event.entity';
import { ProcessedEvent } from '../messaging/processed-event.entity';
import { OrderItem } from '../orders/order-item.entity';
import { Order } from '../orders/order.entity';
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
        entities: [
          Category,
          Product,
          StockMovement,
          Order,
          OrderItem,
          OutboxEvent,
          ProcessedEvent,
          DeadLetterEvent,
          OrderNotification,
        ],
        synchronize:
          config.get<string>('DB_SYNCHRONIZE', 'true').toLowerCase() === 'true',
        logging:
          config.get<string>('DB_LOGGING', 'false').toLowerCase() === 'true',
        extra: {
          max: Number(config.get<string>('DB_POOL_MAX', '20')),
          min: Number(config.get<string>('DB_POOL_MIN', '2')),
          idleTimeoutMillis: Number(
            config.get<string>('DB_POOL_IDLE_TIMEOUT_MS', '30000'),
          ),
          connectionTimeoutMillis: Number(
            config.get<string>('DB_POOL_CONNECTION_TIMEOUT_MS', '5000'),
          ),
          statement_timeout: Number(
            config.get<string>('DB_STATEMENT_TIMEOUT_MS', '10000'),
          ),
          application_name: 'ivm-backend',
        },
      }),
    }),
  ],
  providers: [SeedService],
})
export class DatabaseModule {}
