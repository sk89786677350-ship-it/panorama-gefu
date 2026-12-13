import {randomUUID} from 'node:crypto';
import {manager as supplier,alpha as shopA,beta as shopB} from './core.mjs';

export {supplier,shopA,shopB};
const identity=(brand,sku)=>JSON.stringify([brand,sku]);
const supply=new Map([
 [identity('DEMO-A','001'),{brand:'DEMO-A',sku:'001',title:'Сковорода (пример)'}],
 [identity('DEMO-A','009'),{brand:'DEMO-A',sku:'009',title:'Сотейник (пример)'}],
 [identity('DEMO-B','001'),{brand:'DEMO-B',sku:'001',title:'Тёрка (пример)'}]
]);
const eligible=new Map([
 [shopA.org,new Set([identity('DEMO-A','001'),identity('DEMO-A','009')])],
 [shopB.org,new Set([identity('DEMO-B','001')])]
]);
function fail(status,message){throw Object.assign(new Error(message),{status});}
function requireShop(actor){if(actor!==shopA&&actor!==shopB)fail(403,'Операция доступна только магазину.');}
function keyFor(x){
  if(!x||typeof x.brand!=='string'||typeof x.sku!=='string')fail(422,'Нужен точный бренд и артикул.');
  return identity(x.brand,x.sku);
}
export function makeRetail({now=Date.now, shelfMaxAge=86400000}={}){
  const shops=new Map([shopA.org,shopB.org].map(id=>[id,{version:0, items:new Map(), shelf:new Map(), reserved:new Map(), proposals:new Map(), orders:new Map()}]));
  function get(id){const s=shops.get(id);if(!s)fail(404,'Магазин не найден.');return s;}
  function available(s,key){
    const p=s.shelf.get(key);
    return p&&now()-p.at<=shelfMaxAge?Math.max(0,p.qty-(s.reserved.get(key)??0)):0;
  }
  function own(a,id){
    requireShop(a);
    const s=get(a.org), o=s.orders.get(id);
    if(!o)fail(404,'Заявка не найдена.');
    return [s,o];
  }
  return {
    propose(a,expectedVersion,items){
      requireShop(a);
      const s=get(a.org);
      if(s.version!==expectedVersion)fail(409,'Матрица уже изменилась.');
      if(!Array.isArray(items)||items.length>supply.size)fail(422,'Неверный состав матрицы.');
      const proposed=new Map();
      for(const item of items){
        const key=keyFor(item);
        if(!eligible.get(a.org).has(key)||proposed.has(key)||!Number.isSafeInteger(item.priceKopecks)||
          item.priceKopecks<1||item.priceKopecks>1000000000)
          fail(422,'Неверная или повторная позиция либо цена магазина.');
        proposed.set(key,{...supply.get(key),priceKopecks:item.priceKopecks});
      }
      const id=randomUUID();
      s.proposals.clear();
      s.proposals.set(id,{version:expectedVersion,items:proposed});
      return {id,version:expectedVersion};
    },
    approve(actor,shop,id){
      if(actor!==supplier)fail(403,'Второе согласование выполняет поставщик.');
      const s=get(shop), p=s.proposals.get(id);
      if(!p)fail(404,'Предложение этого магазина не найдено.');
      if(p.version!==s.version)fail(409,'Матрица уже изменилась.');
      s.items=p.items;s.version++;
      s.proposals.clear();
      return {version:s.version};
    },
    show(shop){
      const s=get(shop);
      return {version:s.version,items:[...s.items].map(([key,item])=>({...item,availability:available(s,key)>0?'in-shop':'ask'}))};
    },
    setShelf(a,item,qty){
      requireShop(a);
      const s=get(a.org), key=keyFor(item);
      if(!s.items.has(key)||!Number.isSafeInteger(qty)||qty<0||qty>1e6)
        fail(422,'Количество можно указать только для согласованного артикула магазина.');
      s.shelf.set(key,{qty,at:now()});
    },
    request(shop,input){
      const s=get(shop), key=keyFor(input), p=s.items.get(key);
      if(!p||!Number.isSafeInteger(input.quantity)||input.quantity<1||input.quantity>10||
        Object.keys(input).some(k=>!['brand','sku','quantity'].includes(k)))fail(422,'Только согласованный товар и количество, без контактных данных.');
      const order={id:randomUUID(),brand:p.brand,sku:p.sku,quantity:input.quantity,unitPriceKopecks:p.priceKopecks,
        matrixVersion:s.version,status:'requested'};
      s.orders.set(order.id,order);
      return {...order};
    },
    orders(a){requireShop(a);return structuredClone([...get(a.org).orders.values()]);},
    confirm(a,id){
      const [s,o]=own(a,id), key=keyFor(o);
      if(o.status==='reserved')return {...o};
      if(o.status!=='requested'||!s.items.has(key)||available(s,key)<o.quantity)
        fail(409,'Нет подтверждённого наличия в магазине. Резерв не создан.');
      s.reserved.set(key,(s.reserved.get(key)??0)+o.quantity);
      o.status='reserved';
      return {...o};
    },
    pickup(a,id){
      const [s,o]=own(a,id), key=keyFor(o);
      if(o.status==='picked-up')return {...o};
      if(o.status!=='reserved'||(s.shelf.get(key)?.qty??0)<o.quantity||
         now()-s.shelf.get(key).at>shelfMaxAge)fail(409,'Для выдачи нужен подтверждённый резерв и свежий остаток магазина.');
      s.reserved.set(key,s.reserved.get(key)-o.quantity);
      s.shelf.get(key).qty-=o.quantity;
      o.status='picked-up';
      return {...o};
    },
    restock(a,id){
      const [s,o]=own(a,id);
      if(o.status!=='picked-up'||!s.items.has(keyFor(o)))fail(409,'Дозаказ возможен после выдачи и только в согласованной матрице.');
      return {items:[{brand:o.brand,sku:o.sku,quantity:o.quantity}]};
    }
  };
}
