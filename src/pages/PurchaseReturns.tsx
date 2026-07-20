import { Navigate } from 'react-router-dom';

export default function PurchaseReturnsRedirect() {
  return <Navigate to="/purchases?return=1" replace />;
}
