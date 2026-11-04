import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { fileTypeFromBuffer } from 'file-type';
import {db,now,uid,one,all,run,safeUser,initSeed} from './db.js';
import 'dotenv/config';

const app=express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.NODE_ENV==='production' ? 1 : false);
const production=process.env.NODE_ENV==='production';
const publicOrigin=(process.env.PUBLIC_ORIGIN||'http://localhost:4000').replace(/\/$/,'');
const uploadDir=path.resolve(process.env.UPLOAD_DIR||'./server/uploads');
fs.mkdirSync(uploadDir,{recursive:true});
initSeed();
app.use(helmet({contentSecurityPolicy:production?undefined:false,crossOriginEmbedderPolicy:false}));
app.use(express.json({limit:'64kb'}));
app.use(cookieParser());
app.use('/api',rateLimit({windowMs:60_000,limit:180,standardHeaders:'draft-7',legacyHeaders:false}));
app.use('/api/auth',rateLimit({windowMs:15*60_000,limit:35,standardHeaders:'draft-7',legacyHeaders:false}));
app.use((req,res,next)=>{
 if(req.path.startsWith('/api/') && ['POST','PATCH','PUT','DELETE'].includes(req.method)) {
  // Custom header requires a CORS preflight in cross-origin browsers. No CORS authorization is provided.
  if(req.get('x-krgram-client')!=='web') return res.status(403).json({error:'요청 인증 헤더가 필요합니다.'});
  const origin=req.get('origin');
  if(origin) {
   const forwarded=`${req.protocol}://${req.get('host')}`;
   const allowed= production?new Set([publicOrigin]):new Set([publicOrigin,forwarded, 'http://localhost:5173','http://127.0.0.1:5173']);
   if(!allowed.has(origin)) return res.status(403).json({error:'올바르지 않은 요청 출처입니다.'});
  }
 }
 next();
});
const invalid=(res,msg='요청을 확인해주세요.',status=400)=>res.status(status).json({error:msg});
const emailRe=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const usernameRe=/^[a-z0-9_.]{3,24}$/;
const sessionAge=7*24*60*60*1000;
function issueSession(res,userId) {
 const token=crypto.randomBytes(32).toString('base64url');
 const digest=crypto.createHash('sha256').update(token).digest('hex');
 run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',digest,userId,now()+sessionAge);
 res.cookie('krgram_session',token,{httpOnly:true,secure:production,sameSite:'lax',maxAge:sessionAge,path:'/'});
}
function attachUser(req,res,next) {
 const token=req.cookies.krgram_session;
 if(token && token.length<256) {
  const digest=crypto.createHash('sha256').update(token).digest('hex');
  req.user=one(`SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND u.banned=0`,digest,now());
 }
 next();
}
app.use('/api',attachUser);
const auth=(req,res,next)=>req.user?next():invalid(res,'로그인이 필요합니다.',401);
const admin=(req,res,next)=>req.user?.role==='admin'?next():invalid(res,'관리자 전용입니다.',403);
const numeric=v=>Number.isInteger(v)&&v>=0;
const getUser=name=>one('SELECT * FROM users WHERE username=?',String(name||'').toLowerCase());
function blocked(a,b) {return !!one('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)',a,b,b,a);}
function follows(a,b){return !!one("SELECT 1 FROM follows WHERE follower_id=? AND following_id=? AND status='accepted'",a,b);}
function canViewProfile(viewer,owner){return viewer?.id===owner.id || (!blocked(viewer?.id||'',owner.id) && (!owner.private || (viewer && follows(viewer.id,owner.id))));}
function canViewPost(p,viewer){
 if(p.removed|| (p.kind==='story' && p.expires_at<=now())) return false;
 const owner=one('SELECT * FROM users WHERE id=?',p.user_id);
 if(!owner || owner.banned) return false;
 if(viewer?.id===p.user_id) return true;
 if(blocked(viewer?.id||'',p.user_id)) return false;
 if(owner.private && (!viewer || !follows(viewer.id,owner.id))) return false;
 if(p.visibility==='public') return true;
 if(!viewer || !follows(viewer.id,owner.id)) return false;
 if(p.visibility==='followers') return true;
 return !!one('SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?',p.user_id,viewer.id);
}
function getPostData(p,viewer){
 const owner=one('SELECT * FROM users WHERE id=?',p.user_id);
 return {id:p.id,user:safeUser(owner),kind:p.kind,caption:p.caption,media_id:p.media_id,visibility:p.visibility,created_at:p.created_at,expires_at:p.expires_at,
 media_type:one('SELECT type FROM media WHERE id=?',p.media_id)?.type,likes:one('SELECT COUNT(*) AS n FROM likes WHERE post_id=?',p.id).n,liked:viewer?!!one('SELECT 1 FROM likes WHERE post_id=? AND user_id=?',p.id,viewer.id):false,
 comments:one('SELECT COUNT(*) AS n FROM comments WHERE post_id=?',p.id).n};
}
app.get('/api/health',(req,res)=>res.json({ok:true,service:'KRGRAM'}));
app.get('/api/auth/me',(req,res)=>res.json({user:safeUser(req.user)}));
app.post('/api/auth/register',rateLimit({windowMs:60*60*1000,limit:12}),async(req,res)=>{
 const {password}=req.body||{};
 const email=String(req.body?.email||'').trim().toLowerCase();
 const username=String(req.body?.username||'').trim().toLowerCase();
 const display=String(req.body?.display_name||'').trim();
 const kind=req.body?.kind==='club'?'club':'personal';
 if(!usernameRe.test(username)||!emailRe.test(email)||display.length<1||display.length>40||typeof password!=='string'||password.length<10||password.length>128) return invalid(res,'아이디(영문 3~24자), 이메일, 이름(1~40자), 비밀번호(10자 이상)를 확인하세요.');
 if(one('SELECT id FROM users WHERE username=? OR email=?',username,email)) return invalid(res,'이미 사용 중인 아이디 또는 이메일입니다.',409);
 const id=uid();
 const pw=await bcrypt.hash(password,12);
 try{
  db.transaction(()=>{
   run('INSERT INTO users(id,email,username,display_name,password_hash,bio,role,kind,created_at) VALUES(?,?,?,?,?,?,?,?,?)',id,email,username,display,pw,'','user',kind,now());
   const bots=all("SELECT id FROM users WHERE kind='bot' LIMIT 3");
   for(const bot of bots)run('INSERT INTO follows(follower_id,following_id,status,created_at) VALUES(?,?,?,?)',bot.id,id,'accepted',now());
  })();
 } catch {return invalid(res,'이미 사용 중인 계정 정보입니다.',409);}
 issueSession(res,id);
 res.status(201).json({user:safeUser(one('SELECT * FROM users WHERE id=?',id))});
});
app.post('/api/auth/login',rateLimit({windowMs:15*60*1000,limit:12}),async(req,res)=>{
 const email=String(req.body?.login||'').trim().toLowerCase();
 const password=String(req.body?.password||'').slice(0,256);
 const u=one('SELECT * FROM users WHERE email=? OR username=?',email,email);
 // Dummy hash for timing uniformity.
 const dummy='$2a$12$q1Z8VG6N32aDWpQQ0x55B.LFbxv8aTEeNZBX2IbCmaF/o4jWkkF8G';
 const matches=await bcrypt.compare(password,u?.password_hash||dummy);
 if(!matches||!u||u.banned||u.kind==='bot')return invalid(res,'아이디 또는 비밀번호가 올바르지 않습니다.',401);
 issueSession(res,u.id);
 res.json({user:safeUser(u)});
});
app.get('/api/auth/export',auth,(req,res)=>{
 const id=req.user.id;
 const out={account:safeUser(req.user),follows:all('SELECT * FROM follows WHERE follower_id=? OR following_id=?',id,id),
  close_friends:all('SELECT * FROM close_friends WHERE user_id=?',id),posts:all('SELECT id,kind,caption,visibility,created_at FROM posts WHERE user_id=?',id),
  messages:all('SELECT sender_id,receiver_id,body,created_at FROM messages WHERE sender_id=? OR receiver_id=?',id,id)};
 res.set('Content-Disposition','attachment; filename="krgram-data.json"');res.json(out);
});
app.post('/api/auth/delete',auth,async(req,res)=>{
 const password=String(req.body?.password||'');
 if(!req.user.password_hash || !await bcrypt.compare(password,req.user.password_hash))return invalid(res,'비밀번호가 올바르지 않습니다.',403);
 if(req.user.role==='admin')return invalid(res,'유일한 관리자 계정은 이 화면에서 삭제할 수 없습니다.',403);
 const files=all('SELECT filename FROM media WHERE owner_id=?',req.user.id);
 db.transaction(()=>{run('DELETE FROM users WHERE id=?',req.user.id)})();
 for(const f of files){try{fs.unlinkSync(path.join(uploadDir,path.basename(f.filename)))}catch{}}
 res.clearCookie('krgram_session',{path:'/'});res.json({ok:true});
});
app.post('/api/auth/logout',(req,res)=>{
 const token=req.cookies.krgram_session;
 if(token)run('DELETE FROM sessions WHERE token_hash=?',crypto.createHash('sha256').update(token).digest('hex'));
 res.clearCookie('krgram_session',{path:'/'});res.json({ok:true});
});
app.get('/api/users/search',(req,res)=>{
 const q=String(req.query.q||'').trim().slice(0,40).toLowerCase();
 if(!q)return res.json({users:[]});
 const rows=all('SELECT * FROM users WHERE banned=0 AND (username LIKE ? OR display_name LIKE ?) LIMIT 30',`%${q}%`,`%${q}%`)
 .filter(u=>!req.user||!blocked(req.user.id,u.id)).map(safeUser);
 res.json({users:rows});
});
app.get('/api/users/suggest',(req,res)=>{
 const items=all('SELECT * FROM users WHERE banned=0 ORDER BY CASE WHEN kind=\'bot\' THEN 1 ELSE 0 END, created_at DESC LIMIT 40')
 .filter(u=>u.id!==req.user?.id && (!req.user||!blocked(req.user.id,u.id)))
 .slice(0,9).map(u=>({...safeUser(u),following:req.user?follows(req.user.id,u.id):false}));
 res.json({users:items});
});
app.get('/api/users/:username',(req,res)=>{
 const u=getUser(req.params.username);
 if(!u||u.banned||blocked(req.user?.id||'',u.id))return invalid(res,'사용자를 찾을 수 없습니다.',404);
 const accessible=canViewProfile(req.user,u);
 const posts=accessible?all('SELECT * FROM posts WHERE user_id=? AND kind<>\'story\' AND removed=0 ORDER BY created_at DESC LIMIT 80',u.id)
 .filter(p=>canViewPost(p,req.user)).map(p=>getPostData(p,req.user)):[];
 res.json({user:safeUser(u),posts,can_view:accessible,following:req.user?follows(req.user.id,u.id):false,
 pending:req.user?!!one("SELECT 1 FROM follows WHERE follower_id=? AND following_id=? AND status='pending'",req.user.id,u.id):false,
 is_close:req.user?!!one('SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?',req.user.id,u.id):false,
 follows_you:req.user?follows(u.id,req.user.id):false,
 followers:one("SELECT COUNT(*) n FROM follows WHERE following_id=? AND status='accepted'",u.id).n,
 following_count:one("SELECT COUNT(*) n FROM follows WHERE follower_id=? AND status='accepted'",u.id).n,
 posts_count:one("SELECT COUNT(*) n FROM posts WHERE user_id=? AND kind<>'story' AND removed=0",u.id).n});
});
app.patch('/api/profile',auth,(req,res)=>{
 const data=req.body||{};
 const display=String(data.display_name??req.user.display_name).trim().slice(0,40);
 const bio=String(data.bio??req.user.bio).trim().slice(0,220);
 const priv=data.private===undefined?req.user.private:(data.private?1:0);
 const dm=['mutual','nobody'].includes(data.dm_setting)?data.dm_setting:req.user.dm_setting;
 const avatar=data.avatar_id===undefined?req.user.avatar_id:data.avatar_id;
 if(!display)return invalid(res,'표시 이름을 입력하세요.');
 if(avatar && !one('SELECT 1 FROM media WHERE id=? AND owner_id=? AND type LIKE \'image/%\'',avatar,req.user.id))return invalid(res,'아바타 이미지를 확인해주세요.');
 run('UPDATE users SET display_name=?,bio=?,private=?,dm_setting=?,avatar_id=? WHERE id=?',display,bio,priv,dm,avatar,req.user.id);
 res.json({user:safeUser(one('SELECT * FROM users WHERE id=?',req.user.id))});
});
app.post('/api/users/:username/follow',auth,(req,res)=>{
 const u=getUser(req.params.username);
 if(!u||u.banned||u.id===req.user.id||blocked(req.user.id,u?.id||''))return invalid(res,'팔로우할 수 없습니다.',400);
 const old=one('SELECT status FROM follows WHERE follower_id=? AND following_id=?',req.user.id,u.id);
 if(old)run('DELETE FROM follows WHERE follower_id=? AND following_id=?',req.user.id,u.id);
 else run('INSERT INTO follows(follower_id,following_id,status,created_at) VALUES(?,?,?,?)',req.user.id,u.id,u.private?'pending':'accepted',now());
 res.json({following:!old&&!u.private,pending:!old&&!!u.private});
});
app.get('/api/notifications',auth,(req,res)=>{
 const id=req.user.id;
 const followsList=all("SELECT u.id,u.username,u.display_name,u.avatar_id,u.kind,u.verified,f.created_at FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.following_id=? AND f.status='accepted' AND u.banned=0 ORDER BY f.created_at DESC LIMIT 35",id)
 .map(x=>({type:'follow',actor:safeUser(x),created_at:x.created_at}));
 const likesList=all("SELECT u.*,l.created_at,p.id as post_id FROM likes l JOIN posts p ON p.id=l.post_id JOIN users u ON u.id=l.user_id WHERE p.user_id=? AND l.user_id<>? AND p.removed=0 AND u.banned=0 ORDER BY l.created_at DESC LIMIT 35",id,id)
 .map(x=>({type:'like',actor:safeUser(x),post_id:x.post_id,created_at:x.created_at}));
 const commentsList=all("SELECT u.*,c.created_at,c.content,p.id as post_id FROM comments c JOIN posts p ON p.id=c.post_id JOIN users u ON u.id=c.user_id WHERE p.user_id=? AND c.user_id<>? AND p.removed=0 AND u.banned=0 ORDER BY c.created_at DESC LIMIT 35",id,id)
 .map(x=>({type:'comment',actor:safeUser(x),post_id:x.post_id,created_at:x.created_at,content:x.content}));
 res.json({events:[...followsList,...likesList,...commentsList].sort((a,b)=>b.created_at-a.created_at).slice(0,80)});
});
app.get('/api/follow-requests',auth,(req,res)=>{
 const users=all("SELECT u.* FROM follows f JOIN users u ON u.id=f.follower_id WHERE f.following_id=? AND f.status='pending'",req.user.id).map(safeUser);
 res.json({users});
});
app.post('/api/follow-requests/:id',auth,(req,res)=>{
 const f=one("SELECT 1 FROM follows WHERE following_id=? AND follower_id=? AND status='pending'",req.user.id,req.params.id);
 if(!f)return invalid(res,'요청이 없습니다.',404);
 if(req.body?.accept===true)run("UPDATE follows SET status='accepted' WHERE following_id=? AND follower_id=?",req.user.id,req.params.id);
 else run('DELETE FROM follows WHERE following_id=? AND follower_id=?',req.user.id,req.params.id);
 res.json({ok:true});
});
app.post('/api/users/:username/close',auth,(req,res)=>{
 const u=getUser(req.params.username);
 if(!u||u.id===req.user.id||!follows(u.id,req.user.id))return invalid(res,'나를 팔로우한 계정만 친한 친구로 지정할 수 있습니다.');
 const old=one('SELECT 1 FROM close_friends WHERE user_id=? AND friend_id=?',req.user.id,u.id);
 if(old)run('DELETE FROM close_friends WHERE user_id=? AND friend_id=?',req.user.id,u.id);
 else run('INSERT INTO close_friends(user_id,friend_id) VALUES(?,?)',req.user.id,u.id);
 res.json({is_close:!old});
});
app.post('/api/users/:username/block',auth,(req,res)=>{
 const u=getUser(req.params.username);if(!u||u.id===req.user.id)return invalid(res,'잘못된 사용자입니다.');
 const old=one('SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?',req.user.id,u.id);
 db.transaction(()=>{
  if(old)run('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?',req.user.id,u.id);
  else {
   run('INSERT INTO blocks(blocker_id,blocked_id) VALUES(?,?)',req.user.id,u.id);
   run('DELETE FROM follows WHERE (follower_id=? AND following_id=?) OR (follower_id=? AND following_id=?)',req.user.id,u.id,u.id,req.user.id);
   run('DELETE FROM close_friends WHERE (user_id=? AND friend_id=?) OR (user_id=? AND friend_id=?)',req.user.id,u.id,u.id,req.user.id);
  }
 })();res.json({blocked:!old});
});
const incoming=multer({storage:multer.memoryStorage(),limits:{fileSize:60*1024*1024,files:1}});
app.post('/api/media',auth,incoming.single('file'),async(req,res)=>{
 if(!req.file)return invalid(res,'파일을 선택하세요.');
 const info=await fileTypeFromBuffer(req.file.buffer);
 const formats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm'};
 if(!info||!formats[info.mime])return invalid(res,'JPG, PNG, WEBP, GIF, MP4, WEBM 형식만 지원합니다.');
 if(info.mime.startsWith('image/')&&req.file.size>12*1024*1024)return invalid(res,'사진은 최대 12MB입니다.');
 const id=uid(),name=`${id}.${formats[info.mime]}`;
 fs.writeFileSync(path.join(uploadDir,name),req.file.buffer,{flag:'wx'});
 run('INSERT INTO media(id,owner_id,filename,type,bytes,created_at) VALUES(?,?,?,?,?,?)',id,req.user.id,name,info.mime,req.file.size,now());
 res.status(201).json({media_id:id,type:info.mime});
});
app.get('/api/media/:id',(req,res)=>{
 const media=one('SELECT * FROM media WHERE id=?',req.params.id);
 if(!media)return invalid(res,'파일을 찾을 수 없습니다.',404);
 const avatar=one('SELECT id FROM users WHERE avatar_id=? AND banned=0',media.id);
 const posts=all('SELECT * FROM posts WHERE media_id=?',media.id);
 if(!avatar && media.owner_id!==req.user?.id && !posts.some(p=>canViewPost(p,req.user)))return invalid(res,'파일을 볼 수 없습니다.',403);
 const file=path.join(uploadDir,path.basename(media.filename));
 if(!fs.existsSync(file))return invalid(res,'파일이 저장소에 없습니다.',404);
 res.set('Content-Type',media.type);
 res.set('Cache-Control',avatar?'private, max-age=300':'private, max-age=60');
 res.set('X-Content-Type-Options','nosniff');
 res.set('Content-Disposition','inline');
 res.sendFile(file);
});
app.post('/api/posts',auth,(req,res)=>{
 const {media_id}=req.body||{};
 const kind=['post','reel','story'].includes(req.body?.kind)?req.body.kind:null;
 const visibility=['public','followers','close'].includes(req.body?.visibility)?req.body.visibility:null;
 const caption=String(req.body?.caption||'').trim();
 if(!kind||!visibility||caption.length>2200)return invalid(res,'게시물 정보를 확인해주세요.');
 const media=one('SELECT * FROM media WHERE id=? AND owner_id=?',media_id,req.user.id);
 if(!media)return invalid(res,'본인이 올린 파일이 아닙니다.');
 if(kind==='reel'&&!media.type.startsWith('video/'))return invalid(res,'릴스는 동영상이어야 합니다.');
 if(kind==='post'&&!media.type.startsWith('image/'))return invalid(res,'피드는 사진이어야 합니다.');
 if(one('SELECT 1 FROM posts WHERE media_id=?',media_id))return invalid(res,'이미 사용한 파일입니다.');
 const id=uid();
 run('INSERT INTO posts(id,user_id,kind,caption,media_id,visibility,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)',id,req.user.id,kind,caption,media_id,visibility,now(),kind==='story'?now()+24*60*60*1000:null);
 res.status(201).json({post:getPostData(one('SELECT * FROM posts WHERE id=?',id),req.user)});
});
app.get('/api/posts',(req,res)=>{
 const kind=req.query.kind==='reel'?'reel':'post';
 const q=String(req.query.q||'').trim().slice(0,80);
 const rows=all('SELECT * FROM posts WHERE kind=? AND removed=0 ORDER BY created_at DESC LIMIT 160',kind)
  .filter(p=>canViewPost(p,req.user) && (!q || p.caption.toLowerCase().includes(q.toLowerCase())))
  .slice(0,50).map(p=>getPostData(p,req.user));
 res.json({posts:rows});
});
app.get('/api/stories',(req,res)=>{
 const rows=all("SELECT * FROM posts WHERE kind='story' AND removed=0 AND expires_at>? ORDER BY created_at DESC LIMIT 200",now())
 .filter(p=>canViewPost(p,req.user)).map(p=>getPostData(p,req.user));
 res.json({stories:rows});
});
app.get('/api/posts/:id',(req,res)=>{
 const p=one('SELECT * FROM posts WHERE id=?',req.params.id);
 if(!p||!canViewPost(p,req.user))return invalid(res,'게시물을 찾을 수 없습니다.',404);
 res.json({post:getPostData(p,req.user)});
});
app.delete('/api/posts/:id',auth,(req,res)=>{
 const p=one('SELECT * FROM posts WHERE id=?',req.params.id);
 if(!p||(!req.user||p.user_id!==req.user.id&&req.user.role!=='admin'))return invalid(res,'삭제할 수 없습니다.',403);
 run('UPDATE posts SET removed=1 WHERE id=?',p.id);res.json({ok:true});
});
app.post('/api/posts/:id/like',auth,(req,res)=>{
 const p=one('SELECT * FROM posts WHERE id=?',req.params.id);
 if(!p||!canViewPost(p,req.user))return invalid(res,'게시물을 볼 수 없습니다.',404);
 const old=one('SELECT 1 FROM likes WHERE post_id=? AND user_id=?',p.id,req.user.id);
 if(old)run('DELETE FROM likes WHERE post_id=? AND user_id=?',p.id,req.user.id);
 else run('INSERT INTO likes(user_id,post_id,created_at) VALUES(?,?,?)',req.user.id,p.id,now());
 res.json({liked:!old});
});
app.get('/api/posts/:id/comments',(req,res)=>{
 const p=one('SELECT * FROM posts WHERE id=?',req.params.id);
 if(!p||!canViewPost(p,req.user))return invalid(res,'게시물을 볼 수 없습니다.',404);
 const comments=all('SELECT c.*,u.username,u.display_name,u.avatar_id FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? ORDER BY c.created_at ASC LIMIT 200',p.id);
 res.json({comments});
});
app.post('/api/posts/:id/comments',auth,(req,res)=>{
 const p=one('SELECT * FROM posts WHERE id=?',req.params.id);
 if(!p||!canViewPost(p,req.user))return invalid(res,'게시물을 볼 수 없습니다.',404);
 const content=String(req.body?.content||'').trim();
 if(!content||content.length>500)return invalid(res,'댓글은 1~500자입니다.');
 run('INSERT INTO comments(id,user_id,post_id,content,created_at) VALUES(?,?,?,?,?)',uid(),req.user.id,p.id,content,now());res.status(201).json({ok:true});
});
function canDm(a,b){return a.id!==b.id && !a.banned && !b.banned && a.kind!=='bot'&&b.kind!=='bot' && b.dm_setting!=='nobody' && !blocked(a.id,b.id) && follows(a.id,b.id)&&follows(b.id,a.id);}
app.get('/api/conversations',auth,(req,res)=>{
 const pairs=all('SELECT * FROM messages WHERE sender_id=? OR receiver_id=? ORDER BY created_at DESC LIMIT 500',req.user.id,req.user.id);
 const seen=new Set(); const conversations=[];
 for(const m of pairs){const id=m.sender_id===req.user.id?m.receiver_id:m.sender_id;
  if(seen.has(id))continue;seen.add(id);const u=one('SELECT * FROM users WHERE id=?',id);
  if(u&&!blocked(req.user.id,u.id))conversations.push({user:safeUser(u),last_message:m.body,created_at:m.created_at});
 }
 res.json({conversations});
});
app.get('/api/messages/:username',auth,(req,res)=>{
 const u=getUser(req.params.username);
 if(!u||blocked(req.user.id,u.id))return invalid(res,'대화할 수 없습니다.',403);
 const messages=all('SELECT * FROM messages WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY created_at DESC LIMIT 150',req.user.id,u.id,u.id,req.user.id).reverse();
 res.json({messages,user:safeUser(u),can_send:canDm(req.user,u)});
});
app.post('/api/messages/:username',auth,rateLimit({windowMs:60_000,limit:35}),(req,res)=>{
 const u=getUser(req.params.username);
 if(!u||!canDm(req.user,u))return invalid(res,'DM은 서로 팔로우한 계정끼리만 가능합니다.',403);
 const body=String(req.body?.body||'').trim();
 if(body.length<1||body.length>1500)return invalid(res,'메시지는 1~1500자입니다.');
 const id=uid();run('INSERT INTO messages(id,sender_id,receiver_id,body,created_at) VALUES(?,?,?,?,?)',id,req.user.id,u.id,body,now());
 res.status(201).json({message:one('SELECT * FROM messages WHERE id=?',id)});
});
app.post('/api/reports',auth,(req,res)=>{
 const reason=String(req.body?.reason||'').trim().slice(0,350);
 const postId=req.body?.post_id||null, targetId=req.body?.target_id||null;
 if(!reason||(!postId&&!targetId))return invalid(res,'신고 이유와 대상을 입력하세요.');
 if(postId&&!one('SELECT id FROM posts WHERE id=?',postId))return invalid(res,'게시물 없음',404);
 if(targetId&&!one('SELECT id FROM users WHERE id=?',targetId))return invalid(res,'계정 없음',404);
 run('INSERT INTO reports(id,reporter_id,post_id,target_id,reason,created_at) VALUES(?,?,?,?,?,?)',uid(),req.user.id,postId,targetId,reason,now());
 res.status(201).json({ok:true});
});
app.get('/api/admin/dashboard',auth,admin,(req,res)=>{
 const count=t=>one(`SELECT COUNT(*) AS n FROM ${t}`).n;
 const reports=all('SELECT r.*,u.username AS reporter FROM reports r JOIN users u ON u.id=r.reporter_id ORDER BY r.created_at DESC LIMIT 100');
 const users=all('SELECT * FROM users ORDER BY created_at DESC LIMIT 60').map(safeUser);
 res.json({counts:{users:count('users'),posts:count('posts'),messages:count('messages'),reports:one("SELECT COUNT(*) n FROM reports WHERE state='open'").n},reports,users});
});
app.post('/api/admin/reports/:id/close',auth,admin,(req,res)=>{
 run("UPDATE reports SET state='closed' WHERE id=?",req.params.id);res.json({ok:true});
});
app.post('/api/admin/users/:id/ban',auth,admin,(req,res)=>{
 const u=one('SELECT * FROM users WHERE id=?',req.params.id);
 if(!u||u.id===req.user.id||u.role==='admin')return invalid(res,'해당 계정은 변경할 수 없습니다.');
 run('UPDATE users SET banned=? WHERE id=?',u.banned?0:1,u.id);
 run('DELETE FROM sessions WHERE user_id=?',u.id);
 res.json({banned:!u.banned});
});
app.post('/api/admin/users/:id/verify',auth,admin,(req,res)=>{
 const u=one('SELECT * FROM users WHERE id=?',req.params.id);
 if(!u||u.kind!=='club')return invalid(res,'구단 계정만 인증할 수 있습니다.');
 run('UPDATE users SET verified=? WHERE id=?',u.verified?0:1,u.id);
 res.json({verified:!u.verified});
});
app.use('/api',(req,res)=>invalid(res,'API를 찾을 수 없습니다.',404));
const staticDir=path.resolve('./dist');
if(fs.existsSync(staticDir)){
 app.use(express.static(staticDir,{index:false}));
 app.get('*',(req,res)=>res.sendFile(path.join(staticDir,'index.html')));
}
app.use((err,req,res,next)=>{
 if(err instanceof multer.MulterError)return invalid(res,'파일은 최대 60MB까지 허용합니다.',413);
 console.error('KRGRAM API Error:',err?.message);
 invalid(res,'서버 처리 중 오류가 발생했습니다.',500);
});
const port=Number(process.env.PORT)||4000;
app.listen(port,'0.0.0.0',()=>console.log(`KRGRAM listening on :${port}`));
