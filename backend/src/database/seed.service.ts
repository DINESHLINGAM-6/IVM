import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Category } from '../categories/category.entity';
import { Product } from '../products/product.entity';
import {
  StockMovement,
  StockMovementType,
} from '../stock-movements/stock-movement.entity';

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const autoSeed =
      this.configService.get<string>('AUTO_SEED', 'true').toLowerCase() === 'true';

    if (!autoSeed) {
      return;
    }

    try {
      const existingCount = await this.dataSource.getRepository(Category).count();
      if (existingCount > 0) {
        return;
      }

      this.logger.log('Empty database detected. Seeding initial IVM starter data...');
      await this.seedStarterData();
    } catch (error) {
      this.logger.warn(
        `Skipping startup seed because PostgreSQL is unavailable: ${(error as Error).message}`,
      );
    }
  }

  async seedStarterData(): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const categoriesInput = [
        {
          name: 'Workstations & Laptops',
          description: 'Developer laptops, desktop workstations, and mobile compute units',
          color: '#6366f1',
        },
        {
          name: 'Peripherals & Input',
          description: 'Mechanical keyboards, ergonomic mice, webcams, and headsets',
          color: '#0ea5e9',
        },
        {
          name: 'Displays & Docks',
          description: '4K monitors, Thunderbolt docks, and display arms',
          color: '#10b981',
        },
        {
          name: 'Networking Hardware',
          description: 'Managed switches, Wi-Fi 7 access points, and SFP+ transceivers',
          color: '#f59e0b',
        },
        {
          name: 'Storage & Backup',
          description: 'NVMe SSDs, NAS arrays, and external archival drives',
          color: '#ec4899',
        },
      ];

      const categories = await queryRunner.manager.save(
        Category,
        categoriesInput.map((c) => queryRunner.manager.create(Category, c)),
      );
      const catByName = new Map(categories.map((c) => [c.name, c]));

      const productsInput = [
        {
          sku: 'WS-MBP-16M4',
          name: 'ProBook 16" Workstation (32GB / 1TB)',
          description: 'High-memory engineering laptop with 16-inch Liquid Retina XDR display.',
          price: 2499.0,
          quantity: 18,
          lowStockThreshold: 6,
          categoryName: 'Workstations & Laptops',
        },
        {
          sku: 'WS-THINK-X1',
          name: 'ThinkStation Carbon Gen 12',
          description: 'Ultralight Linux-certified developer laptop, 32GB LPDDR5x.',
          price: 1849.5,
          quantity: 5,
          lowStockThreshold: 8,
          categoryName: 'Workstations & Laptops',
        },
        {
          sku: 'PER-KEY-K8P',
          name: 'Keychron K8 Pro Wireless Mechanical',
          description: 'Hot-swappable QMK/VIA tactile brown switch keyboard.',
          price: 119.0,
          quantity: 42,
          lowStockThreshold: 12,
          categoryName: 'Peripherals & Input',
        },
        {
          sku: 'PER-MXM-3S',
          name: 'Precision Master 3S Wireless Mouse',
          description: '8000 DPI silent darkfield sensor mouse with MagSpeed scroll.',
          price: 99.99,
          quantity: 7,
          lowStockThreshold: 10,
          categoryName: 'Peripherals & Input',
        },
        {
          sku: 'DSP-ULTRA-32',
          name: 'UltraSharp 32" 4K USB-C Hub Monitor',
          description: 'IPS Black panel with 90W power delivery and integrated KVM switch.',
          price: 879.0,
          quantity: 14,
          lowStockThreshold: 5,
          categoryName: 'Displays & Docks',
        },
        {
          sku: 'DSP-TB4-DOCK',
          name: 'Thunderbolt 4 Pro Dual-4K Dock',
          description: '12-port desktop dock with 2.5GbE Ethernet and 96W host charging.',
          price: 289.0,
          quantity: 0,
          lowStockThreshold: 5,
          categoryName: 'Displays & Docks',
        },
        {
          sku: 'NET-SW24-POE',
          name: '24-Port Managed PoE+ Gigabit Switch',
          description: 'Layer 2/3 rackmount switch with dual 10G SFP+ uplinks.',
          price: 549.0,
          quantity: 9,
          lowStockThreshold: 4,
          categoryName: 'Networking Hardware',
        },
        {
          sku: 'NET-AP7-PRO',
          name: 'Tri-Band Wi-Fi 7 Enterprise AP',
          description: 'Ceiling-mounted 6GHz access point supporting 2.5GbE PoE.',
          price: 219.0,
          quantity: 3,
          lowStockThreshold: 6,
          categoryName: 'Networking Hardware',
        },
        {
          sku: 'STR-NVME-2TB',
          name: 'PCIe Gen4 NVMe M.2 SSD 2TB',
          description: 'High-endurance 7300 MB/s read workstation NVMe drive.',
          price: 164.0,
          quantity: 31,
          lowStockThreshold: 10,
          categoryName: 'Storage & Backup',
        },
        {
          sku: 'STR-NAS-4BAY',
          name: '4-Bay 10GbE Rack/Desktop NAS Chassis',
          description: 'Diskless RAID storage appliance for automated backups.',
          price: 629.0,
          quantity: 4,
          lowStockThreshold: 4,
          categoryName: 'Storage & Backup',
        },
      ];

      for (const item of productsInput) {
        const category = catByName.get(item.categoryName);
        if (!category) continue;

        const savedProduct = await queryRunner.manager.save(
          Product,
          queryRunner.manager.create(Product, {
            sku: item.sku,
            name: item.name,
            description: item.description,
            price: item.price,
            quantity: item.quantity,
            lowStockThreshold: item.lowStockThreshold,
            categoryId: category.id,
          }),
        );

        const openingQty = item.quantity > 0 ? item.quantity + 4 : 6;
        await queryRunner.manager.save(
          StockMovement,
          queryRunner.manager.create(StockMovement, {
            productId: savedProduct.id,
            type: StockMovementType.IN,
            quantityChange: openingQty,
            previousQuantity: 0,
            newQuantity: openingQty,
            reason: 'Initial warehouse intake',
            referenceCode: `PO-2026-${savedProduct.sku.slice(0, 4)}`,
          }),
        );

        const issuedQty = openingQty - item.quantity;
        if (issuedQty > 0) {
          await queryRunner.manager.save(
            StockMovement,
            queryRunner.manager.create(StockMovement, {
              productId: savedProduct.id,
              type: StockMovementType.OUT,
              quantityChange: -issuedQty,
              previousQuantity: openingQty,
              newQuantity: item.quantity,
              reason:
                item.quantity === 0
                  ? 'Full batch allocated to Engineering Onboarding'
                  : 'Fulfilled internal hardware requisitions',
              referenceCode: `REQ-${savedProduct.sku.slice(-4)}`,
            }),
          );
        }
      }

      await queryRunner.commitTransaction();
      this.logger.log('Seeded 5 categories, 10 products, and 20 initial stock movements.');
    } catch (error) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      this.logger.error('Failed to seed starter data', error as Error);
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
