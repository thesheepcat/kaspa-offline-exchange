import type { SellRecord } from '@/core/types';
import { exchanges } from '@/services/app';

/** Changes a sale, starting from the record as it is when the write happens. */
export const modifySell = (id: string, next: (current: SellRecord) => SellRecord): Promise<void> =>
  exchanges.modify(id, (current) => {
    if (current.role !== 'sell') throw new Error('Not a sale');
    return next(current);
  });
