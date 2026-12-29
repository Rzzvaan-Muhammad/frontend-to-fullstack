import { Module } from '@nestjs/common';
import { ReplicaController } from './replica.controller';
import { ReplicaDb } from './replica-db';
import { ReplicaService } from './replica.service';

/** L24 · Read replicas practice. */
@Module({ controllers: [ReplicaController], providers: [ReplicaService, ReplicaDb] })
export class ReplicaModule {}
