import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DomainEvent } from './event-contracts';

export enum DeadLetterStatus {
  DEAD = 'DEAD',
  REQUEUED = 'REQUEUED',
  RESOLVED = 'RESOLVED',
}

@Entity({ name: 'dead_letter_events' })
@Index('idx_dead_letter_events_status', ['status', 'failedAt'])
@Check('"retry_count" >= 0')
export class DeadLetterEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId: string;

  @Column({ name: 'queue_name', type: 'varchar', length: 120 })
  queueName: string;

  @Column({ name: 'consumer_name', type: 'varchar', length: 80 })
  consumerName: string;

  @Column({ name: 'event_type', type: 'varchar', length: 80 })
  eventType: string;

  @Column({ name: 'routing_key', type: 'varchar', length: 100 })
  routingKey: string;

  @Column({ type: 'jsonb' })
  payload: DomainEvent;

  @Column({ name: 'error_message', type: 'text' })
  errorMessage: string;

  @Column({ name: 'retry_count', type: 'integer', default: 0 })
  retryCount: number;

  @Column({ type: 'varchar', length: 20, default: DeadLetterStatus.DEAD })
  status: DeadLetterStatus;

  @CreateDateColumn({ name: 'failed_at', type: 'timestamptz' })
  failedAt: Date;

  @Column({ name: 'requeued_at', type: 'timestamptz', nullable: true })
  requeuedAt: Date | null;
}
