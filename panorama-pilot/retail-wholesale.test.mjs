import test from 'node:test';
import assert from 'node:assert/strict';
import {makePilot,manager,alpha,beta} from './core.mjs';
import {makeRetail,supplier,shopA} from './retail.mjs';

test('picked-up retail item can become one wholesale order without buyer data',()=>{
  const b2b=makePilot();
  b2b.apply(manager,{asOf:new Date().toISOString(),expectedVersion:0,rows:[
    {brand:'DEMO-A',sku:'001',quantity:3},{brand:'DEMO-B',sku:'001',quantity:2},{brand:'DEMO-A',sku:'009',quantity:0}
  ]});
  const retail=makeRetail(), item={brand:'DEMO-A',sku:'001',quantity:1};
  const draft=retail.propose(shopA,0,[{brand:item.brand,sku:item.sku,priceKopecks:250000}]);
  retail.approve(supplier,shopA.org,draft.id);
  retail.setShelf(shopA,item,1);
  const request=retail.request(shopA.org,item);
  retail.confirm(shopA,request.id);
  retail.pickup(shopA,request.id);
  const restock=retail.restock(shopA,request.id);
  const order=b2b.submit(alpha,{key:'same-local-draft',...restock});
  assert.equal(order.totalKopecks,125050);
  assert.notEqual(order.id,request.id);
  assert(!JSON.stringify(order).includes(request.id));
  assert.equal(order.items[0].sku,'001');
  assert.equal(b2b.submit(alpha,{key:'same-local-draft',...restock}).id,order.id);
  assert.deepEqual(b2b.orders(beta),[]);
  assert.equal(b2b.confirm(manager,order.id).status,'confirmed');
});
