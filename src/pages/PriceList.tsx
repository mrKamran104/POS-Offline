import { Navigate } from 'react-router-dom';

/** @deprecated Use Item Master → Price List tab (`/products?tab=rates`). */
export default function PriceListRedirect() {
  return <Navigate to="/products?tab=rates" replace />;
}
