-- Tables for everything in docs/data-model.md. Safe to run more than once.

create table if not exists learner (
  id serial primary key,
  email text not null unique,                -- stored lower-case
  password_hash text not null,               -- bcrypt, never the password itself (N8)
  name text not null,
  time_zone text not null,                   -- read from the browser once at sign-up (A19)
  career_note text,                          -- optional, only used for the AI suggestion
  password_reset_hash text,                  -- sha-256 of the emailed reset value, empty unless asked for
  password_reset_expires_at timestamptz,
  created_at timestamptz not null default now()
);

-- Account settings (added 2026-12-12). "add column if not exists" also updates a database made before them.
alter table learner add column if not exists phone_number text;   -- optional, only shown in settings; nothing is sent to it
alter table learner add column if not exists theme text not null default 'light' check (theme in ('light', 'dark'));

create table if not exists goal (
  id serial primary key,
  learner_id integer not null references learner(id) on delete cascade,
  target text not null,
  goal_type text not null check (goal_type in ('exam', 'self_set')),
  deadline date not null,                    -- passes at the end of this date, in the learner's timezone (R13)
  start_time timestamptz,                    -- empty until the chosen person confirms (A17)
  status text not null default 'waiting' check (status in ('waiting', 'active', 'completed', 'ended')),
  picked_task_id integer,                    -- the learner's own next-step pick (R7)
  created_at timestamptz not null default now()
);

-- One active or waiting goal per learner (R2, A2).
create unique index if not exists goal_one_open_per_learner
  on goal (learner_id) where status in ('waiting', 'active');

create table if not exists task (
  id serial primary key,
  goal_id integer not null references goal(id) on delete cascade,
  title text not null,
  position integer not null,
  completed_at timestamptz                   -- exact time of the tick, never typed in (R9, N4)
);

create index if not exists task_goal on task (goal_id, position);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'goal_picked_task_fk') then
    alter table goal add constraint goal_picked_task_fk
      foreign key (picked_task_id) references task(id) on delete set null;
  end if;
end $$;

create table if not exists chosen_person (
  id serial primary key,
  goal_id integer not null unique references goal(id) on delete cascade,   -- at most one current person per goal
  name text not null,
  email text not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'stopped')),
  link_value text not null unique            -- private value in the confirm and stop links
);

create table if not exists email_record (
  id serial primary key,
  goal_id integer not null references goal(id) on delete cascade,
  recipient_kind text not null check (recipient_kind in ('learner', 'chosen_person')),
  recipient_email text not null,
  email_kind text not null check (email_kind in ('warning', 'missed_deadline')),
  period_start timestamptz,                  -- the last tick, or the goal's start, the 48-hour blocks count from
  period_number integer,                     -- 1 = the first 48 hours, 2 = 96 hours, ...
  sent_at timestamptz not null,
  -- The same person never gets two emails about the same goal and period (N5).
  constraint email_record_once unique nulls not distinct
    (goal_id, recipient_kind, recipient_email, email_kind, period_start, period_number)
);

-- Login sessions, kept by connect-pg-simple so a learner stays logged in across restarts.
create table if not exists login_session (
  sid varchar not null primary key,
  sess json not null,
  expire timestamp(6) not null
);

create index if not exists login_session_expire on login_session (expire);
