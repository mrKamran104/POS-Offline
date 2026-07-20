import { Navigate, useSearchParams } from 'react-router-dom';

/** Thin redirect: Credit Ledger → Customer Master (ledger when customerId present). */
export default function Credit() {
  const [searchParams] = useSearchParams();
  const customerId = searchParams.get('customerId');
  const to = customerId
    ? `/customers?customerId=${encodeURIComponent(customerId)}`
    : '/customers';
  return <Navigate to={to} replace />;
}
