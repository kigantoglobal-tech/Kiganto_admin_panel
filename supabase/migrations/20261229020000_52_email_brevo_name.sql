-- P5-BREVO (1 of 2): Brevo among the providers (QUESTIONS Q-03, the user, 28 Dec 2026). A file of its own: a new value of an
-- enum cannot be used in the transaction that adds it.
alter type public.provider add value if not exists 'brevo';
