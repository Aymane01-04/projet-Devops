import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, finalize } from 'rxjs';
import { recordHttpRequest } from './metrics.controller';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<{ path?: string }>();
    if (request.path === '/api/metrics') return next.handle();

    const response = context.switchToHttp().getResponse<{ statusCode: number }>();
    const started = process.hrtime.bigint();
    return next.handle().pipe(
      finalize(() => {
        const duration = Number(process.hrtime.bigint() - started) / 1_000_000_000;
        recordHttpRequest(response.statusCode, duration);
      }),
    );
  }
}
