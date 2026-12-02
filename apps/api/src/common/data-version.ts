import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';

/** Счётчик версии данных: растёт при любой успешной записи. По нему инвалидируется кэш тяжёлых агрегатов. */
@Injectable()
export class DataVersionService {
  private value = 0;

  get current(): number {
    return this.value;
  }

  bump(): void {
    this.value += 1;
  }
}

@Injectable()
export class DataVersionInterceptor implements NestInterceptor {
  constructor(private readonly version: DataVersionService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const method = ctx.switchToHttp().getRequest<Request>().method.toUpperCase();
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    return next.handle().pipe(tap({ next: () => write && this.version.bump(), error: () => write && this.version.bump() }));
  }
}
