require('dotenv').config();
const express=require('express'),helmet=require('helmet'),rl=require('express-rate-limit'),cs=require('cookie-session'),DB=require('better-sqlite3'),multer=require('multer'),crypto=require('crypto'),path=require('path'),fs=require('fs');
const E=process.env,PROD=E.NODE_ENV==='production';
if(!E.SESSION_SECRET||E.SESSION_SECRET.length<24)throw new Error('SESSION_SECRET (min. 24 Zeichen) fehlt');
const CATS=[["💬","Allgemeiner Support","Fragen rund um die Community"],["📝","Team-Bewerbung","Fragen zu deiner Bewerbung"],["🎮","Discord-Probleme","Rollen, Kanäle, Bots"],["⚠️","Beschwerden","Melde Fehlverhalten"],["🔓","Entbannungsantrag","Antrag auf Entbannung"],["🤝","Partnerschaft","Kooperationen & Partner"],["🛠️","Technischer Support","Webseite, Bot, Fehler"],["📦","Sonstiges","Alles andere"]];
const CN=CATS.map(c=>c[1]);
const ROLEMAP=[['owner',E.ROLE_OWNER],['cm',E.ROLE_CM],['head',E.ROLE_HEAD],['mod',E.ROLE_MOD]];
const DEF={mod:['Allgemeiner Support'],head:['Beschwerden','Entbannungsantrag','Discord-Probleme'],cm:['Allgemeiner Support','Team-Bewerbung','Partnerschaft','Sonstiges']};
const MIME={'image/png':'.png','image/jpeg':'.jpg','image/gif':'.gif','image/webp':'.webp','application/pdf':'.pdf','text/plain':'.txt'};
const D=E.DATA_DIR||'.';fs.mkdirSync(D+'/uploads',{recursive:true});
const db=new DB(D+'/tickets.db');db.pragma('journal_mode=WAL');
db.exec(`create table if not exists tickets(id integer primary key autoincrement,user_id text,user_name text,cat text,subj text,descr text,status int default 0,assignee_id text,assignee_name text,created int,last int);
create table if not exists msgs(id integer primary key autoincrement,ticket_id int,author_id text,author_name text,team int,body text,file text,file_name text,created int);
create table if not exists perms(role text,cat text,primary key(role,cat));
create table if not exists team(id text primary key,name text,role text,added int);`);
if(!db.prepare('select 1 from perms').get())for(const[r,cs_]of Object.entries(DEF))for(const c of cs_)db.prepare('insert into perms values(?,?)').run(r,c);

const up=multer({storage:multer.diskStorage({destination:D+'/uploads',filename:(q,f,cb)=>cb(null,crypto.randomBytes(16).toString('hex')+MIME[f.mimetype])}),limits:{fileSize:8e6,files:1},fileFilter:(q,f,cb)=>cb(MIME[f.mimetype]?null:new Error('Dateityp nicht erlaubt'),true)});
const app=express();if(PROD)app.set('trust proxy',1);
app.use(helmet());
app.use(cs({name:'mhd',keys:[E.SESSION_SECRET],httpOnly:true,sameSite:'lax',secure:PROD,maxAge:12*36e5}));
app.use(express.json({limit:'20kb'}));
app.use(['/api','/auth'],rl({windowMs:6e4,max:120}));
app.use((q,r,n)=>q.method==='GET'||q.get('x-requested-with')==='fetch'?n():r.status(403).json({error:'CSRF'}));

