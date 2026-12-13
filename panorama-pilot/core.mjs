import { randomUUID } from 'node:crypto';

export const manager=Object.freeze({role:'manager',org:'supplier-demo'});
export const alpha=Object.freeze({role:'partner',org:'shop-demo-a'});
export const beta=Object.freeze({role:'partner',org:'shop-demo-b'});
const pair=(brand,sku)=>JSON.stringify([brand,sku]);
const products=[
  {brand:'DEMO-A',sku:'001',title:'Сковорода (пример)',priceKopecks:125050},
  {brand:'DEMO-B',sku:'001',title:'Тёрка (пример)',priceKopecks:65000},
  {brand:'DEMO-A',sku:'009',title:'Сотейник (пример)',priceKopecks:199900},
].map(p=>[pair(p.brand,p.sku),Object.freeze(p)]);
const matrix=new Map([
 [alpha.org,new Set([products[0][0],products[2][0]])],
 [beta.org,new Set([products[1][0]])]
]);
const catalogItems=new Map(products);
const isManager=a=>a===manager;
function fail(status,message){throw Object.assign(new Error(message),{status});}
function isPartner(a){return a===alpha || a===beta;}
function auth(a){if(!isManager(a)&&!isPartner(a))fail(403,'Нет доступа.');}
function stockRole(a){if(!isManager(a)) fail(403,'Операция только для менеджера.');}
function identity(row) {
  if (!row || typeof row.brand!=='string' || typeof row.sku!=='string') fail(422,'Бренд и артикул должны быть текстом.');
  return pair(row.brand,row.sku);
}
export function makePilot({now=Date.now, maxAgeMs=86400000}={}) {
  let snapshot=null;
  const orders=new Map();
  const requests=new Map();
  const reservations=new Map();
  const version=()=>snapshot?.version??0;
  const isFresh=()=>!!snapshot && now()-Date.parse(snapshot.asOf)<=maxAgeMs;
  const available=id=>Math.max(0,(snapshot?.counts.get(id)??0)-(reservations.get(id)??0));
  function validate(a,input) {
    stockRole(a);
    if(!input || input.expectedVersion!==version())fail(409,'Снимок уже изменился. Проверьте текущую версию.');
    const {asOf,rows}=input;
    if(typeof asOf!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(asOf)) fail(422,'Укажите дату выгрузки в UTC.');
    const nextDate=Date.parse(asOf);
    const canonical=asOf.includes('.')?asOf:asOf.replace('Z','.000Z');
    if (!Number.isFinite(nextDate)||new Date(nextDate).toISOString()!==canonical||nextDate>now()) fail(422,'Дата выгрузки некорректна или ещё не наступила.');
    if(snapshot && nextDate<=Date.parse(snapshot.asOf))fail(409,'Выгрузка не новее текущей.');
    if(!Array.isArray(rows)||rows.length!==products.length)fail(422,'В тестовом полном снимке ожидаются все три позиции, включая нули.');
    const counts=new Map();
    for(const row of rows) {
      const id=identity(row);
      if(!catalogItems.has(id)||counts.has(id)||!Number.isSafeInteger(row.quantity)||row.quantity<0||row.quantity>1e6) fail(422,'Неизвестная или повторная позиция либо неверное количество.');
      counts.set(id,row.quantity);
    }
    return {asOf:canonical,version:version()+1,counts};
  }
  function describe(s) {
    return {asOf:s.asOf,version:s.version,rows:s.counts.size,
       changes:products.map(([id,p])=>({brand:p.brand,sku:p.sku,before:snapshot?.counts.get(id)??null,after:s.counts.get(id)}))};
  }
  return {
    catalog(a){
      auth(a);
      return products.filter(([id])=>isManager(a)||matrix.get(a.org).has(id)).map(([id,p])=>{
        const quantity=isFresh()?available(id):null;
        return {...p,quantity,asOf:snapshot?.asOf??null,availability:!snapshot?'unknown':quantity===null?'stale':quantity===0?'zero':'available'};
      });
    },
    snapshotInfo(a){stockRole(a);return {version:version(),asOf:snapshot?.asOf??null};},
    preview(a,input){return describe(validate(a,input));},
    apply(a,input){const next=validate(a,input); const result=describe(next); snapshot=next; return result;},
    orders(a){auth(a);return structuredClone([...orders.values()].filter(o=>isManager(a)||o.partner===a.org));},
    submit(a,input){
      if(!isPartner(a))fail(403,'Заказ доступен только партнёру.');
      if(!input || !/^[A-Za-z0-9-]{8,80}$/.test(input.key??'') || typeof input.key!=='string' ||
        (input.channel!==undefined && input.channel!=='wholesale') || !Array.isArray(input.items) ||
        !input.items.length || input.items.length>products.length) fail(422,'Нужен оптовый заказ с позициями.');
      const seen=new Set();
      const items=input.items.map(row=>{
        const id=identity(row), p=catalogItems.get(id);
        if(!p||!matrix.get(a.org).has(id)||seen.has(id)||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>1e6)
          fail(422,'Проверьте состав заказа и количество в согласованной матрице.');
        seen.add(id);
        return {brand:p.brand,sku:p.sku,quantity:row.quantity,unitPriceKopecks:p.priceKopecks};
      }).sort((x,y)=>pair(x.brand,x.sku).localeCompare(pair(y.brand,y.sku)));
      const key=pair(a.org,input.key);
      const signature=JSON.stringify(items.map(({brand,sku,quantity})=>[brand,sku,quantity]));
      const previous=requests.get(key);
      if(previous) {
        if(previous.signature!==signature)fail(409,'Одинаковый ключ нельзя использовать для другого заказа.');
        return structuredClone(orders.get(previous.id));
      }
      if(!isFresh()||items.some(x=>x.quantity>available(pair(x.brand,x.sku))))fail(409,'Нет актуального подтверждённого количества для заказа.');
      const order={id:randomUUID(),partner:a.org,supplier:manager.org,currency:'RUB',channel:'wholesale',status:'pending',
        createdAt:new Date(now()).toISOString(),snapshotVersion:version(),items,
        totalKopecks:items.reduce((sum,x)=>sum+x.quantity*x.unitPriceKopecks,0)};
      orders.set(order.id,order); requests.set(key,{signature,id:order.id});
      return structuredClone(order);
    },
    confirm(a,id){
      stockRole(a);
      const order=orders.get(id);
      if(!order)fail(404,'Заказ не найден.');
      if(order.status==='confirmed')return structuredClone(order);
      if(!isFresh()||order.items.some(x=>x.quantity>available(pair(x.brand,x.sku))))fail(409,'Не хватает актуального остатка; заказ не изменён.');
      for(const item of order.items){
        const key=pair(item.brand,item.sku);
        reservations.set(key,(reservations.get(key)??0)+item.quantity);
      }
      order.status='confirmed';
      order.confirmedAt=new Date(now()).toISOString();
      return structuredClone(order);
    }
  };
}
