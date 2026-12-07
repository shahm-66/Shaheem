import { useOutletContext } from 'react-router-dom';
import type { BackendUser, BackendWiring } from '@/app/backend';
import type { MerchantAccountView } from '@/application/merchantPortal';

/** What the live Merchant shell hands to its pages: the wiring, the signed-in Merchant and its account. */
export interface LiveMerchantContext {
  backend: BackendWiring;
  merchant: BackendUser;
  account: MerchantAccountView;
}

export const useLiveMerchant = () => useOutletContext<LiveMerchantContext>();