// ---------- Discord-Login (OAuth2) ----------
const redirect_uri=E.BASE_URL+'/auth/callback';
app.get('/auth/login',(q,r)=>{const s=crypto.randomBytes(16).toString('hex');q.session.state=s;
 r.redirect('https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:E.DISCORD_CLIENT_ID,redirect_uri,response_type:'code',scope:'identify',state:s}))});
app.get('/auth/callback',async(q,r)=>{try{
 if(!q.query.code||q.query.state!==q.session.state)return r.status(400).send('Ungültiger Login');
 const t=await(await fetch('https://discord.com/api/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:E.DISCORD_CLIENT_ID,client_secret:E.DISCORD_CLIENT_SECRET,grant_type:'authorization_code',code:q.query.code,redirect_uri})})).json();
 const u=await(await fetch('https://discord.com/api/users/@me',{headers:{Authorization:'Bearer '+t.access_token}})).json();
 if(!u.id)throw 0;let role='user';
 const m=await fetch(`https://discord.com/api/guilds/${E.GUILD_ID}/members/${u.id}`,{headers:{Authorization:'Bot '+E.BOT_TOKEN}});
 if(m.ok){const ids=(await m.json()).roles||[];role=(ROLEMAP.find(([k,id])=>id&&ids.includes(id))||['user'])[0]}
 q.session={uid:u.id,name:u.global_name||u.username,role,exp:Date.now()+12*36e5};r.redirect('/')
}catch(e){r.status(500).send('Login fehlgeschlagen')}});
app.post('/auth/logout',(q,r)=>{q.session=null;r.json({ok:1})});

// ---------- Rechte ----------
const adm=(E.ADMIN_IDS||'').split(',').map(s=>s.trim()).filter(Boolean);
const auth=(q,r,n)=>{const s=q.session;if(!s?.uid||s.exp<Date.now())return r.status(401).json({error:'Nicht angemeldet'});
 const tr=db.prepare('select role from team where id=?').get(s.uid);q.me={...s,role:adm.includes(s.uid)?'owner':tr?tr.role:s.role};n()};
const own=(q,r,n)=>q.me.role==='owner'?n():r.status(403).json({error:'Kein Zugriff'});
const team=(q,r,n)=>q.me.role!=='user'?n():r.status(403).json({error:'Kein Zugriff'});
const catsOf=role=>db.prepare('select cat from perms where role=?').all(role).map(x=>x.cat);
const can=(me,t)=>!!t&&(t.user_id===me.uid||me.role==='owner'||(me.role!=='user'&&(t.assignee_id===me.uid||catsOf(me.role).includes(t.cat))));
const getT=(q,r,n)=>{const t=db.prepare('select * from tickets where id=?').get(+q.params.id);if(!can(q.me,t))return r.status(404).json({error:'Nicht gefunden'});q.t=t;n()};
const pub=t=>({id:t.id,user:t.user_name,cat:t.cat,subj:t.subj,status:t.status,as:t.assignee_name,created:t.created,last:t.last});
const visible=me=>db.prepare('select * from tickets order by last desc').all().filter(t=>can(me,t));
const addMsg=(tid,me,tm,body,f,n)=>db.prepare('insert into msgs(ticket_id,author_id,author_name,team,body,file,file_name,created) values(?,?,?,?,?,?,?,?)').run(tid,me.uid,me.name,tm,body,f?.filename||null,f?f.originalname.slice(0,100):null,n);
const rm=f=>f&&fs.unlink(f.path,()=>{});

// ---------- Discord-Webhook ----------
async function notify(title,t,info){if(!E.WEBHOOK_URL)return;
 const fields=[{name:'Ticket',value:'#'+t.id,inline:true},{name:'Benutzer',value:t.user_name.slice(0,100)||'-',inline:true},{name:'Kategorie',value:t.cat,inline:true},{name:'Betreff',value:t.subj.slice(0,200)}];
 if(info)fields.push({name:'Info',value:info.slice(0,300)});
 try{await fetch(E.WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({allowed_mentions:{parse:[]},embeds:[{title,color:0x22d3ee,url:`${E.BASE_URL}/#t${t.id}`,description:`[Im Dashboard öffnen](${E.BASE_URL}/#t${t.id})`,fields}]})})}catch(e){console.error('Webhook',e.message)}}

// ---------- API ----------
app.get('/api/me',auth,(q,r)=>r.json({id:q.me.uid,name:q.me.name,role:q.me.role,cats:CATS}));
app.get('/api/tickets',auth,(q,r)=>r.json(visible(q.me).map(pub)));
app.post('/api/tickets',auth,up.single('file'),(q,r)=>{const{cat,subj,descr}=q.body;
 if(!CN.includes(cat)||!subj?.trim()||!descr?.trim()||subj.length>100||descr.length>4000){rm(q.file);return r.status(400).json({error:'Ungültige Eingabe'})}
 const n=Date.now(),id=db.prepare('insert into tickets(user_id,user_name,cat,subj,descr,created,last) values(?,?,?,?,?,?,?)').run(q.me.uid,q.me.name,cat,subj.trim(),descr.trim(),n,n).lastInsertRowid;
 addMsg(id,q.me,0,descr.trim(),q.file,n);notify('🎫 Neues Ticket',db.prepare('select * from tickets where id=?').get(id));r.json({id})});
app.get('/api/tickets/:id',auth,getT,(q,r)=>r.json({...pub(q.t),msgs:db.prepare('select * from msgs where ticket_id=? order by id').all(q.t.id).map(m=>({name:m.author_name,team:m.team,mine:m.author_id===q.me.uid,body:m.body,file:m.file,fname:m.file_name,created:m.created}))}));
app.post('/api/tickets/:id/messages',auth,getT,up.single('file'),(q,r)=>{const t=q.t,body=(q.body.body||'').trim();
 if(t.status===4||(!body&&!q.file)||body.length>4000){rm(q.file);return r.status(400).json({error:'Nachricht nicht möglich'})}
 const tm=q.me.role!=='user'&&t.user_id!==q.me.uid?1:0,n=Date.now();addMsg(t.id,q.me,tm,body,q.file,n);
 if(tm&&!t.assignee_id)db.prepare('update tickets set assignee_id=?,assignee_name=? where id=?').run(q.me.uid,q.me.name,t.id);
 const st=tm&&t.status<=1?1:(!tm&&t.status===2?1:t.status);db.prepare('update tickets set last=?,status=? where id=?').run(n,st,t.id);
 notify('💬 Neue Nachricht',t,`${q.me.name}: ${body||'(Anhang)'}`);r.json({ok:1})});
app.post('/api/tickets/:id/status',auth,getT,(q,r)=>{const s=+q.body.status,t=q.t,tm=q.me.role!=='user';
 if(!Number.isInteger(s)||s<0||s>4||(!tm&&!(s===4||(s===0&&t.status>=3))))return r.status(403).json({error:'Nicht erlaubt'});
 db.prepare('update tickets set status=?,last=? where id=?').run(s,Date.now(),t.id);if(s===4)notify('🔒 Ticket geschlossen',t,'Von '+q.me.name);r.json({ok:1})});
app.post('/api/tickets/:id/assign',auth,team,getT,(q,r)=>{const{mode,id,name}=q.body;let aid=null,an=null;
 if(mode==='me'){aid=q.me.uid;an=q.me.name}
 else if(mode==='other'){if(!['owner','cm','head'].includes(q.me.role)||!/^\d{17,20}$/.test(id||'')||!name||name.length>60)return r.status(403).json({error:'Nicht erlaubt'});aid=id;an=name}
 else if(mode!=='none')return r.status(400).json({error:'Ungültig'});
 db.prepare('update tickets set assignee_id=?,assignee_name=?,status=case when status=0 and ? is not null then 1 else status end,last=? where id=?').run(aid,an,aid,Date.now(),q.t.id);
 if(aid)notify('👤 Ticket zugewiesen',q.t,'Zuständig: '+an);r.json({ok:1})});
app.get('/api/stats',auth,team,(q,r)=>{const L=visible(q.me),per={};L.forEach(t=>t.assignee_name&&(per[t.assignee_name]=(per[t.assignee_name]||0)+1));
 r.json({total:L.length,open:L.filter(t=>t.status===0).length,prog:L.filter(t=>t.status===1).length,closed:L.filter(t=>t.status>=3).length,cats:CN.map(c=>[c,L.filter(t=>t.cat===c).length]),staff:Object.entries(per)})});
app.get('/api/perms',auth,(q,r)=>q.me.role!=='owner'?r.status(403).json({error:'Kein Zugriff'}):r.json({cats:CN,perms:Object.fromEntries(['mod','head','cm'].map(k=>[k,catsOf(k)]))}));
app.put('/api/perms',auth,(q,r)=>{const{role,cats}=q.body;if(q.me.role!=='owner'||!['mod','head','cm'].includes(role)||!Array.isArray(cats)||!cats.every(c=>CN.includes(c)))return r.status(403).json({error:'Nicht erlaubt'});
 db.transaction(()=>{db.prepare('delete from perms where role=?').run(role);cats.forEach(c=>db.prepare('insert into perms values(?,?)').run(role,c))})();r.json({ok:1})});
app.get('/files/:name',auth,(q,r)=>{const f=path.basename(q.params.name),m=db.prepare('select ticket_id from msgs where file=?').get(f);
 if(!m||!can(q.me,db.prepare('select * from tickets where id=?').get(m.ticket_id)))return r.sendStatus(404);r.sendFile(path.resolve(D,'uploads',f))});
app.get('/api/staff',auth,team,(q,r)=>r.json(db.prepare('select id,name,role from team order by name').all()));
app.get('/api/team',auth,own,(q,r)=>r.json({members:db.prepare('select id,name,role,added from team order by added').all(),admins:adm}));
app.post('/api/team',auth,own,(q,r)=>{const{id,name,role}=q.body;
 if(!/^\d{17,20}$/.test(id||'')||!name?.trim()||name.length>60||!['owner','cm','head','mod'].includes(role))return r.status(400).json({error:'Ungültige Eingabe'});
 db.prepare('insert into team values(?,?,?,?) on conflict(id) do update set name=excluded.name,role=excluded.role').run(id,name.trim(),role,Date.now());r.json({ok:1})});
app.delete('/api/team/:id',auth,own,(q,r)=>{db.prepare('delete from team where id=?').run(q.params.id);r.json({ok:1})});
app.use(express.static('public'));
app.use((e,q,r,n)=>r.status(400).json({error:e.code==='LIMIT_FILE_SIZE'?'Datei zu groß (max. 8 MB)':e.message==='Dateityp nicht erlaubt'?e.message:'Fehler'}));
app.listen(E.PORT||3000,()=>console.log('MilanHD Support Center läuft auf Port',E.PORT||3000));
