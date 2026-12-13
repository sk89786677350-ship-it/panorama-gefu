import {bindExcel} from './import-ui.js';
const $ = id=>document.getElementById(id);
const role=$('role'), status=$('status'), source=$('source'), apply=$('apply');
const amounts=new Map();
let approved=null, busy=false, orderRequest=null;
const currency=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'});
const money=n=>currency.format(n/100);
const msg=text=>{status.textContent=text;};
function el(tag,content){const e=document.createElement(tag); if(content!==undefined)e.textContent=content;return e;}
const list=(container,lines)=>container.replaceChildren(...lines.map(x=>typeof x==='string'?el('li',x):x));
const snapshotText=asOf=>new Date(asOf).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
async function call(path,body){
  const resp=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',
    headers:{Authorization:'Bearer demo-'+role.value,...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body)});
  const data=await resp.json();
  if(!resp.ok) {
    const error=new Error(data.error??'Ошибка работы стенда.');
    error.status=resp.status;
    throw error;
  }
  return data;
}
function clearPreview(){approved=null;apply.disabled=true;list($('changes'),[]);}
function action(fn){
  return async ()=>{
    if(busy)return;
    busy=true;role.disabled=true;
    try{await fn();}catch(e){
      msg(e instanceof SyntaxError?'Не удалось прочитать JSON: проверьте формат.':e.message);
    }finally{busy=false;role.disabled=false;}
  };
}
async function load(){
  const manager=role.value==='manager';
  $('stock').hidden=!manager;
  $('order').hidden=manager;
  const [catalog,orders]=await Promise.all([call('catalog'),call('orders')]);
  amounts.clear();
  $('catalog').replaceChildren(...catalog.map(p=>{
    const item=el('article');
    const states={unknown:'Остаток ещё не проверен',stale:'Снимок устарел',zero:'Нет в текущем снимке',available:'Доступно: '+p.quantity+' шт.'};
    item.append(el('h3',p.title),el('p',p.brand+' / '+p.sku),el('p',money(p.priceKopecks)),el('p',states[p.availability]));
    if(p.asOf)item.append(el('small','Снимок: '+snapshotText(p.asOf)));
    if(!manager&&p.availability==='available'){
      const label=el('label','Количество: ');
      const input=el('input');
      Object.assign(input,{type:'number',min:0,max:p.quantity,step:1,value:0,inputMode:'numeric'});
      input.setAttribute('aria-label','Количество: '+p.title+' '+p.sku);
      label.append(input);item.append(el('br'),label);
      amounts.set(p,{input,maximum:p.quantity});
    }
    return item;
  }));
  list($('orders'),orders.length?orders.map(o=>{
    const row=el('li','№ '+o.id.slice(0,8)+' · '+(o.status==='confirmed'?'Подтверждён':'Ожидает подтверждения')+' · '+money(o.totalKopecks)+(manager?' · '+o.partner:''));
    if(manager&&o.status==='pending'){
      const b=el('button','Подтвердить');b.type='button';
      b.addEventListener('click',action(async()=>{await call('orders/'+o.id+'/confirm',{}); await load(); msg('Тестовый заказ подтверждён. Отгрузка не проводилась.');}));
      row.append(' ',b);
    }
    return row;
  }):['Заказов пока нет.']);
}

bindExcel({button:$('excel-read'),input:$('excel-file'),time:$('excel-time'),source,msg,clearPreview,call,getRole:()=>role.value,action});

role.addEventListener('change',action(async()=>{
  clearPreview();source.value='';orderRequest=null;
  await load();msg('Роль изменена.');
}));
source.addEventListener('input',clearPreview);
$('fixture').addEventListener('click',action(async()=>{
  clearPreview();source.value=JSON.stringify(await call('demo-snapshot'),null,2);msg('Пример загружен. Нажмите «Проверить».');
}));
$('preview').addEventListener('click',action(async()=>{
  clearPreview();
  const raw=source.value, data=JSON.parse(raw);
  const preview=await call('stock/preview',data);
  if(raw!==source.value){msg('Снимок изменён. Проверьте снова.');return;}
  approved=raw;
  list($('changes'),preview.changes.map(c=>c.brand+' / '+c.sku+': '+(c.before??'нет снимка')+' → '+c.after));
  apply.disabled=false;msg('Снимок проверен, но ещё не применён.');
}));
apply.addEventListener('click',action(async()=>{
  if(approved===null||source.value!==approved)return;
  const payload=JSON.parse(approved);clearPreview();
  await call('stock/apply',payload);await load();msg('Новый снимок применён.');
}));
$('order').addEventListener('click',action(async()=>{
  const items=[];
  for(const [item,{input,maximum}] of amounts){
    const quantity=input.valueAsNumber;
    if(!Number.isSafeInteger(quantity)||quantity<0||quantity>maximum)throw Error('Проверьте введённые количества.');
    if(quantity)items.push({brand:item.brand,sku:item.sku,quantity});
  }
  if(!items.length)throw Error('Укажите количество хотя бы одной позиции.');
  const signature=JSON.stringify(items);
  if(orderRequest&&orderRequest.signature!==signature)throw Error('Предыдущая попытка не подтверждена. Верните прежние количества и повторите запрос.');
  orderRequest??={signature,key:crypto.randomUUID()};
  try{await call('orders',{key:orderRequest.key,items});}
  catch(e){if(e.status>=400&&e.status<500)orderRequest=null;throw e;}
  orderRequest=null;
  await load();msg('Тестовый заказ ожидает подтверждения менеджером.');
}));
action(async()=>{await load();msg('Используются только тестовые данные.');})();
