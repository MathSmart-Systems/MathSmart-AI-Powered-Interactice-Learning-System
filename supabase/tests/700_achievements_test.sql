begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into app.grade_levels (name, level) values ('Grade 6', 6) on conflict do nothing;
insert into auth.users (id, email) values
  ('ab000000-0000-4000-8000-000000000001', 'awards.teacher@mathsmart.test'),
  ('ab000000-0000-4000-8000-000000000002', 'awards.student@mathsmart.test'),
  ('ab000000-0000-4000-8000-000000000003', 'awards.other@mathsmart.test');
insert into app.user_profiles (user_id, full_name, email, role)
select id, 'Award Tester', email,
       case when email like 'awards.teacher%' then 'teacher_admin' else 'student' end::app.user_role
from auth.users where email in ('awards.teacher@mathsmart.test','awards.student@mathsmart.test','awards.other@mathsmart.test');
insert into app.student_profiles (student_id, user_id, learner_id, grade_id)
select id, id, 'LRN-888' || right(id::text, 3), (select grade_id from app.grade_levels where level=6)
from auth.users where email in ('awards.student@mathsmart.test','awards.other@mathsmart.test');

insert into app.competencies (competency_id, code, grade_id, domain, name, status)
select ('ac000000-0000-4000-8000-00000000000' || n)::uuid, 'BADGE-' || n,
       (select grade_id from app.grade_levels where level=6), 'Number Sense', 'Badge topic ' || n, 'published'
from generate_series(1,2) n;
insert into app.learning_modules
  (module_id, competency_id, title, estimated_minutes, learning_objective,
   short_explanation, rules, worked_examples, status, order_index)
select competency_id, competency_id, name, 15, 'Apply the rule.', 'A short explanation.',
       '[{"title":"The rule"}]', '[{"problem":"2 + 2"}]', 'published', 1
from app.competencies where code in ('BADGE-1', 'BADGE-2');

-- Briefly meeting a target in the middle of a grading or path transaction
-- must never result in an irreversible award.
insert into app.competency_progress
  (student_id, competency_id, diagnostic_score, current_score, mastery_band)
values ('ab000000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000001',60,85,'Mastered');
update app.competency_progress set current_score=63, mastery_band='Developing'
where student_id='ab000000-0000-4000-8000-000000000002';
insert into app.learning_path_items (student_id, competency_id, module_id, priority, status)
values ('ab000000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000001',
        'ac000000-0000-4000-8000-000000000001',1,'completed');
insert into app.learning_path_items (student_id, competency_id, module_id, priority, status)
values ('ab000000-0000-4000-8000-000000000002','ac000000-0000-4000-8000-000000000002',
        'ac000000-0000-4000-8000-000000000002',2,'locked');
set constraints all immediate;
select is((select count(*) from app.student_achievements where student_id='ab000000-0000-4000-8000-000000000002'),
          1::bigint, 'Only the finished lesson earns a badge from the settled transaction');

update app.competency_progress set current_score=85, mastery_band='Mastered'
where student_id='ab000000-0000-4000-8000-000000000002';
update app.learning_path_items set status='completed'
where student_id='ab000000-0000-4000-8000-000000000002' and priority=2;
insert into app.assessments (assessment_id,grade_id,title,assessment_type,status,duration_minutes)
select 'ad000000-0000-4000-8000-000000000001',grade_id,'Badge diagnostic','diagnostic','published',15
from app.grade_levels where level=6;
insert into app.assessment_attempts (assessment_id,student_id,status,overall_score,submitted_at)
values ('ad000000-0000-4000-8000-000000000001','ab000000-0000-4000-8000-000000000002','scored',85,now());
select is((select count(*) from app.student_achievements where student_id='ab000000-0000-4000-8000-000000000002'),
          5::bigint, 'Each of the five seeded rules awards on its deterministic evidence');

set local request.jwt.claims = '{"sub":"ab000000-0000-4000-8000-000000000001","role":"authenticated","app_metadata":{"role":"teacher_admin"}}';
set local role authenticated;
insert into storage.objects (bucket_id,name,owner_id,metadata)
values ('achievement-icons','aa000000-0000-4000-8000-000000000001.png',
        'ab000000-0000-4000-8000-000000000001','{"mimetype":"image/png","size":500}');
insert into app.achievements (achievement_id,name,description,metric,target,icon_type,icon_path)
values ('aa000000-0000-4000-8000-000000000001','Two lessons','Complete 2 lessons.','lessons_completed',
        2,'image','aa000000-0000-4000-8000-000000000001.png')
on conflict (achievement_id) do nothing;
select throws_ok($$insert into app.achievements (name,description,metric,target,icon_type,icon_path)
values ('Missing','Missing image.','lessons_completed',2,'image','aa000000-0000-4000-8000-000000000002.png')$$,
  '23514', null, 'A missing image cannot be published');
select ok(not has_column_privilege('authenticated','app.achievements','icon_object_id','insert')
          and not has_column_privilege('authenticated','app.achievements','icon_object_id','select'),
          'Only the binding trigger can write or access the internal object ID');
select throws_ok('select * from app.own_achievement_progress()', '42501', null,
                 'A teacher cannot request learner awards');
reset role;
select is((select icon_object_id from app.achievements where achievement_id='aa000000-0000-4000-8000-000000000001'),
          (select id from storage.objects where bucket_id='achievement-icons' and name='aa000000-0000-4000-8000-000000000001.png'),
          'Publication binds the stable Storage object primary key');
-- Current Storage releases can reject direct SQL deletion before checking
-- foreign keys. Verify the restrictive object-ID constraint on every release.
select ok(exists (
  select 1
  from pg_constraint c
  join pg_attribute child on child.attrelid=c.conrelid and child.attname='icon_object_id'
  join pg_attribute parent on parent.attrelid=c.confrelid and parent.attname='id'
  where c.conrelid='app.achievements'::regclass
    and c.confrelid='storage.objects'::regclass
    and c.contype='f' and c.confdeltype='r'
    and c.conkey=array[child.attnum] and c.confkey=array[parent.attnum]
), 'A published Storage object has a restrictive foreign key');
select is((select count(*) from app.student_achievements where student_id='ab000000-0000-4000-8000-000000000002'
           and achievement_id='aa000000-0000-4000-8000-000000000001'), 1::bigint,
          'Publishing backfills existing evidence immediately');

update app.competency_progress set current_score=62, mastery_band='Developing'
where student_id='ab000000-0000-4000-8000-000000000002';
set local request.jwt.claims = '{"sub":"ab000000-0000-4000-8000-000000000002","role":"authenticated","app_metadata":{"role":"student"}}';
set local role authenticated;
select is((select count(*) from app.own_achievement_progress() where earned_at is not null),
          6::bigint, 'Earned awards survive a later decline in progress');
select is((select count(*) from app.own_achievement_progress() where earned_at is not null),
          6::bigint, 'Reconciliation cannot duplicate awards');
select throws_ok($$insert into app.achievements (name,description,metric,target,icon_type,icon_key)
values ('Mine','My rule','path_completed',1,'builtin','flag')$$, '42501', null, 'Learners cannot publish');
select ok(not has_table_privilege('authenticated','app.student_achievements','insert'),
          'A learner cannot grant an award');
set local request.jwt.claims = '{"sub":"ab000000-0000-4000-8000-000000000003","role":"authenticated","app_metadata":{"role":"student"}}';
select is((select count(*) from app.own_achievement_progress() where earned_at is not null),
          0::bigint, 'Another learner cannot inherit these awards');
select is((select count(*) from app.student_achievements), 0::bigint, 'Award rows are private');
select * from finish();
rollback;
