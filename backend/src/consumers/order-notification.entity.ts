import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Order } from '../orders/order.entity';

export enum NotificationType {
  ORDER_CONFIRMATION = 'ORDER_CONFIRMATION',
  ORDER_FAILED_ALERT = 'ORDER_FAILED_ALERT',
}

export enum NotificationRecordStatus {
  SENT = 'SENT',
  FAILED = 'FAILED',
}

@Entity({ name: 'order_notifications' })
@Unique('uq_order_notifications_order_type', ['orderId', 'notificationType'])
@Check('"attempt_count" > 0')
export class OrderNotification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_order_notifications_order_id')
  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order: Order;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId: string;

  @Column({ name: 'recipient_email', type: 'varchar', length: 180 })
  recipientEmail: string;

  @Column({ name: 'recipient_name', type: 'varchar', length: 120 })
  recipientName: string;

  @Column({ name: 'notification_type', type: 'varchar', length: 50 })
  notificationType: NotificationType;

  @Column({ type: 'varchar', length: 200 })
  subject: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', length: 20, default: NotificationRecordStatus.SENT })
  status: NotificationRecordStatus;

  @Column({ name: 'attempt_count', type: 'integer', default: 1 })
  attemptCount: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
