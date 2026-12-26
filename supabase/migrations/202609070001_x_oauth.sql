create table public.x_oauth_tokens (
 singleton boolean primary key default true check (singleton),
 ciphertext text not null,
 expires_at timestamptz not null,
 connected_at timestamptz not null default now()
);
alter table public.x_oauth_tokens enable row level security;
revoke all on public.x_oauth_tokens from public, anon, authenticated;
