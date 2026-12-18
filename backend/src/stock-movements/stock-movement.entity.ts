import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Product } from '../products/product.entity';

export enum StockMovementType {
  IN = 'IN',
  OUT = 'OUT',
  ADJUSTMENT = 'ADJUSTMENT',
}

@Entity({ name: 'stock_movements' })
@Index('idx_stock_movements_product_created', ['productId', 'createdAt'])
@Check('"quantity_change" <> 0')
@Check('"previous_quantity" >= 0')
@Check('"new_quantity" >= 0')
export class StockMovement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product, (product) => product.stockMovements, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'product_id' })
  product: Product;

  @Index('idx_stock_movements_type')
  @Column({ type: 'varchar', length: 20 })
  type: StockMovementType;

  @Column({ name: 'quantity_change', type: 'integer' })
  quantityChange: number;

  @Column({ name: 'previous_quantity', type: 'integer' })
  previousQuantity: number;

  @Column({ name: 'new_quantity', type: 'integer' })
  newQuantity: number;

  @Column({ type: 'varchar', length: 255 })
  reason: string;

  @Column({ name: 'reference_code', type: 'varchar', length: 64, nullable: true })
  referenceCode: string | null;

  @Index('idx_stock_movements_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
