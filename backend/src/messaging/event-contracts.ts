export enum OrderEventType {
  ORDER_PLACED = 'ORDER_PLACED',
  ORDER_CONFIRMED = 'ORDER_CONFIRMED',
  ORDER_FAILED = 'ORDER_FAILED',
}

export const EVENT_ROUTING_KEYS = {
  ORDER_PLACED: 'order.placed',
  ORDER_CONFIRMED: 'order.confirmed',
  ORDER_FAILED: 'order.failed',
} as const;

export const CONSUMER_NAMES = {
  INVENTORY: 'inventory.order-consumer',
  NOTIFICATION: 'notification.order-consumer',
} as const;

export type ConsumerName = (typeof CONSUMER_NAMES)[keyof typeof CONSUMER_NAMES];

export const RABBITMQ_TOPOLOGY = {
  INVENTORY_QUEUE: 'inventory.order-placed.q',
  INVENTORY_RETRY_QUEUE: 'inventory.order-placed.retry.q',
  INVENTORY_RETRY_ROUTING_KEY: 'retry.inventory.order-placed',
  INVENTORY_DLQ: 'inventory.order-placed.dlq',
  INVENTORY_DLQ_ROUTING_KEY: 'inventory.order-placed.dlq',

  NOTIFICATION_QUEUE: 'notification.order-events.q',
  NOTIFICATION_RETRY_QUEUE: 'notification.order-events.retry.q',
  NOTIFICATION_RETRY_ROUTING_KEY: 'retry.notification.order-events',
  NOTIFICATION_DLQ: 'notification.order-events.dlq',
  NOTIFICATION_DLQ_ROUTING_KEY: 'notification.order-events.dlq',
} as const;

export interface OrderItemEventPayload {
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderPlacedPayload {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  totalAmount: number;
  items: OrderItemEventPayload[];
  notes?: string | null;
}

export interface OrderConfirmedPayload {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  totalAmount: number;
  itemsReserved: Array<{
    productId: string;
    sku: string;
    productName: string;
    quantity: number;
    previousQuantity: number;
    newQuantity: number;
  }>;
  confirmedAt: string;
}

export interface OrderFailedPayload {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  totalAmount: number;
  reason: string;
  failedAt: string;
}

export type OrderEventPayload =
  | OrderPlacedPayload
  | OrderConfirmedPayload
  | OrderFailedPayload;

export interface DomainEvent<T = OrderEventPayload> {
  eventId: string;
  eventType: OrderEventType;
  eventVersion: number;
  routingKey: string;
  occurredAt: string;
  correlationId: string;
  producer: string;
  payload: T;
}
