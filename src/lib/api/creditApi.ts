import { fetchAPI } from './client';

export const creditApi = {
  async getCreditBalances() {
    return fetchAPI('/credit/balances');
  },

  async getCreditLedger(customerId: string) {
    return fetchAPI(`/credit/ledger/${customerId}`);
  },

  async createCreditPayment(payment: {
    customerId: string;
    amount: number;
    method?: string;
    notes?: string;
  }) {
    return fetchAPI('/credit/payments', {
      method: 'POST',
      body: JSON.stringify(payment),
    });
  },

  async deleteCreditPayment(id: string) {
    return fetchAPI(`/credit/payments/${id}`, { method: 'DELETE' });
  },
};
