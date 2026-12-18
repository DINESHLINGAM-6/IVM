import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Category } from '../categories/category.entity';
import { NumericTransformer } from '../common/transformers/numeric.transformer';
import { StockMovement } from '../stock-movements/stock-movement.entity';

@Entity({ name: 'products' })
@Index('idx_products_category_quantity', ['categoryId', 'quantity'])
@Check('"price" >= 0')
@Check('"quantity" >= 0')
@Check('"low_stock_threshold" >= 0')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  sku: string;

  @Index('idx_products_name')
  @Column({ type: 'varchar', length: 140 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: NumericTransformer,
  })
  price: number;

  @Index('idx_products_quantity')
  @Column({ type: 'integer', default: 0 })
  quantity: number;

  @Column({ name: 'low_stock_threshold', type: 'integer', default: 10 })
  lowStockThreshold: number;

  @Index('idx_products_category_id')
  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @ManyToOne(() => Category, (category) => category.products, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'category_id' })
  category: Category;

  @OneToMany(() => StockMovement, (movement) => movement.product)
  stockMovements: StockMovement[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Index('idx_products_updated_at')
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
