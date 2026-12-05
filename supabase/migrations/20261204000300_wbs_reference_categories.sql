-- Keep existing types and values. The prefix separates user labels from predefined keys.
-- The trim set matches JavaScript's non-control whitespace; PostgreSQL already rejects NUL.
alter table public.wbs_references
  drop constraint wbs_references_type_check,
  add constraint wbs_references_type_check check (
    type in ('link', 'document', 'technical', 'asset', 'gameplay', 'code', 'video', 'other')
    or (
      starts_with(type, 'custom:')
      and char_length(type) between 8 and 87
      and type !~ U&'[\0001-\001F\007F-\009F]'
      and substring(type from 8) = btrim(
        substring(type from 8),
        U&'\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
      )
    )
  );
