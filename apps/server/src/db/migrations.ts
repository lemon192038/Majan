/** マイグレーション。既存の項目は書き換えず、末尾に追記すること。 */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'initial',
    sql: `
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id TEXT NOT NULL UNIQUE,
  friend_code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE INDEX idx_accounts_name ON accounts(display_name);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE profiles (
  account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
  main_character_id TEXT,
  main_costume_id TEXT,
  favorite_ids TEXT NOT NULL DEFAULT '[]',
  support_ids TEXT NOT NULL DEFAULT '[]',
  title_id TEXT, frame_id TEXT, background_id TEXT, tile_skin_id TEXT, table_id TEXT,
  bio TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT '{}',
  dm_policy TEXT NOT NULL DEFAULT 'friends',
  settings TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
CREATE TABLE currency_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  currency TEXT NOT NULL DEFAULT 'CC',
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  transaction_type TEXT NOT NULL,
  reference_id TEXT,
  idempotency_key TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(account_id, idempotency_key)
);
CREATE INDEX idx_ledger_account ON currency_ledger(account_id, id);
CREATE TABLE inventory (
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  acquired_at INTEGER NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY(account_id, item_type, item_id)
);
CREATE TABLE gacha_state (
  account_id INTEGER NOT NULL,
  pool TEXT NOT NULL,
  since_lr INTEGER NOT NULL DEFAULT 0,
  since_ur INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, pool)
);
CREATE TABLE gacha_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  banner_id TEXT NOT NULL,
  result_items TEXT NOT NULL,
  pull_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  players INTEGER NOT NULL,
  length TEXT NOT NULL,
  rule_config TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE TABLE match_players (
  match_id TEXT NOT NULL REFERENCES matches(id),
  seat INTEGER NOT NULL,
  account_id INTEGER,
  cpu_config TEXT,
  character_id TEXT,
  display_name TEXT NOT NULL,
  starting_points INTEGER NOT NULL,
  final_points INTEGER,
  final_score REAL,
  rank INTEGER,
  stats TEXT,
  PRIMARY KEY(match_id, seat)
);
CREATE INDEX idx_mp_account ON match_players(account_id);
CREATE TABLE replays (
  match_id TEXT PRIMARY KEY REFERENCES matches(id),
  replay_version INTEGER NOT NULL,
  event_data TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE rank_profiles (
  account_id INTEGER NOT NULL,
  players INTEGER NOT NULL,
  season_id TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 0,
  points INTEGER NOT NULL DEFAULT 0,
  peak_tier INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id, players, season_id)
);
CREATE TABLE friend_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE TABLE friendships (
  account_id INTEGER NOT NULL,
  friend_account_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, friend_account_id)
);
CREATE TABLE blocks (
  account_id INTEGER NOT NULL,
  blocked_account_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, blocked_account_id)
);
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  evidence_reference TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  sender_id INTEGER NOT NULL,
  message_type TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  moderation_status TEXT NOT NULL DEFAULT 'ok'
);
CREATE INDEX idx_messages_conv ON messages(conversation_id, id);
CREATE TABLE user_missions (
  account_id INTEGER NOT NULL,
  mission_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  claimed_at INTEGER,
  PRIMARY KEY(account_id, mission_id, period_key)
);
CREATE TABLE login_bonus (
  account_id INTEGER NOT NULL,
  date_key TEXT NOT NULL,
  cycle_day INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, date_key)
);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_notif_account ON notifications(account_id, id);
CREATE TABLE announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE learn_progress (
  account_id INTEGER NOT NULL,
  lesson_id TEXT NOT NULL,
  completed_at INTEGER NOT NULL,
  PRIMARY KEY(account_id, lesson_id)
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target_id INTEGER,
  detail TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`,
  },
  {
    id: 2,
    name: 'blue_table_default',
    sql: `
INSERT OR IGNORE INTO inventory (account_id, item_type, item_id, acquired_at, source)
  SELECT id, 'table', 'table_blue', CAST(strftime('%s','now') AS INTEGER) * 1000, 'initial' FROM accounts;
UPDATE profiles SET table_id = 'table_blue' WHERE table_id = 'table_green' OR table_id IS NULL;
`,
  },
];
