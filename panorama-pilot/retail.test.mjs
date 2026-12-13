import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRetail, supplier, shopA, shopB } from './retail.mjs';
const id=(brand,sku)=>({brand,sku});
const peeler=id('DEMO-A','001');
const pan=id('DEMO-A','009');
const other=id('DEMO-B','001');
const config={items:[{...peeler,priceKopecks:210000}]};
const deny=(fn,status)=>assert.throws(fn,e=>e.status===status);
function active() {
  const r=makeRetail();
  const prop=r.propose(shopA,0,config.items);
  r.approve(supplier,'shop-demo-a',prop.id);
  return r;
}
test('only a mutually approved matrix is visible; no automatic full supplier catalogue',()=>{
  const r=makeRetail();
  const a=r.propose(shopA,0,config.items);
  assert.deepEqual(r.show('shop-demo-a').items,[]);
  deny(()=>r.approve(shopA,'shop-demo-a',a.id),403);
  r.approve(supplier,'shop-demo-a',a.id);
  assert.deepEqual(r.show('shop-demo-a').items.map(({brand,sku})=>({brand,sku})),[peeler]);
  assert.deepEqual(r.show('shop-demo-b').items,[]);
  const b=r.propose(shopA,1,[...config.items,{...pan,priceKopecks:300000}]);
  assert.deepEqual(r.show('shop-demo-a').items.map(({brand,sku})=>({brand,sku})),[peeler]);
  deny(()=>r.approve(supplier,'shop-demo-b',b.id),404);
  r.approve(supplier,'shop-demo-a',b.id);
  assert.equal(r.show('shop-demo-a').items.length,2);
  deny(()=>r.propose(shopA,1,config.items),409);
});
test('stock with no verified shop shelf is under order, shop shelf differs from supplier stock',()=>{
  const r=active();
  assert.deepEqual(r.show('shop-demo-a').items.map(i=>i.availability),['ask']);
  deny(()=>r.setShelf(supplier,peeler,5),403);
  deny(()=>r.setShelf(shopA,other,5),422);
  r.setShelf(shopA,peeler,3);
  assert.deepEqual(r.show('shop-demo-a').items.map(i=>i.availability),['in-shop']);
  r.setShelf(shopA,peeler,0);
  assert.deepEqual(r.show('shop-demo-a').items.map(i=>i.availability),['ask']);
});
test('retail pickup requires shop confirmation, hides buyers from supplier, handoff is SKU and quantity only',()=>{
  const r=active();
  r.setShelf(shopA,peeler,1);
  deny(()=>r.request('shop-demo-a',{...other,quantity:1}),422);
  deny(()=>r.request('shop-demo-a',{...peeler,quantity:1,contact:'real-contact-not-allowed'}),422);
  const x=r.request('shop-demo-a',{...peeler,quantity:1});
  assert.equal(x.status,'requested');
  deny(()=>r.pickup(shopA,x.id),409);
  deny(()=>r.orders(supplier),403);
  assert.deepEqual(r.orders(shopB),[]);
  deny(()=>r.confirm(shopB,x.id),404);
  assert.equal(r.confirm(shopA,x.id).status,'reserved');
  const y=r.request('shop-demo-a',{...peeler,quantity:1});
  deny(()=>r.confirm(shopA,y.id),409);
  r.pickup(shopA,x.id);
  assert.equal(r.orders(shopA)[0].status,'picked-up');
  assert.deepEqual(r.restock(shopA,x.id),{items:[{...peeler,quantity:1}]});
});
test('new matrix can remove an article but cannot erase a confirmed pickup',()=>{
  const r=active();
  r.setShelf(shopA,peeler,1);
  const x=r.request('shop-demo-a',{...peeler,quantity:1});
  r.confirm(shopA,x.id);
  const n=r.propose(shopA,1,[]);
  r.approve(supplier,'shop-demo-a',n.id);
  deny(()=>r.request('shop-demo-a',{...peeler,quantity:1}),422);
  assert.equal(r.pickup(shopA,x.id).status,'picked-up');
  deny(()=>r.restock(shopA,x.id),409);
});
