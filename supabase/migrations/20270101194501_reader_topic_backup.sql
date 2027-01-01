alter table reader_archive.before_operator_filter
  add column if not exists topic_hints jsonb not null default '[]'::jsonb;
