import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { QueryMovementsDto } from './dto/query-movements.dto';
import {
  PaginatedMovements,
  StockAdjustmentResult,
  StockMovementsService,
} from './stock-movements.service';

@Controller()
export class StockMovementsController {
  constructor(private readonly stockMovementsService: StockMovementsService) {}

  @Get('stock-movements')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findAll(@Query() query: QueryMovementsDto): Promise<PaginatedMovements> {
    return this.stockMovementsService.findAll(query);
  }

  @Post('products/:id/stock-adjustments')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.CREATED)
  adjustStock(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdjustStockDto,
  ): Promise<StockAdjustmentResult> {
    return this.stockMovementsService.adjustStock(id, dto);
  }
}
