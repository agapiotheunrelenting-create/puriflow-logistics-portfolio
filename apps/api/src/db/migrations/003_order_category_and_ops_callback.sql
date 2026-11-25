-- Sub-categorises orders.kind = 'other' so the driver app's Other-orders section can group
-- Filter Service / Product orders / Branded Water Supply distinctly, per Puriflow ops
-- integration requirements. Free text, not an enum: ops may introduce new categories without
-- a migration (Backend Spec.md's "scalable... without redesigning the system" goal).
alter table orders add column category text;

-- Outbound fulfillment callback: when a driver completes an order that arrived via the ops
-- intake webhook, we notify ops back. Logged for auditability — "did ops actually get told"
-- must be answerable without grepping logs.
alter table orders add column ops_notified_at timestamptz;

create table ops_fulfillment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  external_reference text not null,
  attempted_at timestamptz not null default now(),
  success boolean not null,
  response_status integer,
  error text
);
