import { Module } from '@nestjs/common';
import { RestBuggyController } from './rest-buggy.controller';
import { RestController } from './rest.controller';
import { NotesStore } from './rest.store';

/** L18 · REST semantics practice. */
@Module({ controllers: [RestBuggyController, RestController], providers: [NotesStore] })
export class RestModule {}
