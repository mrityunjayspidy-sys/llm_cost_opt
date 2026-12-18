-- Separate tables guarantee public shareable reports (/r/[id]) never expose lead PII.

create table if not exists public.reports (
  id uuid primary key,
  public_json jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.leads (
  id bigint generated always as identity primary key,
  report_id uuid references public.reports(id) on delete set null,
  email text not null,
  company text,
  role text,
  spend_band text,
  created_at timestamptz not null default now()
);

create index if not exists leads_report_id_idx on public.leads (report_id);

-- Lock down PII table so anon/public keys can never read leads.
alter table public.leads enable row level security;
alter table public.reports enable row level security;
