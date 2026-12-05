begin;
-- Only an explicitly published floor snapshot is public. Device ids, addresses,
-- connector configuration and source images stay in the private design.
create table public.posts (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade,
  author_name text not null check(length(author_name) between 1 and 80), title text not null check(length(title) between 1 and 140),
  layout jsonb not null check(jsonb_typeof(layout)='object' and octet_length(layout::text)<500000),
  created_at timestamptz not null default now()
);
create table public.likes (user_id uuid references auth.users on delete cascade, post_id uuid references public.posts on delete cascade, primary key(user_id,post_id));
create table public.saves (like public.likes including all);
alter table public.saves add foreign key(user_id) references auth.users on delete cascade, add foreign key(post_id) references public.posts on delete cascade;
create table public.follows (user_id uuid references auth.users on delete cascade, target_id uuid references auth.users on delete cascade, primary key(user_id,target_id), check(user_id<>target_id));
create table public.conversations (id uuid primary key default gen_random_uuid(), first_user uuid not null references auth.users on delete cascade, second_user uuid not null references auth.users on delete cascade, unique(first_user,second_user),check(first_user<second_user));
create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.conversations on delete cascade, user_id uuid not null references auth.users on delete cascade, body text not null check(length(trim(body)) between 1 and 2000),created_at timestamptz not null default now());
alter table public.posts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.posts,public.conversations,public.messages from public,anon,authenticated;
grant select on public.posts to anon,authenticated;
grant insert,delete on public.posts to authenticated;
grant select,insert on public.conversations,public.messages to authenticated;
create policy published on public.posts for select using(true);
create policy publish_own on public.posts for insert to authenticated with check(user_id=(select auth.uid()));
create policy unpublish_own on public.posts for delete to authenticated using(user_id=(select auth.uid()));
do $$ declare t text; begin
  foreach t in array array['likes','saves','follows'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated',t);
    execute format('grant select,insert,delete on public.%I to authenticated',t);
    execute format('create policy own_entry on public.%I for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid())',t);
  end loop;
end $$;
create policy followers_read on public.follows for select to authenticated using(target_id=auth.uid());
create policy conversation_read on public.conversations for select to authenticated using(auth.uid() in(first_user,second_user));
create function public.mutual_follow(a uuid,b uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select from public.follows where user_id=a and target_id=b) and exists(select from public.follows where user_id=b and target_id=a)
$$;
create policy new_conversation on public.conversations for insert to authenticated with check(auth.uid() in(first_user,second_user) and public.mutual_follow(first_user,second_user));
create policy conversation_messages on public.messages for select to authenticated using(exists(select from public.conversations c where c.id=conversation_id));
create policy send_message on public.messages for insert to authenticated with check(user_id=auth.uid() and exists(select from public.conversations c where c.id=conversation_id and public.mutual_follow(c.first_user,c.second_user)));
alter publication supabase_realtime add table public.messages;
commit;
