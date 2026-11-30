-- ThayiSakhi Supabase schema
-- Run this once in your Supabase project's SQL Editor.

CREATE TABLE IF NOT EXISTS public.ts_users (
  role TEXT NOT NULL CHECK (role IN ('asha', 'mother')),
  username TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  name_en TEXT,
  asha_username TEXT,
  asha_phone TEXT,
  stage TEXT CHECK (stage IS NULL OR stage IN ('pregnant', 'postpartum')),
  day INTEGER,
  pregnancy_months INTEGER,
  pregnancy_days INTEGER,
  delivery_days INTEGER,
  baby_months INTEGER,
  baby_days INTEGER,
  mother_condition TEXT,
  baby_condition TEXT,
  current_condition_updated_at TIMESTAMPTZ,
  login_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  password_hash TEXT,
  password_salt TEXT,
  ref BOOLEAN NOT NULL DEFAULT FALSE,
  hist JSONB NOT NULL DEFAULT '[]'::jsonb,
  visit_draft JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role, username)
);

CREATE INDEX IF NOT EXISTS idx_ts_users_asha_roster
  ON public.ts_users (role, asha_username);

CREATE TABLE IF NOT EXISTS public.ts_requests (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  target TEXT NOT NULL CHECK (target IN ('mother', 'child', 'both')),
  description TEXT NOT NULL,
  symptoms JSONB NOT NULL DEFAULT '[]'::jsonb,
  facility TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('red', 'yel', 'grn')),
  visited_at TIMESTAMPTZ,
  complaint_at TIMESTAMPTZ,
  asha_response JSONB
);

CREATE INDEX IF NOT EXISTS idx_ts_requests_username_created
  ON public.ts_requests (username, created_at DESC);

CREATE TABLE IF NOT EXISTS public.ts_complaints (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE REFERENCES public.ts_requests (id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  sent_to_panchayat BOOLEAN NOT NULL DEFAULT FALSE
);

-- Lock down direct browser access via the public anon key.
-- The Express backend connects with SUPABASE_SERVICE_ROLE_KEY, which bypasses RLS.
ALTER TABLE public.ts_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ts_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ts_complaints ENABLE ROW LEVEL SECURITY;
