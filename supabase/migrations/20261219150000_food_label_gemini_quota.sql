BEGIN;

CREATE SCHEMA IF NOT EXISTS food_label_internal;
REVOKE ALL ON SCHEMA food_label_internal FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS food_label_internal.account_quota (
  account_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  quota_day date NOT NULL,
  daily_requests integer NOT NULL DEFAULT 0 CHECK (daily_requests >= 0),
  recent_requests timestamptz[] NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS food_label_internal.model_quota (
  quota_day date NOT NULL,
  model text NOT NULL CHECK (model IN ('flash', 'hydrogen')),
  requests integer NOT NULL CHECK (requests > 0),
  PRIMARY KEY (quota_day, model)
);

ALTER TABLE food_label_internal.account_quota ENABLE ROW LEVEL SECURITY;
ALTER TABLE food_label_internal.model_quota ENABLE ROW LEVEL SECURITY;

-- Reserve before contacting Gemini. Rejections do not spend either quota.
CREATE OR REPLACE FUNCTION public.reserve_food_label_request(
  p_account_id uuid, p_model text, p_model_daily_limit integer, p_account_daily_limit integer
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  requested_at timestamptz := clock_timestamp();
  request_day date := (requested_at AT TIME ZONE 'America/Los_Angeles')::date;
  account_day date;
  account_requests integer;
  recent timestamptz[];
BEGIN
  IF p_account_id IS NULL OR p_model IS NULL OR p_model NOT IN ('flash', 'hydrogen')
    OR p_model_daily_limit IS NULL OR p_model_daily_limit < 0
    OR p_account_daily_limit IS NULL OR p_account_daily_limit < 1 THEN
    RAISE EXCEPTION 'Parámetros de cuota inválidos' USING ERRCODE = '22023';
  END IF;

  IF p_model_daily_limit = 0 THEN RETURN 'model_limit'; END IF;

  IF p_model = 'flash' THEN
    INSERT INTO food_label_internal.account_quota (account_id, quota_day)
    VALUES (p_account_id, request_day)
    ON CONFLICT (account_id) DO NOTHING;

    SELECT quota_day, daily_requests, recent_requests
    INTO account_day, account_requests, recent
    FROM food_label_internal.account_quota
    WHERE account_id = p_account_id FOR UPDATE;

    IF account_day <> request_day THEN account_requests := 0; END IF;
    recent := ARRAY(
      SELECT hit FROM unnest(recent) AS hit WHERE hit > requested_at - interval '1 minute'
    );
    IF account_requests >= p_account_daily_limit OR cardinality(recent) >= 10 THEN
      RETURN 'account_limit';
    END IF;
  END IF;

  INSERT INTO food_label_internal.model_quota AS quota (quota_day, model, requests)
  VALUES (request_day, p_model, 1)
  ON CONFLICT (quota_day, model) DO UPDATE SET requests = quota.requests + 1
  WHERE quota.requests < p_model_daily_limit;
  IF NOT FOUND THEN RETURN 'model_limit'; END IF;

  IF p_model = 'flash' THEN
    UPDATE food_label_internal.account_quota
    SET quota_day = request_day, daily_requests = account_requests + 1,
        recent_requests = array_append(recent, requested_at)
    WHERE account_id = p_account_id;
  END IF;

  RETURN 'allowed';
END $$;

REVOKE ALL ON FUNCTION public.reserve_food_label_request(uuid, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_food_label_request(uuid, text, integer, integer) TO service_role;

COMMIT;
