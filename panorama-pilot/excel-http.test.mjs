import {spawnSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {demoServer} from './server.mjs';
const python=process.platform==='win32'?'python':'python3';
test('Excel bytes normalize on loopback without applying any stock; only manager and XLSX are accepted',async t=>{
  const s=demoServer();
  await new Promise((ok,fail)=>s.listen(0,'127.0.0.1',ok).once('error',fail));
  t.after(()=>new Promise(ok=>s.close(ok)));
  const host='http://127.0.0.1:'+s.address().port;
  const gen=spawnSync(python,['-B','-c','import sys; from test_excel import workbook; sys.stdout.buffer.write(workbook())'],
    {cwd:fileURLToPath(new URL('.',import.meta.url))});
  assert.equal(gen.status,0,gen.stderr?.toString());
  const upload=(role,bytes)=>fetch(host+'/api/excel/rows',{method:'POST',headers:{
    Authorization:'Bearer demo-'+role,'Content-Type':'application/octet-stream'},body:bytes});
  assert.equal((await upload('partner-a',gen.stdout)).status,403);
  assert.equal((await upload('manager',Buffer.from('not-xlsx'))).status,422);
  const x=await upload('manager',gen.stdout);
  assert.equal(x.status,200);
  assert.deepEqual(await x.json(),{rows:[{brand:'DEMO-A',sku:'001',quantity:3}]});
  const catalog=await fetch(host+'/api/catalog',{headers:{Authorization:'Bearer demo-partner-a'}});
  assert.equal((await catalog.json())[0].availability,'unknown');
});
