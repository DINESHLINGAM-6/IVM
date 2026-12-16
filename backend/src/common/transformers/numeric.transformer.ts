import { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL returns NUMERIC/DECIMAL columns as strings via node-postgres
 * to prevent floating-point precision loss. This transformer converts stored
 * decimal strings to JS numbers on read for clean REST JSON responses.
 */
export const NumericTransformer: ValueTransformer = {
  to: (value: number | null | undefined): number | null | undefined => value,
  from: (value: string | number | null | undefined): number | null => {
    if (value === null || value === undefined) {
      return null;
    }
    const parsed = typeof value === 'number' ? value : parseFloat(value);
    return Number.isNaN(parsed) ? null : parsed;
  },
};
