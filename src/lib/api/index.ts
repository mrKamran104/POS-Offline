import { authApi } from './authApi';
import { productsApi } from './productsApi';
import { customersApi } from './customersApi';
import { invoicesApi } from './invoicesApi';
import { returnsApi } from './returnsApi';
import { suppliersApi } from './suppliersApi';
import { purchasesApi } from './purchasesApi';
import { stockApi } from './stockApi';
import { expensesApi } from './expensesApi';
import { quotationsApi } from './quotationsApi';
import { reportsApi } from './reportsApi';
import { creditApi } from './creditApi';
import { dayCloseApi } from './dayCloseApi';
import { settingsApi } from './settingsApi';
import { vouchersApi } from './vouchersApi';

export const api = {
  ...authApi,
  ...productsApi,
  ...customersApi,
  ...invoicesApi,
  ...returnsApi,
  ...suppliersApi,
  ...purchasesApi,
  ...stockApi,
  ...expensesApi,
  ...quotationsApi,
  ...reportsApi,
  ...creditApi,
  ...dayCloseApi,
  ...settingsApi,
  ...vouchersApi,
};
