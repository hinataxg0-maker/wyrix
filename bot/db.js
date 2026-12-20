import Database from 'better-sqlite3';
export const db=new Database(process.env.WYRIX_DB_PATH || 'wyrix.db');
db.pragma('journal_mode = WAL');
db.exec(`CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, actor TEXT, action TEXT, detail TEXT, time TEXT DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS licenses(hash TEXT PRIMARY KEY, label TEXT, revoked INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS scripts(name TEXT PRIMARY KEY,url TEXT); CREATE TABLE IF NOT EXISTS giveaways(id TEXT PRIMARY KEY,channel TEXT,ends INTEGER,prize TEXT,done INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS entries(id TEXT,user TEXT,PRIMARY KEY(id,user)); CREATE TABLE IF NOT EXISTS tickets(channel TEXT PRIMARY KEY,user TEXT,guild TEXT);`);

if(!db.prepare('PRAGMA table_info(giveaways)').all().some(c=>c.name==='winner'))db.exec('ALTER TABLE giveaways ADD COLUMN winner TEXT');
db.exec('CREATE TABLE IF NOT EXISTS warnings(id INTEGER PRIMARY KEY, guild TEXT NOT NULL, target TEXT NOT NULL, actor TEXT NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL)');
