-- A long chat is summarised, and the model continues from the summary. Earlier rows stay for the user to read.
alter table public.messages add column starts_context boolean not null default false;
