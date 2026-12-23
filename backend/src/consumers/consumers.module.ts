import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConsumersController } from './consumers.controller';
import { InventoryEventConsumer } from './inventory-event.consumer';
import { NotificationEventConsumer } from './notification-event.consumer';
import { OrderNotification } from './order-notification.entity';

@Module({
  imports: [TypeOrmModule.forFeature([OrderNotification])],
  controllers: [ConsumersController],
  providers: [InventoryEventConsumer, NotificationEventConsumer],
  exports: [InventoryEventConsumer, NotificationEventConsumer],
})
export class ConsumersModule {}
