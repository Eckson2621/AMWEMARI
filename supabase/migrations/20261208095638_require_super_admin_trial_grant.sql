-- New AMWEMARI accounts must wait for an explicit Super Admin trial grant.
-- Existing approved trial records are intentionally preserved.
drop trigger if exists trg_amwemari_auto_trial_after_signup on auth.users;
