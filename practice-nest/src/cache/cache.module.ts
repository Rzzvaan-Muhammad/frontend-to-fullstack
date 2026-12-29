import { Module } from '@nestjs/common';
import { CacheController } from './cache.controller';
import { CacheService } from './cache.service';
import { MemoryCache } from './memory-cache';

/** L21 · Caching practice. */
@Module({ controllers: [CacheController], providers: [CacheService, MemoryCache] })
export class CacheModule {}
