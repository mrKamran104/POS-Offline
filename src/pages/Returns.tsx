import { Navigate } from 'react-router-dom';

export default function ReturnsRedirect() {
  return <Navigate to="/invoices?return=1" replace />;
}
