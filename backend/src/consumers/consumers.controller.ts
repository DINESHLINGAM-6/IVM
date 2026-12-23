import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../auth/roles.enum';
import { NotificationEventConsumer } from './notification-event.consumer';
import { OrderNotification } from './order-notification.entity';

@Controller('notifications')
export class ConsumersController {
  constructor(
    @InjectRepository(OrderNotification)
    private readonly notificationRepo: Repository<OrderNotification>,
    private readonly notificationConsumer: NotificationEventConsumer,
  ) {}

  @Get()
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  findAll(@Query('orderId') orderId?: string): Promise<OrderNotification[]> {
    return this.notificationRepo.find({
      where: orderId ? { orderId } : undefined,
      order: { createdAt: 'DESC' },
      take: 50,
    });
  }

  @Get('failure-mode')
  @Roles(Role.Admin, Role.Manager, Role.Employee)
  getFailureMode() {
    return { simulateFailure: this.notificationConsumer.isFailureSimulated() };
  }

  @Post('failure-mode')
  @Roles(Role.Admin, Role.Manager)
  @HttpCode(HttpStatus.OK)
  setFailureMode(@Body() body: { enabled: boolean }) {
    return this.notificationConsumer.setSimulateFailure(Boolean(body?.enabled));
  }
}
