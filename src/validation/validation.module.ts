import { Module, Global } from '@nestjs/common';
import { ValidationService } from './validation.service';
import { SchemaRegistry } from './schema-registry';

@Global()
@Module({
    providers: [ValidationService, SchemaRegistry],
    exports: [ValidationService, SchemaRegistry],
})
export class ValidationModule { }
