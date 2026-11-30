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

-- Atomic multi-table operations used by the Express backend.
CREATE OR REPLACE FUNCTION public.ts_create_complaint(
  p_id TEXT,
  p_request_id TEXT,
  p_username TEXT,
  p_note TEXT,
  p_created_at TIMESTAMPTZ,
  p_sent_to_panchayat BOOLEAN DEFAULT FALSE
) RETURNS public.ts_complaints
LANGUAGE plpgsql
AS $$
DECLARE
  v_req public.ts_requests;
  v_comp public.ts_complaints;
BEGIN
  SELECT * INTO v_req
  FROM public.ts_requests
  WHERE id = p_request_id AND username = p_username
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_req.complaint_at IS NOT NULL THEN
    RAISE EXCEPTION 'A complaint already exists for this request' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.ts_complaints (id, request_id, username, note, created_at, sent_to_panchayat)
  VALUES (p_id, p_request_id, p_username, p_note, p_created_at, p_sent_to_panchayat)
  RETURNING * INTO v_comp;

  UPDATE public.ts_requests
  SET complaint_at = p_created_at
  WHERE id = p_request_id;

  RETURN v_comp;
END;
$$;

CREATE OR REPLACE FUNCTION public.ts_add_visit(
  p_username TEXT,
  p_visit JSONB
) RETURNS public.ts_users
LANGUAGE plpgsql
AS $$
DECLARE
  v_user public.ts_users;
  v_req public.ts_requests;
  v_request_id TEXT := NULLIF(p_visit->>'requestId', '');
  v_created_at TIMESTAMPTZ := (p_visit->>'createdAt')::TIMESTAMPTZ;
  v_mother_cond TEXT := NULLIF(p_visit->>'motherCondition', '');
  v_baby_cond TEXT := NULLIF(p_visit->>'babyCondition', '');
BEGIN
  SELECT * INTO v_user
  FROM public.ts_users
  WHERE role = 'mother' AND username = p_username
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mother not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_request_id IS NOT NULL THEN
    SELECT * INTO v_req
    FROM public.ts_requests
    WHERE id = v_request_id AND username = p_username
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Request not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_req.visited_at IS NOT NULL THEN
      RAISE EXCEPTION 'A visit has already been recorded' USING ERRCODE = '23505';
    END IF;

    UPDATE public.ts_requests
    SET visited_at = v_created_at
    WHERE id = v_request_id;
  END IF;

  UPDATE public.ts_users
  SET hist = COALESCE(hist, '[]'::jsonb) || jsonb_build_array(p_visit),
      mother_condition = COALESCE(v_mother_cond, mother_condition),
      baby_condition = COALESCE(v_baby_cond, baby_condition),
      current_condition_updated_at = v_created_at,
      visit_draft = NULL
  WHERE role = 'mother' AND username = p_username
  RETURNING * INTO v_user;

  RETURN v_user;
END;
$$;

REVOKE ALL ON FUNCTION public.ts_create_complaint(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ts_add_visit(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ts_create_complaint(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN) TO service_role;
GRANT EXECUTE ON FUNCTION public.ts_add_visit(TEXT, JSONB) TO service_role;
