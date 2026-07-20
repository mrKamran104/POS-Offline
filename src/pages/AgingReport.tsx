import { Navigate } from 'react-router-dom';

/** Thin redirect: Aging Report → Customer Master aging overview. */
export default function AgingReport() {
  return <Navigate to="/customers?view=aging" replace />;
}
