import { Navigate, Outlet } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import type { Role } from '@puriflow/shared';
import { FirstUseScreen, firstUsePending } from '../screens/FirstUseScreen';

export function roleHomePath(role: Role): string {
  if (role === 'management') return '/mgmt';
  if (role === 'technician') return '/technician';
  if (role === 'coordinator') return '/warehouse';
  if (role === 'workshop') return '/workshop';
  return '/dashboard';
}

export function ProtectedRoute({ role }: { role?: Role | Role[] }) {
  const { driver, vehicleVerified, mustChoosePassword, firstUse } = useAuthStore();
  if (!driver) return <Navigate to="/login" replace />;
  /* A password somebody else set is replaced before anything else opens —
     the sign-in screen holds that step. */
  if (mustChoosePassword) return <Navigate to="/login" replace />;
  /* v136: the undertaking and their email come before anything else opens. */
  if (firstUse && firstUsePending()) return <FirstUseScreen />;
  const allowed = role === undefined || (Array.isArray(role) ? role.includes(driver.role) : driver.role === role);
  if (!allowed) return <Navigate to={roleHomePath(driver.role)} replace />;
  if (driver.role === 'driver' && !vehicleVerified) return <Navigate to="/login" replace />;
  return <Outlet />;
}
