-- P1-T17 (1 of 2): the access_status value 'withdrawn' (spec/spec.py E access_status), for a request its
-- requester takes back before anyone decides it (F17). A value added by ALTER TYPE cannot be used in the
-- transaction that adds it, so it has its own migration, before 20261223180000_15_access_requests.sql,
-- which uses it. access_status is shared with setup_requests; nothing there uses the new value.
alter type public.access_status add value if not exists 'withdrawn';
