-- v135 (the owner's pre-launch brief, §39–41): a signed delivery note or job
-- card goes to Puriflow Ops to be kept there. When the office has taken it, or
-- refused it for good, so the sweep stops sending it (services/signedDocuments.ts).
alter table orders add column if not exists signed_doc_sent_at timestamptz;
alter table orders add column if not exists signed_doc_refused_at timestamptz;
