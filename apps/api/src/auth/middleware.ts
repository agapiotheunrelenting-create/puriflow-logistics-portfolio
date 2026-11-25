import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@puriflow/shared';
import { accessWindowMessage, roleIsTimeRestricted, withinAccessWindow } from '@puriflow/shared';
import { accessWindow } from './accessWindow.js';
import { activeExtraTime } from '../services/extraTime.js';
import { verifyAccessToken } from './jwt.js';
import { isSessionActive } from '../repo/sessions.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: {
        driverId: string;
        name: string;
        role: Role;
        vehicleRegistration?: string;
        vehicleVerified?: boolean;
        sid?: string;
        /** Ops v192.11: a worker's view opened by this manager (read-only). */
        viewBy?: string;
      };
    }
  }
}

/** The only writes a worker's view may make: none that changes a record. (Logging out is not behind requireAuth.) */
const VIEW_MAY_POST = new Set<string>([]);

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  // Once per request. The driver and management routers both sit at '/' and each guards its
  // whole router, so every management request met this check twice — two session lookups in
  // the database for one click. Nothing but the end of this function sets req.auth, and only
  // after every check below has passed for this same request.
  if (req.auth) return next();
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing bearer token.' });
  }
  try {
    const claims = verifyAccessToken(header.slice('Bearer '.length));
    // A newer login elsewhere revokes this session — checked on every request (not just at
    // refresh time) so that logout is immediate, not "within 15 minutes."
    if (claims.sid && !(await isSessionActive(claims.sid))) {
      return res.status(401).json({ error: 'Signed out — this account was signed in on another device.' });
    }
    // ── Access hours, enforced on EVERY request ──────────────────────
    // Checking only at login would let a driver who signed in at 18:55
    // keep working all night on a token that stays valid. The window has
    // to be re-tested each time or it is a suggestion, not a rule.
    // Management is exempt: the office reconciles in the evening.
    /* Ops v192.11: a worker's view, opened by Management on an office device, only reads. Anything that would change
       a record, send a position or sign a note is refused here, whatever the screen asks — the view cannot act as the
       worker. Management works in the evening, so the worker's hours do not apply to it. */
    if (claims.viewBy) {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !VIEW_MAY_POST.has(req.path)) {
        return res.status(403).json({ error: `This is ${claims.name}'s view, opened by ${claims.viewBy}: nothing can be changed here.`, code: 'view_only' });
      }
    } else if (roleIsTimeRestricted(claims.role) && !withinAccessWindow(new Date(), accessWindow)
      /* v219.8 (P1-8): extra time Management gave this login, while it runs. */
      && !(await activeExtraTime(claims.sub))) {
      return res.status(403).json({ error: accessWindowMessage(accessWindow), code: 'outside_access_hours' });
    }
    req.auth = {
      driverId: claims.sub,
      name: claims.name,
      role: claims.role,
      vehicleRegistration: claims.vehicleRegistration,
      vehicleVerified: claims.vehicleVerified,
      sid: claims.sid,
      viewBy: claims.viewBy
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session.' });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      /* G1: coded, so a phone can tell "not this login's" from a refusal of the work itself. */
      return res.status(403).json({ error: 'Not permitted for this role.', code: 'wrong_role' });
    }
    next();
  };
}

export function requireVehicleVerified(req: Request, res: Response, next: NextFunction) {
  // Only drivers use the shared delivery vehicle for the rental round — management and
  // technicians (who service filters, not the round) never go through vehicle verification.
  if (req.auth?.role !== 'driver') return next();
  if (!req.auth?.vehicleVerified) {
    /* G1: coded, so a phone waits for the van rather than marking a driver's own kept work refused. */
    return res.status(403).json({ error: 'Vehicle verification is required before accessing the round.', code: 'vehicle_not_verified' });
  }
  next();
}
