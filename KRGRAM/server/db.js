import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import 'dotenv/config';

const dbPath = path.resolve(process.env.DB_PATH || './server/data/krgram.sqlite');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });
export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY, email TEXT UNIQUE, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
 password_hash TEXT, bio TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
 kind TEXT NOT NULL DEFAULT 'personal' CHECK(kind IN ('personal','club','bot')),
 private INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0,
 dm_setting TEXT NOT NULL DEFAULT 'mutual' CHECK(dm_setting IN ('mutual','nobody')),
 avatar_id TEXT, banned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS follows (follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'accepted' CHECK(status IN ('accepted','pending')), created_at INTEGER NOT NULL, PRIMARY KEY(follower_id,following_id), CHECK(follower_id<>following_id));
CREATE INDEX IF NOT EXISTS follows_following_idx ON follows(following_id,status);
CREATE TABLE IF NOT EXISTS close_friends (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(user_id,friend_id), CHECK(user_id<>friend_id));
CREATE TABLE IF NOT EXISTS blocks (blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY(blocker_id,blocked_id));
CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, filename TEXT NOT NULL, type TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('post','reel','story')),
 caption TEXT NOT NULL DEFAULT '', media_id TEXT NOT NULL REFERENCES media(id),
 visibility TEXT NOT NULL CHECK(visibility IN ('public','followers','close')),
 created_at INTEGER NOT NULL, expires_at INTEGER, removed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS posts_kind_idx ON posts(kind,created_at DESC);
CREATE TABLE IF NOT EXISTS likes (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(user_id,post_id));
CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE, content TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, receiver_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS messages_pair_idx ON messages(sender_id,receiver_id,created_at);
CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 post_id TEXT REFERENCES posts(id) ON DELETE CASCADE, target_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 reason TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','closed')), created_at INTEGER NOT NULL,
 CHECK (post_id IS NOT NULL OR target_id IS NOT NULL)
);
`);
export const now = () => Date.now();
export const uid = () => crypto.randomUUID();
export const one = (sql, ...args) => db.prepare(sql).get(...args);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export function safeUser(u) {
 if (!u) return null;
 return { id:u.id, username:u.username, display_name:u.display_name, bio:u.bio, role:u.role, kind:u.kind,
 private:!!u.private, verified:!!u.verified, dm_setting:u.dm_setting, avatar_id:u.avatar_id, created_at:u.created_at };
}
export function initSeed() {
 const bots = [
  ['krgram_helper','KRGRAM 도우미','KRGRAM의 자동화 계정입니다. 새 소식과 사용법을 알려드려요.'],
  ['diamond_bot','다이아몬드 봇','야구를 좋아하는 KRGRAM 공식 봇 ⚾'],
  ['dugout_bot','더그아웃 봇','더그아웃에서 응원하는 자동화 계정입니다.']
 ];
 db.transaction(() => {
  for (const [username,name,bio] of bots) {
   if (!one('SELECT id FROM users WHERE username=?',username)) {
    run('INSERT INTO users(id,email,username,display_name,password_hash,bio,role,kind,verified,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', uid(),null,username,name,null,bio,'user','bot',0,now());
   }
  }
 })();
 const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
 const password = process.env.ADMIN_PASSWORD;
 if (email && password && password!=='REPLACE_WITH_A_LONG_RANDOM_PASSWORD' && password.length>=16) {
  const existing = one('SELECT * FROM users WHERE email=?',email);
  if (!existing) {
   let username='krgram_admin';
   while(one('SELECT 1 FROM users WHERE username=?',username)) username=`admin_${crypto.randomBytes(3).toString('hex')}`;
   run('INSERT INTO users(id,email,username,display_name,password_hash,bio,role,kind,created_at) VALUES(?,?,?,?,?,?,?,?,?)', uid(), email, username,'KRGRAM 관리자',bcrypt.hashSync(password,12),'KRGRAM 운영팀','admin','personal',now());
   console.log('KRGRAM: 관리자 계정 초기 생성 완료 (비밀번호 출력 안 함)');
  }
 }
}
