ALTER TABLE oidc_attempts ADD COLUMN link_digest text, DROP CONSTRAINT oidc_purpose, ADD CONSTRAINT oidc_purpose CHECK ((purpose = 'login' AND user_id IS NULL AND session_hash IS NULL) OR (purpose IN ('link','first','verified') AND user_id IS NOT NULL AND session_hash IS NOT NULL) OR (purpose = 'enroll' AND session_hash IS NULL));
--> statement-breakpoint
ALTER TABLE users DROP CONSTRAINT active_local_method;
--> statement-breakpoint
CREATE FUNCTION public.guard_active_method() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE target uuid; account record;
BEGIN
 IF TG_TABLE_NAME = 'external_identities' THEN target := OLD.user_id;
 ELSE target := NEW.id; END IF;
 SELECT status,password_hash INTO account FROM public.users WHERE id=target FOR NO KEY UPDATE;
 IF account.status='active' AND coalesce(length(trim(account.password_hash)),0)=0
 AND (EXISTS(SELECT FROM public.initial_administrator WHERE user_id=target)
 OR NOT EXISTS(SELECT FROM public.external_identities WHERE user_id=target))
 THEN RAISE EXCEPTION 'Missing credential'; END IF;
 RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER guard_user AFTER INSERT OR UPDATE ON users FOR EACH ROW EXECUTE FUNCTION public.guard_active_method();
--> statement-breakpoint
CREATE TRIGGER guard_external AFTER DELETE OR UPDATE ON external_identities FOR EACH ROW EXECUTE FUNCTION public.guard_active_method();
