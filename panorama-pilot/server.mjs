import {createServer} from 'node:http'; import {parseUpload} from './excel.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {makePilot,manager,alpha,beta} from './core.mjs';

const accounts=new Map([
 ['Bearer demo-manager',manager], ['Bearer demo-partner-a',alpha], ['Bearer demo-partner-b',beta]
]);
const assets=new Map([['/',['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/import-ui.js',['import-ui.js','text/javascript']], ['/style.css',['style.css','text/css']]]
  .map(([url,[file,mime]])=>[url,[readFileSync(new URL(file,import.meta.url)),mime]]));
const bad=(status,message)=>Object.assign(new Error(message),{status});
async function readJson(req) {
  if(req.headers['content-type']!=='application/json')throw bad(415,'Ожидается JSON.');
  const limit=16*1024;
  if(Number(req.headers['content-length'])>limit)throw bad(413,'Слишком большой запрос.');
  let n=0, chunks=[];
  for await (const c of req.iterator({destroyOnReturn:false})){
    n+=c.length;
    if(n>limit){req.resume();throw bad(413,'Слишком большой запрос.');}
    chunks.push(c);
  }
  try{
    const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
    return value;
  }catch{throw bad(400,'Не удалось прочитать JSON.');}
}
export function demoServer(){
  const pilot=makePilot();
  return createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    const port=res.socket.localPort;
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    const json=(data,status=200)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(data));
    };
    try{
      if(!['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
         ![ '127.0.0.1:'+port, 'localhost:'+port ].includes(req.headers.host))throw bad(403,'Стенд доступен только локально.');
      if(req.headers.origin && req.headers.origin!=='http://'+req.headers.host)throw bad(403,'Источник запроса не разрешён.');
      const route=new URL(req.url,'http://'+req.headers.host);
      if(route.search)throw bad(400,'Параметры URL не поддерживаются.');
      const p=route.pathname;
      if(req.method==='GET' && assets.has(p)){
        const [bytes,mime]=assets.get(p);
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'});res.end(bytes);return;
      }
      if(!p.startsWith('/api/'))throw bad(404,'Не найдено.');
      const actor=accounts.get(req.headers.authorization);
      if(!actor)throw bad(401,'Выберите тестовую роль.');
      const get=req.method==='GET';
      const post=req.method==='POST';
      if(get&&p==='/api/catalog') return json(pilot.catalog(actor));
      if(get&&p==='/api/orders') return json(pilot.orders(actor));
      if(get&&p==='/api/snapshot-info') return json(pilot.snapshotInfo(actor));
      if(get&&p==='/api/demo-snapshot'){
        const info=pilot.snapshotInfo(actor);
        return json({asOf:new Date().toISOString(),expectedVersion:info.version,rows:[
          {brand:'DEMO-A',sku:'001',quantity:3},{brand:'DEMO-B',sku:'001',quantity:2},{brand:'DEMO-A',sku:'009',quantity:0}
        ]});
      }
      if(post&&p==='/api/excel/rows'){pilot.snapshotInfo(actor);return json(await parseUpload(req));}
      if(post&&p==='/api/stock/preview') return json(pilot.preview(actor,await readJson(req)));
      if(post&&p==='/api/stock/apply') return json(pilot.apply(actor,await readJson(req)));
      if(post&&p==='/api/orders') return json(pilot.submit(actor,await readJson(req)));
      const m=p.match(/^\/api\/orders\/([0-9a-f-]{36})\/confirm$/);
      if(post&&m){await readJson(req);return json(pilot.confirm(actor,m[1]));}
      throw bad(404,'Не найдено.');
    }catch(e){json({error:e.status?e.message:'Не удалось выполнить запрос.'},e.status??500);}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const port=Number(process.env.PANORAMA_DEMO_PORT??17432);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Недопустимый порт стенда');
  demoServer().listen(port,'127.0.0.1',()=>console.log('ПАНОРАМА: http://127.0.0.1:'+port));
}
