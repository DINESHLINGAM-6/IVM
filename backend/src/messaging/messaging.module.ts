import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeadLetterEvent } from './dead-letter-event.entity';
import { EventsController } from './events.controller';
import { OutboxEvent } from './outbox-event.entity';
import { OutboxRelayService } from './outbox-relay.service';
import { ProcessedEvent } from './processed-event.entity';
import { RabbitMqService } from './rabbitmq.service';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([OutboxEvent, ProcessedEvent, DeadLetterEvent])],
  controllers: [EventsController],
  providers: [RabbitMqService, OutboxRelayService],
  exports: [RabbitMqService, OutboxRelayService],
})
export class MessagingModule {}
