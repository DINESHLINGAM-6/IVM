import { Controller, Get, MessageEvent, Sse } from '@nestjs/common';
import { Observable, interval, map, merge } from 'rxjs';
import { Public } from '../auth/decorators/public.decorator';
import { FirebaseHealthSnapshot, FirebaseService } from './firebase.service';

@Public()
@Controller('realtime')
export class RealtimeController {
  constructor(private readonly firebaseService: FirebaseService) {}

  @Get('status')
  getStatus(): FirebaseHealthSnapshot & { streamPath: string } {
    return {
      ...this.firebaseService.getHealthSnapshot(),
      streamPath: '/api/realtime/stream',
    };
  }

  /**
   * Server-Sent Events stream emitting post-commit inventory updates.
   * Complements direct Firebase RTDB client streaming when RTDB is disabled or degraded.
   */
  @Sse('stream')
  stream(): Observable<MessageEvent> {
    const events$ = this.firebaseService.events$.pipe(
      map((payload) => ({
        type: 'inventory-update',
        data: payload,
      })),
    );

    const heartbeat$ = interval(25_000).pipe(
      map(() => ({
        type: 'heartbeat',
        data: {
          timestamp: new Date().toISOString(),
          firebaseStatus: this.firebaseService.getHealthSnapshot().status,
        },
      })),
    );

    return merge(events$, heartbeat$);
  }
}
