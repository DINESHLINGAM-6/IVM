import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AllExceptionsFilter } from './all-exceptions.filter';

describe('AllExceptionsFilter', () => {
  const makeHost = () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({
          method: 'GET',
          originalUrl: '/api/products',
          requestId: 'req_test123',
        }),
      }),
    } as unknown as ArgumentsHost;
    return { host, status, json };
  };

  it('maps PostgreSQL ECONNREFUSED errors to 503 Service Unavailable', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = makeHost();

    const err = new QueryFailedError('SELECT 1', [], Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    filter.catch(err, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 503,
        error: 'Service Unavailable',
      }),
    );
  });

  it('maps PostgreSQL deadlock (40P01) to 409 Conflict', () => {
    const filter = new AllExceptionsFilter();
    const { host, status, json } = makeHost();

    const err = new QueryFailedError('UPDATE products', [], Object.assign(new Error('deadlock detected'), { code: '40P01' }));
    filter.catch(err, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 409,
        error: 'Conflict',
      }),
    );
  });
});
