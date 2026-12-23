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
  Req,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { TracedRequest } from '../common/interceptors/request-trace.interceptor';
import { CreateOrderDto } from './dto/create-order.dto';
import { QueryOrdersDto } from './dto/query-orders.dto';
import { Order } from './order.entity';
import {
  CreateOrderResult,
  OrderDetailResponse,
  OrdersService,
  PaginatedOrders,
} from './orders.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findAll(@Query() query: QueryOrdersDto): Promise<PaginatedOrders> {
    return this.ordersService.findAll(query);
  }

  @Get(':id')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<OrderDetailResponse> {
    return this.ordersService.findOne(id);
  }

  @Post()
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() dto: CreateOrderDto,
    @Req() req: TracedRequest,
  ): Promise<CreateOrderResult> {
    return this.ordersService.create(dto, req.requestId);
  }

  @Post(':id/cancel')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id', new ParseUUIDPipe()) id: string): Promise<Order> {
    return this.ordersService.cancel(id);
  }
}
