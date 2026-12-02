-- Provider-neutral classroom policy for Gemini. Preserve the effective legacy
-- value and its author/timestamps, and never replace a newer policy decision.
insert into app.system_settings (
  setting_key, setting_value, updated_by, updated_by_role, updated_at, created_at
)
select
  'features.ai_advisory', setting_value, updated_by, updated_by_role, updated_at, created_at
from app.system_settings
where setting_key in (
  'features.groq_advisory', 'features.groq_enabled', 'features.groq_feedback_enabled'
)
order by case setting_key
  when 'features.groq_advisory' then 1
  when 'features.groq_enabled' then 2
  else 3
end
limit 1
on conflict (setting_key) do nothing;

-- The same restricted boolean gateway as before: learners cannot read settings.
-- SECURITY DEFINER is required to read this one policy from the private table;
-- it returns only a boolean, checks account status, and has an empty search path.
create or replace function app.ai_advisory_enabled()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value jsonb;
begin
  if not app.is_active_account() then
    return false;
  end if;

  select system_settings.setting_value
  into v_value
  from app.system_settings
  where system_settings.setting_key in (
    'features.ai_advisory',
    'features.groq_advisory',
    'features.groq_enabled',
    'features.groq_feedback_enabled'
  )
  order by case system_settings.setting_key
    when 'features.ai_advisory' then 1
    when 'features.groq_advisory' then 2
    when 'features.groq_enabled' then 3
    else 4
  end
  limit 1;

  return coalesce(jsonb_typeof(v_value) = 'boolean' and v_value = 'true'::jsonb, false);
end;
$$;

comment on function app.ai_advisory_enabled() is
  'Whether classroom policy permits optional AI advice for an active caller. Reveals only a boolean; defaults to false.';

revoke all on function app.ai_advisory_enabled() from public, anon;
grant execute on function app.ai_advisory_enabled() to authenticated, service_role;
