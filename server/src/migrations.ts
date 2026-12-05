/**
 * Versioned schema migrations. Never edit a migration that has shipped:
 * append a new entry instead. Each runs inside a transaction.
 */
export const migrations: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE members (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#6366f1',
  avatar TEXT NOT NULL DEFAULT '🙂',
  photo TEXT,
  birthday TEXT,
  role TEXT NOT NULL DEFAULT 'adult' CHECK (role IN ('admin','adult','child')),
  password_hash TEXT,
  pin_hash TEXT,
  points INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE devices (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  profile TEXT NOT NULL DEFAULT '{}',
  read_only INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_seen INTEGER,
  user_agent TEXT
);

CREATE TABLE pairing_codes (
  code TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
  elevated_member_id INTEGER,
  elevated_until INTEGER,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  user_agent TEXT,
  ip TEXT
);

CREATE TABLE layouts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  preset TEXT,
  widgets TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE calendar_accounts (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  secret TEXT,
  status TEXT NOT NULL DEFAULT 'ok',
  last_sync_at INTEGER,
  last_error TEXT,
  next_sync_at INTEGER,
  fail_count INTEGER NOT NULL DEFAULT 0,
  sync_interval_min INTEGER NOT NULL DEFAULT 10,
  created_at INTEGER NOT NULL
);

CREATE TABLE calendars (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES calendar_accounts(id) ON DELETE CASCADE,
  remote_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#3b82f6',
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  read_only INTEGER NOT NULL DEFAULT 0,
  privacy TEXT NOT NULL DEFAULT 'household' CHECK (privacy IN ('household','busy','private')),
  allowed_members TEXT NOT NULL DEFAULT '[]',
  hidden_devices TEXT NOT NULL DEFAULT '[]',
  kind TEXT NOT NULL DEFAULT 'normal',
  sync_state TEXT NOT NULL DEFAULT '{}',
  UNIQUE (account_id, remote_id)
);

CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  uid TEXT NOT NULL,
  instance_key TEXT NOT NULL DEFAULT '',
  master_ref TEXT,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  location TEXT,
  start_at INTEGER NOT NULL,
  end_at INTEGER NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 0,
  rrule TEXT,
  exdates TEXT NOT NULL DEFAULT '[]',
  recurring INTEGER NOT NULL DEFAULT 0,
  member_ids TEXT NOT NULL DEFAULT '[]',
  reminder_min INTEGER,
  etag TEXT,
  href TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE (calendar_id, uid, instance_key)
);
CREATE INDEX events_range ON events (start_at, end_at);

CREATE TABLE tasks (
  id INTEGER PRIMARY KEY,
  parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  due_date TEXT,
  due_time TEXT,
  priority INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  recurrence TEXT,
  completed_at INTEGER,
  completed_by INTEGER,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE chores (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '✨',
  notes TEXT,
  member_ids TEXT NOT NULL DEFAULT '[]',
  recurrence TEXT NOT NULL DEFAULT '{"freq":"daily"}',
  points INTEGER NOT NULL DEFAULT 1,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  start_date TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE chore_completions (
  id INTEGER PRIMARY KEY,
  chore_id INTEGER NOT NULL REFERENCES chores(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done','pending')),
  points INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER NOT NULL,
  approved_by INTEGER,
  UNIQUE (chore_id, member_id, date)
);

CREATE TABLE rewards (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎁',
  cost INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE reward_redemptions (
  id INTEGER PRIMARY KEY,
  reward_id INTEGER REFERENCES rewards(id) ON DELETE SET NULL,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  cost INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  kind TEXT NOT NULL DEFAULT 'sticky' CHECK (kind IN ('sticky','long','announcement')),
  category TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  author_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  private INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE lists (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🛒',
  kind TEXT NOT NULL DEFAULT 'grocery',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE list_items (
  id INTEGER PRIMARY KEY,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity TEXT,
  category TEXT,
  checked INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER,
  added_by INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE item_history (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  uses INTEGER NOT NULL DEFAULT 0,
  last_used INTEGER NOT NULL
);

CREATE TABLE recipes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  prep_min INTEGER,
  cook_min INTEGER,
  servings INTEGER,
  image TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  source_url TEXT,
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE meal_plan (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner','snack')),
  recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  notes TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX meal_plan_date ON meal_plan (date);

CREATE TABLE timers (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  ends_at INTEGER,
  remaining_ms INTEGER,
  state TEXT NOT NULL CHECK (state IN ('running','paused','done','dismissed')),
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE timer_presets (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE countdowns (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🎉',
  color TEXT NOT NULL DEFAULT '#f59e0b',
  created_at INTEGER NOT NULL
);

CREATE TABLE reminders (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🔔',
  category TEXT NOT NULL DEFAULT 'custom',
  recurrence TEXT NOT NULL,
  start_date TEXT NOT NULL,
  notes TEXT,
  last_done TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE contacts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  category TEXT NOT NULL DEFAULT 'general',
  notes TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE albums (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  album_id INTEGER REFERENCES albums(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'upload',
  source_path TEXT,
  width INTEGER,
  height INTEGER,
  bytes INTEGER NOT NULL DEFAULT 0,
  taken_at INTEGER,
  favorite INTEGER NOT NULL DEFAULT 0,
  caption TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE smart_tiles (
  id INTEGER PRIMARY KEY,
  entity_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  room TEXT,
  icon TEXT,
  sensitive INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE activity (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  member_id INTEGER,
  kind TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX activity_ts ON activity (ts);
`,
  },
  {
    version: 2,
    name: 'personal calendar accounts',
    sql: `
ALTER TABLE calendar_accounts ADD COLUMN owner_member_id INTEGER REFERENCES members(id) ON DELETE CASCADE;
ALTER TABLE calendar_accounts ADD COLUMN default_privacy TEXT NOT NULL DEFAULT 'household';
CREATE INDEX calendar_accounts_owner ON calendar_accounts (owner_member_id);
`,
  },
];
