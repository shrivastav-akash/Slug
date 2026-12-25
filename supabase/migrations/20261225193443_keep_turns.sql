-- Turns outlive their project. The daily cap counts them, so deleting a project must not free up prompts.
alter table public.turns alter column project_id drop not null;
alter table public.turns drop constraint turns_project_id_fkey;
alter table public.turns add constraint turns_project_id_fkey foreign key (project_id) references public.projects on delete set null;
