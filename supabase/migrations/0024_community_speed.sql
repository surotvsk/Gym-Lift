-- GymQuest Community — migration 0024: faster ranked feed and chat inbox (same results).
--
-- community_feed_ranked() (0018) ran as SECURITY INVOKER: posts RLS plus author_visible() / are_friends()
-- / community_feed_boost() were evaluated once per approved post (seconds on a few thousand posts).
-- chat_list() / chat_unread_total() (0008) evaluated the messages RLS policy and auth.uid() once per
-- message. They now run as SECURITY DEFINER and apply the same visibility rules explicitly, computed
-- once per call: the viewer's friends, follows (as of the cursor time), blocks in either direction,
-- suspended authors and likers, friends-only posts, age consent, and the other person's profile
-- visibility in chat_list() (profiles RLS). Ordering, author spreading, the boost, the pagination
-- cursor and every returned value are unchanged. No table, index, grant or row is changed.
-- community_social_version() is NOT changed (the app needs no detection). Needs 0018 and 0023
-- (version 15). Run once, as one transaction, then NOTIFY pgrst, 'reload schema';.
-- Rollback: supabase/rollback/0024_down.sql.
begin;

do $$
begin
  if public.community_social_version() < 15 then raise exception '0024 requires version 15'; end if;
  if (select prosecdef from pg_proc
       where oid = 'public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer)'::regprocedure) then
    raise exception '0024 is already applied';
  end if;
end $$;

-- Visibility mirrors posts_select + the 0018 filters: approved, author has a profile, is not suspended
-- and is not blocked either way, post public or author a friend, published at or before the as-of time.
-- Tier 1 = friend or followed at as-of; boost = liked (at as-of) by a visible account followed at as-of.
create or replace function public.community_feed_ranked(p_before_tier integer default null,
  p_before timestamptz default null, p_before_id uuid default null,
  p_asof timestamptz default null, p_limit integer default 12)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_asof timestamptz := least(coalesce(p_asof, now()), now());
  v_ids uuid[]; v_authors uuid[]; v_tiers integer[]; v_scores timestamptz[];
  v_pending integer[] := '{}'; v_head integer:=1; v_tail integer:=0; v_i integer:=1; v_n integer;
  v_item jsonb; v_pos integer; v_tier integer; v_prev_tier integer := 0;
  v_at timestamptz; v_prev_at timestamptz; v_author uuid; v_last uuid; v_run integer := 0;
  v_count integer := 0; v_limit integer := least(greatest(coalesce(p_limit,12),1),50);
