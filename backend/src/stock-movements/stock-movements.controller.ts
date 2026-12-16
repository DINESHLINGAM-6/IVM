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
  findAll(@Query() query: QueryMovementsDto): Promise<PaginatedMovements> {
    return this.stockMovementsService.findAll(query);
  }

  @Post('products/:id/stock-adjustments')
  @HttpCode(HttpStatus.CREATED)
  adjustStock(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdjustStockDto,
  ): Promise<StockAdjustmentResult> {
    return this.stockMovementsService.adjustStock(id, dto);
  }
}
