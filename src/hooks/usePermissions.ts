import { useAuth } from '@/contexts/AuthContext';
import {
  canAccessPage,
  canPerformAction,
  getDefaultRoute,
  resolvePermissions,
  type ActionId,
  type PageId,
} from '@/lib/permissions';

export function usePermissions() {
  const { role, user, isAdmin } = useAuth();
  const custom = user?.permissions ?? null;
  const resolved = resolvePermissions(role, custom);

  return {
    role,
    isAdmin,
    permissions: resolved,
    canAccessPage: (page: PageId) => canAccessPage(role, page, custom),
    can: (action: ActionId) => canPerformAction(role, action, custom),
    canViewProfit: canPerformAction(role, 'view.profit', custom),
    canViewCostPrice: canPerformAction(role, 'view.costPrice', custom),
    defaultRoute: getDefaultRoute(role, custom),
  };
}
