-- Esquema de persistencia permanente en Supabase para Fundación ULEP KYC
-- Ejecuta este script una sola vez en Supabase -> SQL Editor -> New query -> Run

create table if not exists public.kyc_verifications (
  id text primary key,
  token text unique not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  payload jsonb not null
);

create index if not exists idx_kyc_verifications_token
  on public.kyc_verifications (token);

create index if not exists idx_kyc_verifications_created_at
  on public.kyc_verifications (created_at desc);

create table if not exists public.kyc_admin_sessions (
  token text primary key,
  email text not null,
  name text not null,
  role text not null,
  authenticated_at timestamptz not null default now()
);

-- Seguridad: habilitar Row Level Security sin políticas públicas.
-- Solo el servidor de Render (usando SUPABASE_SERVICE_ROLE_KEY) puede leer o escribir datos.
alter table public.kyc_verifications enable row level security;
alter table public.kyc_admin_sessions enable row level security;

-- Bucket privado para fotografías de cédula, selfies y video de prueba de vida
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'kyc-media',
  'kyc-media',
  false,
  52428800,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'video/webm',
    'video/mp4',
    'application/octet-stream'
  ]
)
on conflict (id) do nothing;
