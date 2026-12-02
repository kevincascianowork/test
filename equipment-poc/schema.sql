CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, name TEXT NOT NULL, serial TEXT NOT NULL, category TEXT NOT NULL, holder TEXT, condition TEXT NOT NULL DEFAULT 'Good', UNIQUE(name,serial));
CREATE INDEX IF NOT EXISTS serial_idx ON assets(serial);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES assets(id), actor TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER IF NOT EXISTS immutable_events_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'History is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_events_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'History is immutable'); END;
INSERT OR IGNORE INTO assets(id,name,serial,category) VALUES ('demo-1','Mirrorless camera A','DEMO001234','Camera'),('demo-2','24–70mm lens','DEMO004567','Lens'),('demo-3','Wireless microphone','DEMO008901','Audio'),('demo-4','Tripod','DEMO000042','Support'),('demo-5','Camera body B','DEMO000123','Camera');
CREATE TABLE IF NOT EXISTS live_assets(id TEXT PRIMARY KEY, name TEXT NOT NULL, serial TEXT NOT NULL, category TEXT NOT NULL, holder TEXT, condition TEXT NOT NULL DEFAULT 'Good', UNIQUE(name,serial));
CREATE INDEX IF NOT EXISTS live_serial_idx ON live_assets(serial);
CREATE TABLE IF NOT EXISTS live_events(id TEXT PRIMARY KEY, asset_id TEXT NOT NULL REFERENCES live_assets(id), actor TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TRIGGER IF NOT EXISTS live_events_no_update BEFORE UPDATE ON live_events BEGIN SELECT RAISE(ABORT,'History is immutable'); END;
CREATE TRIGGER IF NOT EXISTS live_events_no_delete BEFORE DELETE ON live_events BEGIN SELECT RAISE(ABORT,'History is immutable'); END;
CREATE TABLE IF NOT EXISTS live_sessions(token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts(ip_hash TEXT PRIMARY KEY, count INTEGER NOT NULL, window INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS live_vision_refs (
 id TEXT PRIMARY KEY,
 asset_id TEXT NOT NULL REFERENCES live_assets(id),
 model TEXT NOT NULL,
 vector TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS live_vision_asset_idx ON live_vision_refs(asset_id);
