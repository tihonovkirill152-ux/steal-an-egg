const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer}=require('ws');
const page=path.join(__dirname,'public','index.html');
const server=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});fs.createReadStream(page).pipe(r)});
const wss=new WebSocketServer({server,maxPayload:1024});

const W=3000,H=600,BASE=300,TREAD={x:40,y:420,w:160,h:130};
const RATE=[3,7,15,30,60,100],UP=[100,500,2500,10000,40000];
const TRAILS=[{m:1,c:0},{m:1.15,c:200},{m:1.35,c:1500},{m:1.6,c:10000}];
const nests=[[700,170,10],[1200,260,50],[1700,370,200],[2200,500,800],[2700,650,3000]]
 .map(([x,speed,coins])=>({x,y:300,speed,coins,mx:x+70,my:300,thief:null,wake:0,cool:0}));
const saves=new Map(),players=new Map();

const move=p=>Math.min(150+p.speed*0.5,900)*TRAILS[p.trail].m;
const send=(ws,o)=>ws.readyState===1&&ws.send(JSON.stringify(o));
const home=p=>{p.x=150;p.y=250;p.dx=p.dy=0};
function drop(p){for(const n of nests)if(n.thief===p){n.thief=null;n.cool=2}}

wss.on('connection',ws=>{
 let p=null,tries=0;
 ws.on('message',raw=>{
  let m;try{m=JSON.parse(raw)}catch{return}
  if(!m)return;
  if(m.t==='join'&&!p){
   const nick=String(m.nick||'').trim().slice(0,14)||'Игрок';
   let key=saves.has(m.key)?m.key:crypto.randomUUID();
   if([...players.values()].some(o=>o.key===key))key=crypto.randomUUID();
   if(!saves.has(key))saves.set(key,{speed:0,coins:0,level:1,trail:0,owned:[0]});
   p={id:crypto.randomUUID().slice(0,8),key,nick,ws,admin:false,...saves.get(key)};
   home(p);players.set(p.id,p);send(ws,{t:'hi',id:p.id,key});
  }
  if(!p)return;
  if(m.t==='dir'){
   const x=Number(m.x)||0,y=Number(m.y)||0,l=Math.max(1,Math.hypot(x,y));p.dx=x/l;p.dy=y/l;
  }
  if(m.t==='upgrade'&&p.level<6&&p.coins>=UP[p.level-1]){p.coins-=UP[p.level-1];p.level++}
  if(m.t==='trail'){
   const i=m.i,t=Number.isInteger(i)&&TRAILS[i];if(!t)return;
   if(p.owned.includes(i))p.trail=i;
   else if(p.coins>=t.c){p.coins-=t.c;p.owned=[...p.owned,i];p.trail=i}
  }
  if(m.t==='admin'&&tries<5){
   const code=process.env.ADMIN_CODE;
   if(code&&m.code===code){p.admin=true;send(ws,{t:'msg',text:'Ты админ'})}
   else{tries++;send(ws,{t:'msg',text:'Неверный код'})}
  }
  if(m.t==='cmd'&&p.admin){
   const [c,a,b]=String(m.text).trim().split(/\s+/);
   const o=[...players.values()].find(o=>o.nick===a);
   if(!o)return send(ws,{t:'msg',text:'Игрок не найден'});
   const v=Math.max(0,Math.min(1e9,Number(b)||0));
   if(c==='/speed')o.speed=v;
   else if(c==='/coins')o.coins=v;
   else if(c==='/kick')o.ws.close();
   else return send(ws,{t:'msg',text:'Команды: /speed ник число, /coins ник число, /kick ник'});
   send(ws,{t:'msg',text:'Готово'});
  }
 });
 ws.on('close',()=>{if(p){drop(p);players.delete(p.id)}});
});

const DT=0.05;
setInterval(()=>{
 for(const p of players.values()){
  const s=move(p);
  p.x=Math.max(15,Math.min(W-15,p.x+(p.dx||0)*s*DT));
  p.y=Math.max(15,Math.min(H-15,p.y+(p.dy||0)*s*DT));
  if(p.x>TREAD.x&&p.x<TREAD.x+TREAD.w&&p.y>TREAD.y&&p.y<TREAD.y+TREAD.h)p.speed+=RATE[p.level-1]*DT;
 }
 for(const n of nests){
  n.cool=Math.max(0,n.cool-DT);
  const t=n.thief;
  if(!t){
   const d=Math.hypot(n.x+70-n.mx,n.y-n.my),step=Math.min(d,n.speed*DT);
   if(d>0){n.mx+=(n.x+70-n.mx)/d*step;n.my+=(n.y-n.my)/d*step}
   if(!n.cool&&d<5)for(const p of players.values())
    if(Math.hypot(p.x-n.x,p.y-n.y)<35&&!nests.some(o=>o.thief===p)){n.thief=p;n.wake=0.4;break}
   continue;
  }
  if(t.x<BASE){t.coins+=n.coins;n.thief=null;n.cool=3;send(t.ws,{t:'msg',text:'+'+n.coins+' монет'});continue}
  if((n.wake-=DT)>0)continue;
  const d=Math.hypot(t.x-n.mx,t.y-n.my),step=Math.min(d,n.speed*DT);
  if(d>0){n.mx+=(t.x-n.mx)/d*step;n.my+=(t.y-n.my)/d*step}
  if(Math.hypot(t.x-n.mx,t.y-n.my)<35){drop(t);home(t);send(t.ws,{t:'msg',text:'Монстр поймал тебя! Качай скорость'})}
 }
 const state={t:'s',
  p:[...players.values()].map(p=>({id:p.id,n:p.nick,x:p.x|0,y:p.y|0,s:p.speed|0,c:p.coins,l:p.level,tr:p.trail,o:p.owned,a:p.admin})),
  n:nests.map(n=>({x:n.x,mx:n.mx|0,my:n.my|0,v:n.speed,c:n.coins,egg:!n.thief&&!n.cool,th:n.thief&&n.thief.id}))};
 for(const p of players.values()){
  saves.set(p.key,{speed:p.speed,coins:p.coins,level:p.level,trail:p.trail,owned:p.owned});
  send(p.ws,state);
 }
},DT*1000);
server.listen(process.env.PORT||3000);
