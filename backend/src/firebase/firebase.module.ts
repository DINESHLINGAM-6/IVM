import { Global, Module } from '@nestjs/common';
import { FirebaseService } from './firebase.service';
import { RealtimeController } from './realtime.controller';

@Global()
@Module({
  controllers: [RealtimeController],
  providers: [FirebaseService],
  exports: [FirebaseService],
})
export class FirebaseModule {}
