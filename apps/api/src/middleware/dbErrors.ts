/**
 * Postgres said no, and it was the caller's fault.
 *
 * ── The root cause this exists to fix ────────────────────────────────
 * The schema enforces real rules — an area must be one of the routes,
 * a login code belongs to one worker, an order is delivered once. Those
 * rules are RIGHT to be in the database: they hold whatever code is
 * written later. But a violation arrived at the error handler as an
 * unrecognised exception and went out as 500 "Internal server error",
 * which is untrue and unactionable. Setting a customer's area to
 * something that is not a route told the office the server was broken.
 *
 * A try/catch per route is how the gap appears: some routes get one and
 * some do not. This is the one place instead, and a route that hits a
 * new constraint inherits the handling.
 *
 * Anything NOT named here still falls through to 500, deliberately. A
 * constraint nobody has named is a bug in this file, and it should look
 * like a bug rather than be smoothed over.
 *
 * Every name below was read off pg_constraint rather than guessed — a
 * map keyed on a constraint that does not exist is a fix that never
 * fires and nobody notices.
 */
export interface Translated {
  status: number;
  error: string;
}

const UNIQUE: Record<string, Translated> = {
  customers_external_id_key: { status: 409, error: 'A customer with that external id already exists.' },
  drivers_login_code_unique: { status: 409, error: 'That login code is already in use.' },
  drivers_employee_no_key: { status: 409, error: 'That employee number is already in use.' },
  orders_reference_key: { status: 409, error: 'An order with that reference already exists.' },
  deliveries_order_id_key: { status: 409, error: 'That order has already been completed.' },
  job_cards_order_id_key: { status: 409, error: 'That order already has a job card.' },
  job_cards_job_card_no_key: { status: 409, error: 'That job card number is already in use.' },
  areas_route_seq_key: { status: 409, error: 'Another area already sits at that position on the route.' },
  delivery_media_delivery_id_kind_key: { status: 409, error: 'That proof has already been recorded.' },
  delivery_media_one_per_job_card: { status: 409, error: 'That proof has already been recorded.' }
};

const FOREIGN: Record<string, Translated> = {
  customers_area_fkey: { status: 400, error: 'That is not one of the delivery routes.' },
  suburb_routes_area_fkey: { status: 400, error: 'That is not one of the delivery routes.' },
  orders_customer_id_fkey: { status: 400, error: 'That customer does not exist.' },
  deliveries_vehicle_registration_fkey: { status: 400, error: 'That vehicle is not on the fleet.' },
  job_cards_vehicle_registration_fkey: { status: 400, error: 'That vehicle is not on the fleet.' },
  driver_duty_vehicle_registration_fkey: { status: 400, error: 'That vehicle is not on the fleet.' },
  driver_positions_vehicle_registration_fkey: { status: 400, error: 'That vehicle is not on the fleet.' },
  deliveries_driver_id_fkey: { status: 400, error: 'That driver does not exist.' },
  job_cards_technician_id_fkey: { status: 400, error: 'That technician does not exist.' }
};

const CHECKS: Record<string, Translated> = {
  customers_water_type_check: { status: 400, error: 'Water type must be mineralised or alkaline.' },
  customers_balance_source_check: { status: 400, error: 'That is not a balance source this system uses.' },
  orders_kind_check: { status: 400, error: 'That is not an order kind this system handles.' },
  orders_status_check: { status: 400, error: 'That is not an order status this system uses.' },
  orders_fulfilment_check: { status: 400, error: 'Fulfilment must be deliver or collect.' },
  job_cards_status_check: { status: 400, error: 'That is not a job card status this system uses.' },
  drivers_role_check: { status: 400, error: 'That is not a role this system has.' },
  delivery_media_kind_check: { status: 400, error: 'That is not a kind of proof this system stores.' }
};

export function translateDbError(err: unknown): Translated | null {
  const e = err as { code?: string; constraint?: string; column?: string };
  if (!e || typeof e.code !== 'string') return null;

  /* Looked up through a helper rather than `(name && MAP[name]) ?? …`:
     an empty constraint name makes that expression evaluate to the
     empty string, which ?? does not treat as missing, and the fallback
     never runs. */
  const named = (map: Record<string, Translated>): Translated | undefined =>
    e.constraint ? map[e.constraint] : undefined;

  if (e.code === '23505') {
    return named(UNIQUE) ?? { status: 409, error: 'That already exists.' };
  }
  if (e.code === '23503') {
    return named(FOREIGN) ?? { status: 400, error: 'That refers to a record which does not exist.' };
  }
  if (e.code === '23514') {
    return named(CHECKS) ?? { status: 400, error: 'That value is not one this system accepts.' };
  }
  if (e.code === '23502') {
    return { status: 400, error: `${e.column ?? 'A required field'} is required.` };
  }
  /* 22P02 — a malformed id in the path, which reached the query as text
     and could not be cast. The caller sent nonsense; that is a 400. */
  if (e.code === '22P02') return { status: 400, error: 'That is not a valid id.' };
  if (e.code === '22003') return { status: 400, error: 'That number is larger than this system stores.' };
  /* Our own triggers already raise a sentence written for a person. */
  if (e.code === 'P0001') {
    return { status: 409, error: (err as { message?: string }).message ?? 'That change is not allowed.' };
  }
  return null;
}
