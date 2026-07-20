import { Navigate } from 'react-router-dom';

/** Legacy route — Sale & Purchase folded into Sales Report → Compare tab. */
export default function SalePurchaseReport() {
  return <Navigate to="/analytics?tab=compare" replace />;
}
