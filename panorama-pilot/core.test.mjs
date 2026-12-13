import test from 'node:test';
import assert from 'node:assert/strict';
import { makePilot, manager, alpha, beta } from './core.mjs';

const stamp = '2026-12-13T18:00:00Z';
const rows = [
  {brand:'DEMO-A',sku:'001',quantity:3}, {brand:'DEMO-B',sku:'001',quantity:2},
  {brand:'DEMO-A',sku:'009',quantity:0},
];
const data = {asOf:stamp, expectedVersion:0, rows};
const setup = () => makePilot({now: () => Date.parse('2026-12-13T18:01:00Z')});
const item = {brand:'DEMO-A',sku:'001',quantity:2};
function start() { const p=setup(); p.apply(manager,data); return p; }
function error(fn, status) { assert.throws(fn, e=>e.status===status); }

test('no snapshot is unknown, not zero; matrix allows only exact brand+SKU', ()=>{
  const p=setup();
  const visible=p.catalog(alpha);
  assert.deepEqual(visible.map(({brand,sku})=>[brand,sku]), [['DEMO-A','001'],['DEMO-A','009']]);
  assert(visible.every(x=>x.availability==='unknown' && x.quantity===null));
  assert.equal(p.catalog(beta)[0].brand,'DEMO-B');
  error(()=>p.catalog({role:'partner',org:'foreign'}),403);
});
test('preview never mutates; duplicate, number rather than text SKU, future and incomplete fail closed', ()=>{
  const p=setup();
  assert.equal(p.preview(manager,data).rows,3);
  assert.equal(p.catalog(alpha)[0].quantity,null);
  for (const input of [
    {...data,rows:rows.slice(0,2)}, {...data,rows:[...rows,rows[0]]},
    {...data,rows:[{...rows[0],sku:1},...rows.slice(1)]},
    {...data,rows:[{...rows[0],quantity:-1},...rows.slice(1)]},
    {...data,asOf:'2026-12-14T00:00:00Z'}
  ]) error(()=>p.apply(manager,input),422);
  error(()=>p.apply(alpha,data),403);
  assert.equal(p.catalog(alpha)[0].quantity,null);
});
test('snapshot persists version, zero hides ordering but matrix unchanged; conflicts do not mutate', ()=>{
  const p=start();
  assert.equal(p.catalog(alpha)[1].availability,'zero');
  assert.equal(p.catalog(alpha)[0].priceKopecks,125050);
  error(()=>p.apply(manager,data),409);
  error(()=>p.apply(manager,{...data,expectedVersion:1,asOf:'2026-12-12T18:00:00Z'}),409);
  assert.equal(p.catalog(alpha)[0].quantity,3);
});
test('older-than-policy snapshot is labelled stale and cannot be used for a test order', ()=>{
  const p=setup();
  p.apply(manager,{...data,asOf:'2026-12-10T18:00:00Z'});
  assert.equal(p.catalog(alpha)[0].availability,'stale');
  assert.equal(p.catalog(alpha)[0].quantity,null);
  error(()=>p.submit(alpha,{key:'trial-01',items:[item]}),409);
});
test('price comes from server, foreign allocations/B2C denied, retry idempotent, own orders only', ()=>{
  const p=start();
  error(()=>p.submit(alpha,{key:'trial-01',items:[{...item,brand:'DEMO-B'}]}),422);
  error(()=>p.submit(alpha,{key:'trial-01',items:[item],channel:'retail'}),422);
  const o=p.submit(alpha,{key:'trial-01',items:[{...item,priceKopecks:1}]});
  assert.equal(o.totalKopecks,250100);
  assert.equal(o.status,'pending');
  assert.equal(p.submit(alpha,{key:'trial-01',items:[item]}).id,o.id);
  error(()=>p.submit(alpha,{key:'trial-01',items:[{...item,quantity:1}]}),409);
  assert.deepEqual(p.orders(beta),[]);
  error(()=>p.confirm(beta,o.id),403);
  const ok=p.confirm(manager,o.id);
  assert.equal(ok.status,'confirmed');
  assert.equal(p.confirm(manager,o.id).id,o.id);
  assert.equal(p.catalog(alpha)[0].quantity,1);
});
test('two pending orders cannot confirm against the same stock; confirmations must survive new snapshot', ()=>{
  const p=start();
  const a=p.submit(alpha,{key:'trial-01',items:[item]});
  const b=p.submit(alpha,{key:'trial-02',items:[item]});
  p.confirm(manager,a.id);
  error(()=>p.confirm(manager,b.id),409);
  p.apply(manager,{...data,expectedVersion:1,asOf:'2026-12-13T18:00:30Z'});
  assert.equal(p.catalog(alpha)[0].quantity,1);
  assert.equal(p.orders(alpha).find(x=>x.id===b.id).status,'pending');
});