begin
  if v_me is null or not public.has_age_consent() then return; end if;
  if p_before_tier is not null and (p_before_tier not in (1,2) or p_before is null or p_before_id is null or p_asof is null) then
    raise exception 'invalid_cursor' using errcode = '22023';
  end if;
  -- Compact ordering columns only. Payload/photos are fetched for at most p_limit rows.
  with friends as (
    select case when f.user_a = v_me then f.user_b else f.user_a end as id
    from public.friendships f where f.user_a = v_me or f.user_b = v_me
  ), followed as (
    select f.followee_id as id from public.follows f where f.follower_id = v_me and f.created_at <= v_asof
  ), blocked as (
    select b.blocked_id as id from public.blocks b where b.blocker_id = v_me
    union select b.blocker_id from public.blocks b where b.blocked_id = v_me
  ), boosted as (
    select distinct l.post_id from public.likes l
      join followed fo on fo.id = l.user_id
      join public.profiles lp on lp.id = l.user_id and not lp.suspended
    where l.created_at <= v_asof and not exists (select 1 from blocked b where b.id = l.user_id)
  ), candidates as (
    select p.id, p.user_id,
      case when exists (select 1 from friends fr where fr.id = p.user_id)
        or exists (select 1 from followed fo where fo.id = p.user_id) then 1 else 2 end as tier,
      coalesce(p.published_at,p.created_at) as published
    from public.posts p join public.profiles a on a.id = p.user_id
    where p.status = 'approved' and not a.suspended
      and not exists (select 1 from blocked b where b.id = p.user_id)
      and (p.visibility = 'public' or exists (select 1 from friends fr where fr.id = p.user_id))
      and coalesce(p.published_at,p.created_at) <= v_asof
  ), scored as (
    select c.*, published + case when tier = 2 and exists (select 1 from boosted b where b.post_id = c.id)
      then interval '5 minutes' else interval '0' end as score from candidates c
  ), ordered as (select * from scored order by tier,score desc,id desc)
  select array_agg(id),array_agg(user_id),array_agg(tier),array_agg(score)
    into v_ids,v_authors,v_tiers,v_scores from ordered;
  v_n:=coalesce(array_length(v_ids,1),0);
  -- Streaming greedy merge. Each index is visited/enqueued/dequeued at most once.
  -- Deferred indices belong to one author, ahead of the unread chronological stream.
  while v_i<=v_n or v_head<=v_tail loop
    if v_head<=v_tail and (v_run<2 or v_authors[v_pending[v_head]]<>v_last or v_i>v_n) then
      v_pos:=v_pending[v_head]; v_head:=v_head+1;
    else
      while v_i<=v_n and v_tiers[v_i]=2 and v_run>=2 and v_authors[v_i]=v_last loop
        v_tail:=v_tail+1; v_pending[v_tail]:=v_i; v_i:=v_i+1;
      end loop;
      if v_i<=v_n then v_pos:=v_i; v_i:=v_i+1;
      else v_pos:=v_pending[v_head]; v_head:=v_head+1; end if;
    end if;
    v_tier:=v_tiers[v_pos]; v_author:=v_authors[v_pos]; v_at:=v_scores[v_pos];
    if v_tier=v_prev_tier then v_at:=least(v_at,v_prev_at-interval '1 microsecond'); end if;
    v_run:=case when v_tier=v_prev_tier and v_author=v_last then v_run+1 else 1 end;
    v_last:=v_author; v_prev_tier:=v_tier; v_prev_at:=v_at;
    if p_before_tier is null or v_tier>p_before_tier or
      (v_tier=p_before_tier and (v_at,v_ids[v_pos])<(p_before,p_before_id)) then
      -- Re-checked per returned post (as in 0018); the author's profile is visible because author_visible()
      -- excludes blocks, which is what profiles RLS hides.
      select to_jsonb(payload) into v_item from (
    select p.id as post_id, p.user_id as author_id, a.username as author_name, a.avatar_path as author_avatar,
      (a.role = 'moderator' and not a.suspended) as author_moderator, p.caption,
      case when p.image_path is null then '[]'::jsonb else
        jsonb_build_array(jsonb_build_object('image',p.image_path,'thumb',p.thumb_path)) ||
        coalesce((select jsonb_agg(jsonb_build_object('image',m.image_path,'thumb',m.thumb_path) order by m.position)
          from public.post_media m where m.post_id=p.id),'[]'::jsonb) end as photos,
      coalesce(p.published_at,p.created_at) as activity_at,
      null::uuid as reposted_by, null::text as reposted_by_name,
      coalesce(s.likes,0) as likes, coalesce(s.reposts,0) as reposts, coalesce(s.comments,0) as comments,
      exists(select 1 from public.likes l where l.post_id=p.id and l.user_id=v_me) as liked_by_me,
      exists(select 1 from public.reposts r where r.post_id=p.id and r.user_id=v_me) as reposted_by_me,
      p.visibility
    from public.posts p join public.profiles a on a.id=p.user_id
      left join public.post_stats s on s.post_id=p.id
    where p.id=v_ids[v_pos] and p.status='approved' and public.author_visible(p.user_id)
      and (p.visibility='public' or public.are_friends(p.user_id))
      ) payload;
      if v_item is not null then
        return next v_item || jsonb_build_object('rank_tier',v_tier,'rank_at',v_at,'rank_asof',v_asof,'suggested',v_tier=2);
        v_count:=v_count+1;
        if v_count>=v_limit then return; end if;
      end if;
    end if;
  end loop;
end;
$$;

-- Same rows as the 0008 version: the other person is hidden when profiles RLS would hide them
-- (blocked either way, unless I am a moderator); messages / chat_reads only of my own conversations.
-- "offset 0" keeps auth.uid() / is_moderator() evaluated once instead of once per message row.
create or replace function public.chat_list()
returns table (conversation_id uuid, other_id uuid, other_name text, other_avatar text,
               last_message_at timestamptz, last_body text, last_from_me boolean, unread integer,
               closed boolean, can_send boolean)
language sql stable security definer set search_path = public as $$
  select c.id, o.id, o.username, o.avatar_path, c.last_message_at, lm.body, lm.sender_id = me.id,
         (select count(*)::int from public.messages m
           where m.conversation_id = c.id and m.sender_id <> me.id and m.id > coalesce(r.last_read_id, 0)),
         c.closed_at is not null, public.chat_can_send(c.id)
    from (select auth.uid() as id, public.is_moderator() as moderator offset 0) me
    join public.conversations c on me.id in (c.user_a, c.user_b)
    join public.profiles o on o.id = case when c.user_a = me.id then c.user_b else c.user_a end
    left join public.chat_reads r on r.conversation_id = c.id and r.user_id = me.id
    left join lateral (select m.body, m.sender_id from public.messages m
                        where m.conversation_id = c.id order by m.id desc limit 1) lm on true
   where o.id = me.id or me.moderator or not public.blocked_with(o.id)
   order by coalesce(c.last_message_at, c.created_at) desc;
$$;

create or replace function public.chat_unread_total()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int
    from (select auth.uid() as id offset 0) me
    join public.conversations c on me.id in (c.user_a, c.user_b)
    left join public.chat_reads r on r.conversation_id = c.id and r.user_id = me.id
    join public.messages m on m.conversation_id = c.id and m.id > coalesce(r.last_read_id, 0)
   where m.sender_id <> me.id;
$$;

revoke execute on function public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer),
  public.chat_list(), public.chat_unread_total() from public, anon, service_role;
grant execute on function public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer),
  public.chat_list(), public.chat_unread_total() to authenticated;

commit;
