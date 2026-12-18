import { Global, Module, forwardRef } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { CacheController } from './cache.controller';
import { RedisService } from './redis.service';

@Global()
@Module({
  imports: [forwardRef(() => ProductsModule)],
  controllers: [CacheController],
  providers: [RedisService],
  exports: [RedisService],
})
export class RedisModule {}
