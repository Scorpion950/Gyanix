CREATE TABLE public.youtube_integration (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  encrypted_key text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.youtube_integration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.youtube_integration FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.youtube_integration TO service_role;

NOTIFY pgrst, 'reload schema';
