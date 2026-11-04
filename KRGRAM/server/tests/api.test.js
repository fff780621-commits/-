import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {once} from 'node:events';

async function openPort(){const server=net.createServer();server.listen(0,'127.0.0.1');await once(server,'listening');const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wr6+OQAAAAASUVORK5CYII=','base64');

test('signup, bot followers, media visibility, close friends, and mutual-DM policy', {timeout:45000},async(t)=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'krgram-test-'));
 const port=await openPort();const base=`http://localhost:${port}`;
 const child=spawn(process.execPath,['server/index.js'],{cwd:process.cwd(),env:{...process.env,PORT:String(port),DB_PATH:path.join(temp,'db.sqlite'),UPLOAD_DIR:path.join(temp,'uploads'),PUBLIC_ORIGIN:base,ADMIN_EMAIL:'',ADMIN_PASSWORD:'',NODE_ENV:'development'},stdio:['ignore','pipe','pipe']});
 t.after(()=>{child.kill('SIGTERM');fs.rmSync(temp,{force:true,recursive:true});});
 let logs='';child.stderr.on('data',d=>logs+=d.toString());
 let ready=false;
 for(let i=0;i<90;i++){
  try{const r=await fetch(`${base}/api/health`);if(r.ok){ready=true;break}}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 assert.ok(ready,`Server startup failed: ${logs}`);
 async function request(url,{cookie,method='GET',body}={}){
  const headers={'x-krgram-client':'web','origin':base};
  if(cookie)headers.cookie=cookie;
  if(body instanceof FormData){}else if(body!==undefined){headers['content-type']='application/json';body=JSON.stringify(body)}
  const res=await fetch(base+'/api'+url,{method,headers,body});
  const data=await res.json();return {res,data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
 }
 const a=await request('/auth/register',{method:'POST',body:{username:'alice_test',display_name:'Alice',email:'alice@example.com',password:'test_password_123'}});
 assert.equal(a.res.status,201); const alice=a.cookie;
 const b=await request('/auth/register',{method:'POST',body:{username:'bob_test',display_name:'Bob',email:'bob@example.com',password:'test_password_123'}});
 assert.equal(b.res.status,201); const bob=b.cookie;
 const p=await request('/users/alice_test',{cookie:bob});assert.equal(p.data.followers,3);
 const data=new FormData();data.append('file',new Blob([png],{type:'image/png'}),'test.png');
 const upload=await request('/media',{cookie:alice,method:'POST',body:data});assert.equal(upload.res.status,201);
 const post=await request('/posts',{cookie:alice,method:'POST',body:{kind:'post',visibility:'close',caption:'#야구 테스트',media_id:upload.data.media_id}});assert.equal(post.res.status,201);
 const initial=await request('/posts',{cookie:bob});assert.equal(initial.data.posts.length,0);
 const noDm=await request('/messages/alice_test',{cookie:bob,method:'POST',body:{body:'Hello'}});assert.equal(noDm.res.status,403);
 await request('/users/alice_test/follow',{cookie:bob,method:'POST'});
 const add=await request('/users/bob_test/close',{cookie:alice,method:'POST'});assert.equal(add.data.is_close,true);
 const visible=await request('/posts',{cookie:bob});assert.equal(visible.data.posts.length,1);
 const noDm2=await request('/messages/alice_test',{cookie:bob,method:'POST',body:{body:'Hello'}});assert.equal(noDm2.res.status,403);
 await request('/users/bob_test/follow',{cookie:alice,method:'POST'});
 const yesDm=await request('/messages/alice_test',{cookie:bob,method:'POST',body:{body:'Hello'}});assert.equal(yesDm.res.status,201);
 const leak=await request('/media/'+upload.data.media_id);assert.equal(leak.res.status,403);
});
