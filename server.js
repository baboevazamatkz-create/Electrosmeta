import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import initialCatalog from './src/catalog.json' with { type: 'json' };
import houseTemplate from './src/private-house-template.json' with { type: 'json' };

const port = Number(process.env.PORT || 3001);
await mkdir('data', { recursive: true });
const db = new DatabaseSync('data/app.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, state TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL)');
const send = (res, code, value) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control':'no-store' }); res.end(JSON.stringify(value)); };
const body = async req => { let raw=''; for await (const chunk of req) { raw += chunk; if (raw.length > 5_000_000) throw Error('Слишком большой файл'); } return JSON.parse(raw || '{}'); };
const user = req => { const token = /(?:^|; )session=([^;]+)/.exec(req.headers.cookie || '')?.[1]; return token && db.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?').get(token, Date.now()); };
http.createServer(async (req,res) => {
 try {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/users' && req.method === 'GET') return send(res,200,db.prepare('SELECT name FROM users ORDER BY name').all());
  if (url.pathname === '/api/login' && req.method === 'POST') {
   const name = String((await body(req)).name || '').trim().replace(/\s+/g,' ');
   if (name.length < 2 || name.length > 50) return send(res,400,{error:'Введите имя от 2 до 50 символов'});
   let person = db.prepare('SELECT * FROM users WHERE name=?').get(name);
   if (!person) {
    const initial = { catalog: initialCatalog, catalogSeeded: true, estimates: [], templates: [houseTemplate], houseTemplateSeeded: true, profile: { name: '', details: '', logo: '' }, revision: 0 };
    db.prepare('INSERT INTO users(name,state) VALUES(?,?)').run(name,JSON.stringify(initial));
    person = db.prepare('SELECT * FROM users WHERE name=?').get(name);
   }
   const token = randomBytes(32).toString('hex');
   db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(token,person.id,Date.now()+30*86400000);
   res.setHeader('Set-Cookie',`session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${process.env.NODE_ENV==='production' ? '; Secure' : ''}`);
   return send(res,200,{name:person.name});
  }
  if (url.pathname === '/api/logout' && req.method === 'POST') { const token=/(?:^|; )session=([^;]+)/.exec(req.headers.cookie||'')?.[1]; if(token) db.prepare('DELETE FROM sessions WHERE token=?').run(token); res.setHeader('Set-Cookie','session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'); return send(res,200,{ok:true}); }
  if (url.pathname.startsWith('/api/')) {
   const person=user(req);
   if (!person) return send(res,401,{error:'Выберите профиль'});
   if (url.pathname === '/api/admin/users' && req.method === 'DELETE') {
    if (person.name !== 'Азамат') return send(res,403,{error:'Доступно только владельцу'});
    const { name, code } = await body(req);
    const expected=Buffer.from(process.env.ADMIN_DELETE_CODE||'');
    const supplied=Buffer.from(String(code||''));
    if (!expected.length || expected.length!==supplied.length || !timingSafeEqual(expected,supplied)) return send(res,403,{error:'Неверный код владельца'});
    const target=db.prepare('SELECT id,name FROM users WHERE name=?').get(String(name||''));
    if (!target) return send(res,404,{error:'Профиль не найден'});
    if (target.id===person.id) return send(res,400,{error:'Нельзя удалить свой профиль'});
    db.exec('BEGIN IMMEDIATE');
    try { db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id); db.prepare('DELETE FROM users WHERE id=?').run(target.id); db.exec('COMMIT'); }
    catch(error){db.exec('ROLLBACK');throw error;}
    return send(res,200,{ok:true,name:target.name});
   }
   if (url.pathname === '/api/guest/estimates' && req.method === 'GET') {
    const colleague=db.prepare('SELECT name,state FROM users WHERE name=?').get(url.searchParams.get('name')||'');
    if(!colleague)return send(res,404,{error:'Профиль не найден'});
    const state=JSON.parse(colleague.state);
    return send(res,200,{name:colleague.name,estimates:state.estimates,profile:state.profile});
   }
   if (url.pathname === '/api/state' && req.method === 'GET') { const state=JSON.parse(person.state); if(!state.catalogSeeded){const ids=new Set(state.catalog.map(row=>row.id));state.catalog.push(...initialCatalog.filter(row=>!ids.has(row.id)));state.catalogSeeded=true;} if(!state.houseTemplateSeeded){if(!state.templates.some(row=>row.title==='Частный дом'))state.templates.push(houseTemplate);state.houseTemplateSeeded=true;} return send(res,200,{...state,name:person.name}); }
   if (url.pathname === '/api/state' && req.method === 'PUT') {
    const { state, revision } = await body(req);
    const current = JSON.parse(person.state);
    if (revision !== current.revision) return send(res,409,{error:'Данные обновлены на другом устройстве',state:current});
    if (!state || !Array.isArray(state.catalog) || !Array.isArray(state.estimates) || !Array.isArray(state.templates) || !state.profile) return send(res,400,{error:'Некорректные данные'});
    state.name=person.name;
    state.revision=current.revision+1;
    const changed=db.prepare('UPDATE users SET state=? WHERE id=? AND state=?').run(JSON.stringify(state),person.id,person.state);
    if(!changed.changes)return send(res,409,{error:'Данные обновлены на другом устройстве'});
    return send(res,200,{...state,name:person.name});
   }
   return send(res,404,{error:'Не найдено'});
  }
  const path = resolve('dist', '.'+url.pathname);
  if (!path.startsWith(resolve('dist')+'/') && path !== resolve('dist')) { res.writeHead(403); return res.end(); }
  const file = existsSync(path) && extname(path) ? path : resolve('dist/index.html');
  const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
  const bytes=await readFile(file); res.writeHead(200,{'Content-Type':(types[extname(file)]||'application/octet-stream')+'; charset=utf-8'});res.end(bytes);
 } catch(error) { send(res,500,{error:error.message}); }
}).listen(port,()=>console.log(`Listening on ${port}`));
