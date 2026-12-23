-- Rollback of 0024 (faster ranked feed and chat inbox). One transaction. Restores the 0018
-- community_feed_ranked() and the 0008 chat_list() / chat_unread_total() (SECURITY INVOKER, RLS applies
-- again). Results are the same before and after; only the speed changes. No table, row or index is
-- touched; community_social_version() is unchanged. Run NOTIFY pgrst, 'reload schema'; afterwards.
begin;

do $$
begin
  if not (select prosecdef from pg_proc
           where oid = 'public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer)'::regprocedure) then
    raise exception '0024 is not applied';
  end if;
end $$;

-- RLS remains active: use precisely the approved/author/visibility gates of community_feed.
-- rank_at is the ordering timestamp, activity_at remains the actual published timestamp.
-- Recompute a deterministic sequence at the same as-of cutoff on each page. No stored feed tracking.
create or replace function public.community_feed_ranked(p_before_tier integer default null,
  p_before timestamptz default null, p_before_id uuid default null,
  p_asof timestamptz default null, p_limit integer default 12)
returns setof jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_asof timestamptz := least(coalesce(p_asof, now()), now());
  v_ids uuid[]; v_authors uuid[]; v_tiers integer[]; v_scores timestamptz[];
  v_pending integer[] := '{}'; v_head integer:=1; v_tail integer:=0; v_i integer:=1; v_n integer;
  v_item jsonb; v_pos integer; v_tier integer; v_prev_tier integer := 0;
  v_at timestamptz; v_prev_at timestamptz; v_author uuid; v_last uuid; v_run integer := 0;
  v_count integer := 0; v_limit integer := least(greatest(coalesce(p_limit,12),1),50);
begin
  if auth.uid() is null or not public.has_age_consent() then return; end if;
  if p_before_tier is not null and (p_before_tier not in (1,2) or p_before is null or p_before_id is null or p_asof is null) then
    raise exception 'invalid_cursor' using errcode = '22023';
  end if;
  -- Compact ordering columns only. Payload/photos are fetched for at most p_limit rows.
  with candidates as (
    select p.id, p.user_id,
      case when public.are_friends(p.user_id) or exists(select 1 from public.follows f
        where f.follower_id=auth.uid() and f.followee_id=p.user_id and f.created_at<=v_asof) then 1 else 2 end as tier,
      coalesce(p.published_at,p.created_at) as published
    from public.posts p where p.status='approved' and public.author_visible(p.user_id)
      and (p.visibility='public' or public.are_friends(p.user_id))
      and coalesce(p.published_at,p.created_at)<=v_asof
  ), scored as (
    select c.*, published + case when tier=2 and public.community_feed_boost(id,v_asof)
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
      exists(select 1 from public.likes l where l.post_id=p.id and l.user_id=auth.uid()) as liked_by_me,
      exists(select 1 from public.reposts r where r.post_id=p.id and r.user_id=auth.uid()) as reposted_by_me,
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

-- My conversations with the other person, the last message and my unread count.
create or replace function public.chat_list()
returns table (conversation_id uuid, other_id uuid, other_name text, other_avatar text,
               last_message_at timestamptz, last_body text, last_from_me boolean, unread integer,
               closed boolean, can_send boolean)
language sql stable security invoker set search_path = public as $$
  select c.id, o.id, o.username, o.avatar_path, c.last_message_at, lm.body, lm.sender_id = auth.uid(),
         (select count(*)::int from public.messages m
           where m.conversation_id = c.id and m.sender_id <> auth.uid()
             and m.id > coalesce((select r.last_read_id from public.chat_reads r
                                   where r.conversation_id = c.id and r.user_id = auth.uid()), 0)),
         c.closed_at is not null, public.chat_can_send(c.id)
    from public.conversations c
    join public.profiles o on o.id = case when c.user_a = auth.uid() then c.user_b else c.user_a end
    left join lateral (select m.body, m.sender_id from public.messages m
                        where m.conversation_id = c.id order by m.id desc limit 1) lm on true
   where auth.uid() in (c.user_a, c.user_b)
   order by coalesce(c.last_message_at, c.created_at) desc;
$$;

-- Total unread messages (for the badge).
create or replace function public.chat_unread_total()
returns integer language sql stable security invoker set search_path = public as $$
  select count(*)::int from public.messages m
    join public.conversations c on c.id = m.conversation_id
   where auth.uid() in (c.user_a, c.user_b) and m.sender_id <> auth.uid()
     and m.id > coalesce((select r.last_read_id from public.chat_reads r
                           where r.conversation_id = c.id and r.user_id = auth.uid()), 0);
$$;

revoke execute on function public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer),
  public.chat_list(), public.chat_unread_total() from public, anon, service_role;
grant execute on function public.community_feed_ranked(integer,timestamptz,uuid,timestamptz,integer),
  public.chat_list(), public.chat_unread_total() to authenticated;

commit;
