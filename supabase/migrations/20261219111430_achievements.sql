-- Published rules are immutable. Only the database can confer an award, and
-- deleting a learner also removes their award history.
create table app.achievements (
  achievement_id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null check (char_length(btrim(description)) between 1 and 300),
  metric text not null,
  target integer not null,
  icon_type text not null,
  icon_key text,
  icon_path text unique,
  -- Reference Storage's primary key so concurrent draft cleanup cannot remove
  -- an image after publication has validated it.
  icon_object_id uuid unique references storage.objects (id) on delete restrict,
  status app.publication_status not null default 'published' check (status = 'published'),
  created_by uuid default auth.uid() references app.user_profiles (user_id) on delete set null,
  created_at timestamptz not null default now(),
  constraint achievements_metric_target check (
    (metric in ('diagnostic_completed', 'path_completed') and target = 1)
    or (metric in ('lessons_completed', 'topics_mastered') and target between 1 and 10000)
    or (metric = 'growth_points' and target between 1 and 100)
  ),
  constraint achievements_icon check (
    (icon_type = 'builtin' and icon_path is null and icon_object_id is null and icon_key is not null
      and icon_key in ('flag', 'book', 'award', 'growth', 'trophy', 'target', 'star', 'medal'))
    or (icon_type = 'image' and icon_key is null and icon_path is not null and icon_object_id is not null
      and icon_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(png|jpe?g)$')
  )
);
create index achievements_created_by_idx on app.achievements (created_by);

create table app.student_achievements (
  student_id uuid references app.student_profiles (student_id) on delete cascade,
  achievement_id uuid references app.achievements (achievement_id) on delete restrict,
  earned_at timestamptz not null default now(),
  primary key (student_id, achievement_id)
);
create index student_achievements_achievement_idx on app.student_achievements (achievement_id);

alter table app.achievements enable row level security;
alter table app.student_achievements enable row level security;
revoke all on app.achievements, app.student_achievements from public, anon, authenticated;
grant select (achievement_id, name, description, metric, target, icon_type, icon_key,
              icon_path, status, created_by, created_at)
  on app.achievements to authenticated, service_role;
grant select on app.student_achievements to authenticated, service_role;
-- The elevated learner purge explicitly removes the learner's earned awards.
grant delete on app.student_achievements to service_role;
grant insert (achievement_id, name, description, metric, target, icon_type, icon_key, icon_path)
  on app.achievements to authenticated;

create policy achievements_requires_an_active_account on app.achievements
  as restrictive for all to authenticated
  using ((select app.is_active_account())) with check ((select app.is_active_account()));
create policy student_achievements_requires_an_active_account on app.student_achievements
  as restrictive for all to authenticated
  using ((select app.is_active_account())) with check ((select app.is_active_account()));
create policy achievements_read on app.achievements for select to authenticated
  using ((select app.is_teacher_admin()) or (select app.is_student()));
create policy achievements_publish on app.achievements for insert to authenticated
  with check ((select app.is_teacher_admin()) and created_by = (select auth.uid()));
create policy student_achievements_own on app.student_achievements for select to authenticated
  using ((select app.is_student()) and student_id = (
    select p.student_id from app.student_profiles p where p.user_id = (select auth.uid())
  ));

-- Badge artwork is public. Storage assigns owner_id from the verified token.
-- No overwrite policy: a published icon cannot be swapped for different bytes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('achievement-icons', 'achievement-icons', true, 2097152, array['image/png', 'image/jpeg']);

create policy achievement_icons_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'achievement-icons'
    and (select app.is_teacher_admin()) and (select app.is_active_account())
    and owner_id = (select auth.uid())::text
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(png|jpe?g)$'
  );

create policy achievement_icons_read_own on storage.objects for select to authenticated
  using (
    bucket_id = 'achievement-icons'
    and (select app.is_teacher_admin()) and (select app.is_active_account())
    and owner_id = (select auth.uid())::text
  );

create policy achievement_icons_delete_draft on storage.objects for delete to authenticated
  using (
    bucket_id = 'achievement-icons'
    and (select app.is_teacher_admin()) and (select app.is_active_account())
    and owner_id = (select auth.uid())::text
    and not exists (select 1 from app.achievements a where a.icon_path = objects.name)
  );

