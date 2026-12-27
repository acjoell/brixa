CREATE FUNCTION public.google_ordinary() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
 IF NEW.status='active' AND NEW.password_hash IS NOT NULL AND EXISTS (SELECT FROM public.initial_administrator WHERE user_id<>NEW.id)
 THEN RAISE EXCEPTION 'Local method unavailable'; END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER google_ordinary BEFORE INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION public.google_ordinary();
