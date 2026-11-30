const initialCatalog = __INITIAL_CATALOG__;
const houseTemplate = __HOUSE_TEMPLATE__;
const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
const respond = (value,status=200,extra={}) => new Response(JSON.stringify(value),{status,headers:{...headers,...extra}});
const parse = async request => { const text=await request.text(); if(text.length>5_000_000)throw Error('Слишком большой запрос'); return JSON.parse(text||'{}'); };
const getToken = request => /(?:^|; )session=([^;]+)/.exec(request.headers.get('cookie')||'')?.[1];
async function handle(request,env) {
 const path=new URL(request.url).pathname;
 if(path==='/api/users' && request.method==='GET') {
  const result=await env.DB.prepare('SELECT name FROM users ORDER BY name').all();return respond(result.results);
 }
 if(path==='/api/login' && request.method==='POST') {
  const name=String((await parse(request)).name||'').trim().replace(/\s+/g,' ');
  if(name.length<2||name.length>50)return respond({error:'Введите имя от 2 до 50 символов'},400);
  let person=await env.DB.prepare('SELECT * FROM users WHERE name=?').bind(name).first();
  if(!person){
   const initial={catalog:initialCatalog,catalogSeeded:true,estimates:[],templates:[houseTemplate],houseTemplateSeeded:true,profile:{name:'',details:'',logo:''},revision:0};
   await env.DB.prepare('INSERT OR IGNORE INTO users(name,state) VALUES(?,?)').bind(name,JSON.stringify(initial)).run();
   person=await env.DB.prepare('SELECT * FROM users WHERE name=?').bind(name).first();
  }
  const token=crypto.randomUUID()+crypto.randomUUID();
  await env.DB.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').bind(token,person.id,Date.now()+30*86400000).run();
  return respond({name:person.name},200,{'Set-Cookie':`session=${token}; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=2592000`});
 }
 if(path==='/api/logout' && request.method==='POST') {
  const token=getToken(request);if(token)await env.DB.prepare('DELETE FROM sessions WHERE token=?').bind(token).run();
  return respond({ok:true},200,{'Set-Cookie':'session=; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=0'});
 }
 if(path.startsWith('/api/')) {
  const token=getToken(request);
  const person=token ? await env.DB.prepare('SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=? AND expires>?').bind(token,Date.now()).first():null;
  if(!person)return respond({error:'Выберите профиль'},401);
  if(path==='/api/admin/users' && request.method==='DELETE'){
   if(person.name!=='Азамат')return respond({error:'Доступно только владельцу'},403);
   const {name,code}=await parse(request);
   const expected=String(env.ADMIN_DELETE_CODE||''),supplied=String(code||'');
   let mismatch=expected.length^supplied.length;
   for(let i=0;i<Math.max(expected.length,supplied.length);i++)mismatch|=(expected.charCodeAt(i)||0)^(supplied.charCodeAt(i)||0);
   if(!expected||mismatch)return respond({error:'Неверный код владельца'},403);
   const target=await env.DB.prepare('SELECT id,name FROM users WHERE name=?').bind(String(name||'')).first();
   if(!target)return respond({error:'Профиль не найден'},404);
   if(target.id===person.id)return respond({error:'Нельзя удалить свой профиль'},400);
   await env.DB.batch([env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(target.id),env.DB.prepare('DELETE FROM users WHERE id=?').bind(target.id)]);
   return respond({ok:true,name:target.name});
  }
  if(path==='/api/guest/estimates' && request.method==='GET'){
   const colleague=await env.DB.prepare('SELECT name,state FROM users WHERE name=?').bind(new URL(request.url).searchParams.get('name')||'').first();
   if(!colleague)return respond({error:'Профиль не найден'},404);
   const state=JSON.parse(colleague.state);
   return respond({name:colleague.name,estimates:state.estimates,profile:state.profile});
  }
  if(path==='/api/state' && request.method==='GET'){const state=JSON.parse(person.state);if(!state.catalogSeeded){const ids=new Set(state.catalog.map(row=>row.id));state.catalog.push(...initialCatalog.filter(row=>!ids.has(row.id)));state.catalogSeeded=true;}if(!state.houseTemplateSeeded){if(!state.templates.some(row=>row.title==='Частный дом'))state.templates.push(houseTemplate);state.houseTemplateSeeded=true;}return respond({...state,name:person.name});}
  if(path==='/api/state' && request.method==='PUT'){
   const {state,revision}=await parse(request);
   const old=JSON.parse(person.state);
   if(revision!==old.revision)return respond({error:'Данные обновлены на другом устройстве',state:old},409);
   if(!state||!Array.isArray(state.catalog)||!Array.isArray(state.estimates)||!Array.isArray(state.templates)||!state.profile)return respond({error:'Некорректные данные'},400);
   state.name=person.name;
   state.revision=old.revision+1;
   const updated=await env.DB.prepare('UPDATE users SET state=? WHERE id=? AND state=?').bind(JSON.stringify(state),person.id,person.state).run();
   if(!updated.meta.changes)return respond({error:'Данные обновлены на другом устройстве'},409);
   return respond({...state,name:person.name});
  }
  return respond({error:'Не найдено'},404);
 }
 return null;
}
export default {async fetch(request,env){try{const response=await handle(request,env);if(response)return response;return env.ASSETS.fetch(request);}catch(error){return respond({error:error.message},500);}}};
