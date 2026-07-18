import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { Observable, map } from 'rxjs';

/** 모든 응답을 { data, meta? } 포맷으로 통일 — binary/stream bodies must pass through unchanged. */
@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<T, T | { data: T }> {
  intercept(_ctx: ExecutionContext, next: CallHandler<T>): Observable<T | { data: T }> {
    return next.handle().pipe(
      map((data) => {
        if (
          data instanceof StreamableFile ||
          Buffer.isBuffer(data) ||
          data instanceof Uint8Array
        ) {
          return data;
        }
        return { data };
      }),
    );
  }
}
