import { Navigate } from 'react-router-dom';

export default function PurchaseReturnsRedirect() {
  return <Navigate to="/purchases?tab=returns" replace />;
}
