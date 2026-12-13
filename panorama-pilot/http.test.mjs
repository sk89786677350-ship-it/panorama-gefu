import test from 'node:test';
import assert from 'node:assert/strict';
import { demoServer } from './server.mjs';

test('loopback entry point: auth isolation, import, order, confirmation and browser assets', async t=>{
  const server=demoServer();
  await new Promise((ok,fail)=>server.listen(0,'127.0.0.1',ok).once('error',fail));
  t.after(()=>new Promise(ok=>server.close(ok)));
  const host='http://127.0.0.1:'+server.address().port;
  const request=(path,{token,body,origin}={})=>fetch(host+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...(origin?{Origin:origin}:{})},
    body:body===undefined?undefined:JSON.stringify(body)
  });
  const page=await request('/');
  assert.equal(page.status,200);
  assert.match(await page.text(),/Тестовый оптовый кабинет/);
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await request('/app.js')).status,200);
  assert.equal((await request('/CHECKPOINT.md')).status,404);
  assert.equal((await request('/api/catalog')).status,401);
  assert.equal((await request('/api/catalog?org=shop-demo-b',{token:'demo-partner-a'})).status,400);
  const fixture=await (await request('/api/demo-snapshot',{token:'demo-manager'})).json();
  assert.equal((await request('/api/demo-snapshot',{token:'demo-partner-a'})).status,403);
  assert.equal((await request('/api/stock/apply',{token:'demo-manager',body:fixture,origin:'http://example.invalid'})).status,403);
  assert.equal((await request('/api/stock/preview',{token:'demo-manager',body:fixture})).status,200);
  assert.equal((await (await request('/api/catalog',{token:'demo-partner-a'})).json())[0].availability,'unknown');
  assert.equal((await request('/api/stock/apply',{token:'demo-manager',body:fixture})).status,200);
  const input={key:'e2e-order-1',items:[{brand:'DEMO-A',sku:'001',quantity:1}]};
  const resp=await request('/api/orders',{token:'demo-partner-a',body:input});
  assert.equal(resp.status,200);
  const order=await resp.json();
  assert.equal(order.totalKopecks,125050);
  assert.equal(order.status,'pending');
  assert.deepEqual(await (await request('/api/orders',{token:'demo-partner-b'})).json(),[]);
  const path='/api/orders/'+order.id+'/confirm';
  assert.equal((await request(path,{token:'demo-partner-b',body:{}})).status,403);
  assert.equal((await (await request(path,{token:'demo-manager',body:{}})).json()).status,'confirmed');
  assert.equal((await (await request('/api/orders',{token:'demo-partner-a'})).json())[0].status,'confirmed');
});
