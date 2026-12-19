create extension if not exists pgcrypto;
create or replace function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at=now(); return new; end; $$;
create table if not exists public.prendas(
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 nombre text not null, categoria text not null default 'otro' check(categoria in ('playera','camisa','sudadera','chamarra','pantalon','short','tenis','zapato','accesorio','otro')),
 color_nombre text, color_hex text, temporada text[] not null default '{}', ocasion text[] not null default '{}', tags text[] not null default '{}',
 estado text not null default 'en_closet' check(estado in ('en_closet','en_lavadora','prestada')), prestada_a text,
 precio numeric(12,2) not null default 0 check(precio>=0), veces_usada integer not null default 0 check(veces_usada>=0), ultimo_uso timestamptz,
 imagen_url text, imagen_origen text check(imagen_origen is null or imagen_origen in ('camara_procesada','tienda_web','galeria')),
 tienda_url text, notas text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.outfits(
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 nombre text not null, ocasion text, temporada text, layout_json jsonb not null default '[]', thumbnail_url text,
 veces_usado integer not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.outfit_prendas(outfit_id uuid not null references public.outfits(id) on delete cascade, prenda_id uuid not null references public.prendas(id) on delete cascade, primary key(outfit_id,prenda_id));
create table if not exists public.historial_usos(id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id) on delete cascade, prenda_id uuid not null references public.prendas(id) on delete cascade, fecha date not null default current_date, outfit_id uuid references public.outfits(id) on delete set null, created_at timestamptz not null default now());
create index if not exists prendas_user_idx on public.prendas(user_id); create index if not exists prendas_categoria_idx on public.prendas(user_id,categoria); create index if not exists prendas_estado_idx on public.prendas(user_id,estado); create index if not exists prendas_tags_idx on public.prendas using gin(tags); create index if not exists historial_user_fecha_idx on public.historial_usos(user_id,fecha desc); create index if not exists outfits_user_idx on public.outfits(user_id);
drop trigger if exists prendas_updated on public.prendas; create trigger prendas_updated before update on public.prendas for each row execute function public.set_updated_at();
drop trigger if exists outfits_updated on public.outfits; create trigger outfits_updated before update on public.outfits for each row execute function public.set_updated_at();
alter table public.prendas enable row level security; alter table public.outfits enable row level security; alter table public.outfit_prendas enable row level security; alter table public.historial_usos enable row level security;
create policy "own garments" on public.prendas for all using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "own outfits" on public.outfits for all using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "own outfit garments" on public.outfit_prendas for all using(exists(select 1 from public.outfits o where o.id=outfit_id and o.user_id=auth.uid()) and exists(select 1 from public.prendas p where p.id=prenda_id and p.user_id=auth.uid())) with check(exists(select 1 from public.outfits o where o.id=outfit_id and o.user_id=auth.uid()) and exists(select 1 from public.prendas p where p.id=prenda_id and p.user_id=auth.uid()));
create policy "own history" on public.historial_usos for all using(user_id=auth.uid()) with check(user_id=auth.uid());
-- Storage: crear bucket privado 'prendas-images' en Dashboard > Storage. Estructura de objetos: <uid>/<filename>.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('prendas-images','prendas-images',false,5242880,array['image/webp']) on conflict(id) do nothing;
create policy "users manage own garment images" on storage.objects for all using(bucket_id='prendas-images' and (storage.foldername(name))[1]=auth.uid()::text) with check(bucket_id='prendas-images' and (storage.foldername(name))[1]=auth.uid()::text);
