import { Navigate } from 'react-router-dom';

/** @deprecated Use Item Master → Labels tab (`/products?tab=labels`). */
export default function LabelsRedirect() {
  return <Navigate to="/products?tab=labels" replace />;
}
