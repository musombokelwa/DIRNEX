-- DIRNEX Relational Database Schema (SQLite)

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  city TEXT NOT NULL,
  phone TEXT NOT NULL,
  company_email TEXT NOT NULL DEFAULT 'contact@dirnex.cd',
  logo_url TEXT NOT NULL DEFAULT 'assets/images/dirnex.JPG',
  hero_height TEXT NOT NULL DEFAULT '560px',
  hero_position TEXT NOT NULL DEFAULT 'center center',
  card_image_height TEXT NOT NULL DEFAULT '230px',
  card_image_fit TEXT NOT NULL DEFAULT 'cover',
  card_image_position TEXT NOT NULL DEFAULT 'center center',
  about_image_height TEXT NOT NULL DEFAULT '380px',
  seo_title TEXT NOT NULL,
  seo_description TEXT NOT NULL,
  footer_description TEXT NOT NULL,
  footer_copyright TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cms_blocks (
  page_id TEXT NOT NULL,
  block_key TEXT NOT NULL,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  value TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (page_id, block_key)
);

CREATE TABLE IF NOT EXISTS pages (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  icon TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  image TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  link_url TEXT NOT NULL DEFAULT '',
  points TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS realisations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL,
  year TEXT NOT NULL,
  image TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS actualites (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  date TEXT NOT NULL,
  image TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  client TEXT NOT NULL,
  contact_ref TEXT NOT NULL,
  service TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  budget TEXT NOT NULL,
  message TEXT NOT NULL,
  dek_wrapped TEXT
);

CREATE TABLE IF NOT EXISTS team (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  specialty TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  author TEXT NOT NULL,
  company TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5,
  published INTEGER NOT NULL DEFAULT 1,
  quote TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  username TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_codes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_label TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Actif',
  review_url TEXT NOT NULL DEFAULT '',
  qr_svg TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS review_attempts (
  code TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  time TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gallery (
  file TEXT PRIMARY KEY,
  label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS site_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  page TEXT NOT NULL,
  visited_at INTEGER NOT NULL,
  visit_date TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_site_visits_at ON site_visits(visited_at);
CREATE INDEX IF NOT EXISTS idx_site_visits_date ON site_visits(visit_date);

CREATE TABLE IF NOT EXISTS trash (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_table TEXT NOT NULL,
  item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  deleted_ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS quote_replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id TEXT NOT NULL,
  from_email TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  mail_status TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  dek_wrapped TEXT
);