-- Single source for both awarding and displaying progress. Count a lesson
-- once across the assigned path, standalone reading and passed activities.
-- A reading tick cannot substitute for passing a required activity.
create function app.record_achievements(p_student_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  evidence jsonb;
begin
  with completed_lessons as (
    select p.module_id from app.learning_path_items p
    where p.student_id = p_student_id and p.status = 'completed'
    union
    select p.module_id from app.student_module_progress p
    where p.student_id = p_student_id and p.is_complete
      and not app.module_has_required_activity(p.module_id)
    union
    select a.module_id from app.activity_attempts t
    join app.activities a on a.activity_id = t.activity_id
    where t.student_id = p_student_id and t.passed and t.status = 'scored'
  )
  select jsonb_build_object(
    'diagnostic_completed', exists (
      select 1 from app.assessment_attempts t
      join app.assessments a on a.assessment_id = t.assessment_id
      where t.student_id = p_student_id and t.status = 'scored'
        and a.assessment_type = 'diagnostic'
    )::integer,
    'lessons_completed', (select count(*) from completed_lessons),
    'topics_mastered', s.competencies_mastered,
    'growth_points', greatest(0, s.current_average - s.diagnostic_average),
    'path_completed', coalesce((
      select bool_and(p.status = 'completed')
      from app.learning_path_items p where p.student_id = p_student_id
    ), false)::integer
  ) into evidence
  from app.student_performance_summary s where s.student_id = p_student_id;

  insert into app.student_achievements (student_id, achievement_id)
  select p_student_id, a.achievement_id from app.achievements a
  where (evidence ->> a.metric)::numeric >= a.target
  order by a.achievement_id
  on conflict (student_id, achievement_id) do nothing;
  return evidence;
end;
$$;
revoke all on function app.record_achievements(uuid) from public, anon, authenticated, service_role;

-- Trigger-only privilege for inserting awards. All source tables are already
-- protected against fabricated scores, mastery and completion by learners.
create function app.award_achievements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.record_achievements(new.student_id);
  return null;
end;
$$;
revoke all on function app.award_achievements() from public, anon, authenticated, service_role;

-- Grading and path construction can change several rows or issue several
-- statements. Evaluate their final evidence at transaction end.
create constraint trigger award_diagnostic after insert or update of status on app.assessment_attempts
  deferrable initially deferred for each row when (new.status = 'scored') execute function app.award_achievements();
create constraint trigger award_mastery after insert or update of current_score, diagnostic_score
  on app.competency_progress deferrable initially deferred for each row execute function app.award_achievements();
create constraint trigger award_reading after insert or update of is_complete on app.student_module_progress
  deferrable initially deferred for each row when (new.is_complete) execute function app.award_achievements();
create constraint trigger award_activity after insert or update of passed on app.activity_attempts
  deferrable initially deferred for each row when (new.passed) execute function app.award_achievements();
create constraint trigger award_path after insert or update of status on app.learning_path_items
  deferrable initially deferred for each row when (new.status = 'completed') execute function app.award_achievements();

-- Bind image rules to the verified object before the foreign key is checked.
create function app.bind_achievement_icon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.icon_type = 'image' then
    select o.id into new.icon_object_id from storage.objects o
    where o.bucket_id = 'achievement-icons' and o.name = new.icon_path
      and o.owner_id = auth.uid()::text
      and o.metadata ->> 'mimetype' = case when new.icon_path like '%.png'
        then 'image/png' else 'image/jpeg' end
      and (o.metadata ->> 'size')::bigint between 1 and 2097152
    for key share;
    if not found then
      raise exception 'Upload a valid JPG or PNG achievement icon first.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.bind_achievement_icon() from public, anon, authenticated, service_role;
create trigger bind_achievement_icon before insert on app.achievements
  for each row execute function app.bind_achievement_icon();

-- A publication awards all eligible learners in the same transaction.
-- A retry which inserted no rules does no work.
create function app.backfill_achievements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from published) then
    return null;
  end if;
  perform app.record_achievements(p.student_id) from app.student_profiles p order by p.student_id;
  return null;
end;
$$;
revoke all on function app.backfill_achievements() from public, anon, authenticated, service_role;
create trigger award_published_achievements after insert on app.achievements
  referencing new table as published
  for each statement execute function app.backfill_achievements();

-- Reconcile concurrent publications and evidence writes on the next read.
-- This gateway accepts no IDs and never returns another learner's evidence.
create function app.own_achievement_progress()
returns table (achievement_id uuid, current_value numeric, earned_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  learner uuid;
  evidence jsonb;
begin
  if not app.is_active_account() or not app.is_student() then
    raise insufficient_privilege;
  end if;
  select p.student_id into learner from app.student_profiles p where p.user_id = auth.uid();
  if learner is null then
    raise insufficient_privilege;
  end if;

  evidence := app.record_achievements(learner);
  return query
    select a.achievement_id, (evidence ->> a.metric)::numeric, s.earned_at
    from app.achievements a
    left join app.student_achievements s
      on s.student_id = learner and s.achievement_id = a.achievement_id;
end;
$$;
revoke all on function app.own_achievement_progress() from public, anon;
grant execute on function app.own_achievement_progress() to authenticated;

insert into app.achievements
  (achievement_id, name, description, metric, target, icon_type, icon_key, created_by)
values
  ('a7000000-0000-4000-8000-000000000001', 'First Step',
   'Complete your diagnostic assessment.', 'diagnostic_completed', 1, 'builtin', 'flag', null),
  ('a7000000-0000-4000-8000-000000000002', 'Lesson Starter',
   'Complete 1 lesson.', 'lessons_completed', 1, 'builtin', 'book', null),
  ('a7000000-0000-4000-8000-000000000003', 'Topic Master',
   'Master 1 topic.', 'topics_mastered', 1, 'builtin', 'award', null),
  ('a7000000-0000-4000-8000-000000000004', 'Math Growth',
   'Improve your mastery by 10 points.', 'growth_points', 10, 'builtin', 'growth', null),
  ('a7000000-0000-4000-8000-000000000005', 'Path Champion',
   'Complete your learning path.', 'path_completed', 1, 'builtin', 'trophy', null);
