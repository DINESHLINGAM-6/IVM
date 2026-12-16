import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { TracedRequest } from '../interceptors/request-trace.interceptor';

interface ValidationFieldError {
  field: string;
  constraints: string[];
}

interface PgErrorShape {
  code?: string;
  detail?: string;
  constraint?: string;
  driverError?: {
    code?: string;
    detail?: string;
    constraint?: string;
  };
}

/**
 * Normalizes NestJS validation/HTTP exceptions and PostgreSQL driver errors
 * into one consistent JSON error contract.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<TracedRequest>();
    const requestId = request.requestId ?? 'req_unknown';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message = 'An unexpected server error occurred';
    let details: ValidationFieldError[] | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const resBody = exception.getResponse();
      error = HttpStatus[statusCode] ?? 'HTTP Error';

      if (typeof resBody === 'string') {
        message = resBody;
      } else if (typeof resBody === 'object' && resBody !== null) {
        const obj = resBody as {
          message?: string | string[];
          error?: string;
          details?: ValidationFieldError[];
        };
        if (obj.error) {
          error = obj.error;
        }
        if (Array.isArray(obj.message)) {
          message = obj.message.join('; ');
        } else if (typeof obj.message === 'string') {
          message = obj.message;
        }
        if (Array.isArray(obj.details)) {
          details = obj.details;
        }
      }
    } else if (exception instanceof QueryFailedError) {
      const pgErr = exception as unknown as PgErrorShape;
      const code = pgErr.driverError?.code ?? pgErr.code;
      const detail = pgErr.driverError?.detail ?? pgErr.detail ?? '';

      if (code === '23505') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message = this.formatUniqueViolation(detail);
      } else if (code === '23503') {
        statusCode = HttpStatus.CONFLICT;
        error = 'Conflict';
        message =
          'Operation blocked by Foreign Key integrity constraint. Ensure referenced records exist or remove dependent child records first.';
      } else if (code === '22P02') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Bad Request';
        message = 'Invalid identifier format (expected a valid UUID).';
      } else if (code === '23514') {
        statusCode = HttpStatus.BAD_REQUEST;
        error = 'Bad Request';
        message = 'Database CHECK constraint failed. Numeric values must satisfy domain limits.';
      } else {
        this.logger.error(`[${requestId}] Database error (${code ?? 'unknown'})`, exception.stack);
      }
    } else if (exception instanceof Error) {
      this.logger.error(`[${requestId}] Unhandled error: ${exception.message}`, exception.stack);
    }

    this.logger.warn(
      `[${requestId}] ${request.method} ${request.originalUrl} -> ${statusCode}: ${message}`,
    );

    response.status(statusCode).json({
      statusCode,
      error,
      message,
      ...(details ? { details } : {}),
      path: request.originalUrl,
      method: request.method,
      timestamp: new Date().toISOString(),
      requestId,
    });
  }

  private formatUniqueViolation(detail: string): string {
    const match = /\(([^)]+)\)=\(([^)]+)\)/.exec(detail);
    if (match) {
      return `A record with ${match[1]} "${match[2]}" already exists.`;
    }
    return 'A record with this unique value already exists.';
  }
}
