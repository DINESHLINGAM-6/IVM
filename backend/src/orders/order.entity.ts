import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { NumericTransformer } from '../common/transformers/numeric.transformer';
import { OrderItem } from './order-item.entity';

export enum OrderStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  INSUFFICIENT_STOCK = 'INSUFFICIENT_STOCK',
  CANCELLED = 'CANCELLED',
}

export enum OrderInventoryStatus {
  PENDING = 'PENDING',
  RESERVED = 'RESERVED',
  FAILED = 'FAILED',
}

export enum OrderNotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}

@Entity({ name: 'orders' })
@Check('"total_amount" >= 0')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_number', type: 'varchar', length: 40, unique: true })
  orderNumber: string;

  @Column({ name: 'customer_name', type: 'varchar', length: 120 })
  customerName: string;

  @Index('idx_orders_customer_email')
  @Column({ name: 'customer_email', type: 'varchar', length: 180 })
  customerEmail: string;

  @Index('idx_orders_status')
  @Column({ type: 'varchar', length: 30, default: OrderStatus.PENDING })
  status: OrderStatus;

  @Column({
    name: 'inventory_status',
    type: 'varchar',
    length: 30,
    default: OrderInventoryStatus.PENDING,
  })
  inventoryStatus: OrderInventoryStatus;

  @Column({
    name: 'notification_status',
    type: 'varchar',
    length: 30,
    default: OrderNotificationStatus.PENDING,
  })
  notificationStatus: OrderNotificationStatus;

  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: NumericTransformer,
  })
  totalAmount: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  notes: string | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 255, nullable: true })
  failureReason: string | null;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: ['insert'] })
  items: OrderItem[];

  @Index('idx_orders_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
