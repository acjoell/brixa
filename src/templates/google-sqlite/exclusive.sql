CREATE TRIGGER google_ordinary_INSERT BEFORE INSERT ON users WHEN NEW.status='active' AND NEW.password_hash IS NOT NULL AND EXISTS(SELECT 1 FROM initial_administrator WHERE user_id<>NEW.id) BEGIN SELECT RAISE(ABORT,'Local method unavailable'); END;
--> statement-breakpoint
CREATE TRIGGER google_ordinary_UPDATE BEFORE UPDATE ON users WHEN NEW.status='active' AND NEW.password_hash IS NOT NULL AND EXISTS(SELECT 1 FROM initial_administrator WHERE user_id<>NEW.id) BEGIN SELECT RAISE(ABORT,'Local method unavailable'); END;
