import type { BuyRecord } from '@/core/types';
import { exchanges } from '@/services/app';

/** Changes a purchase, starting from the record as it is when the write happens. */
export const modifyBuy = (id: string, next: (current: BuyRecord) => BuyRecord): Promise<void> =>
  exchanges.modify(id, (current) => {
    if (current.role !== 'buy') throw new Error('Not a purchase');
    return next(current);
  });
