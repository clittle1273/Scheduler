-- Proposed migration only. Not executed. Review and apply only to the approved staging project first.
CREATE TABLE public.prh_schedule_notifications (
 archive_id text NOT NULL CHECK (archive_id ~ '^pub_[0-9]{1,20}$'),
 physician_id text NOT NULL,
 snapshot text NOT NULL CHECK (snapshot ~ '^[0-9a-f]{64}$'),
 recipient_email text NOT NULL,
 status text NOT NULL CHECK (status IN ('sending','accepted','rejected','uncertain')),
 attempt_id uuid NOT NULL,
 requested_by text NOT NULL CHECK (requested_by IN ('CL','JL')),
 provider_id text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (archive_id, physician_id),
 UNIQUE (archive_id, recipient_email)
);
ALTER TABLE public.prh_schedule_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prh_schedule_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.prh_schedule_notifications TO service_role;
-- No public client policy. No schedule-state data or existing RLS is modified.

-- Separate email-only directory. No app membership or login access is created.
CREATE TABLE public.prh_schedule_email_recipients (
 id text PRIMARY KEY CHECK (id ~ '^extra_[0-9a-f]{64}$'),
 email text UNIQUE NOT NULL,
 label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
 scope text NOT NULL CHECK (scope IN ('master','individual')),
 locum_id text NOT NULL DEFAULT '',
 initials text NOT NULL DEFAULT '',
 identity_key text NOT NULL DEFAULT '',
 active boolean NOT NULL DEFAULT true,
 updated_by text NOT NULL CHECK (updated_by IN ('CL','JL')),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((scope='master' AND locum_id='' AND initials='' AND identity_key='') OR
 (scope='individual' AND locum_id ~ '^LOC[1-4]$' AND initials ~ '^[A-Z]{2,5}$' AND identity_key ~ '^[a-f0-9-]{36}$'))
);
ALTER TABLE public.prh_schedule_email_recipients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.prh_schedule_email_recipients FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.prh_schedule_email_recipients TO service_role;
