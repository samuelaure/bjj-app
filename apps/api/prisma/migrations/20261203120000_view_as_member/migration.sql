-- "View as member" is a property of one session (staff who also train): see AuthService.
-- auth_session has no RLS by design and bjj_app's UPDATE on it is table-wide.
ALTER TABLE "auth_session" ADD COLUMN "view_as_member" BOOLEAN NOT NULL DEFAULT false;
