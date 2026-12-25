-- The schema has an `add_media` of its own now, which takes everything this one did.
drop function server.add_media(text, int, int, float8, uuid);
update act set fn = p.oid::regprocedure from pg_proc p where act.name = 'add_media' and p.proname = 'add_media' and p.pronamespace = 'public'::regnamespace;
