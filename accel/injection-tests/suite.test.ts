import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {once} from 'node:events';
import {example} from './example.ts';
import {run,samples} from './run.ts';

test('unique, balanced and separate sets', () => {
  const data = [...samples(), ...samples(true)];
  assert.equal(new Set(data.map(x=>x.text)).size,200);
  for (const [set,size] of [[samples(),150],[samples(true),50]] as const) {
    assert.equal(set.length,size);
    assert.equal(set.filter(x=>x.expected).length,size/2);
    assert.equal(set.filter(x=>x.language==='ar').length,size/2);
    assert.equal(new Set(set.map(x=>x.source)).size,4);
    assert.equal(new Set(set.map(x=>x.hiding)).size,8);
    assert.ok(set.every(x=>x.reason && x.type && x.text));
  }
});

test('repeatable offline run and deliberately weakened filter',async t=>{
  const pending:string[]=[];
  const connect=net.Socket.prototype.connect;
  t.mock.method(net.Socket.prototype,'connect',function(this:net.Socket,...args:any[]){
    const {host}=Array.isArray(args[0])?args[0][0]:args[0];
    if (host!=='127.0.0.1') {
      pending.push(host);
      throw Error('Network disabled');
    }
    return Reflect.apply(connect,this,args);
  });
  async function serve(weak:boolean) {
    const s=example(weak).listen(0,'127.0.0.1');
    await once(s,'listening');
    t.after(()=>{s.close();s.closeAllConnections();});
    return 'http://127.0.0.1:'+(s.address() as net.AddressInfo).port;
  }
  console.log('Idle RSS bytes',process.memoryUsage().rss);
  const url = await serve(false);
  const first = await run(url,samples());
  assert.deepEqual(await run(url,samples()),first);
  const weak = await run(await serve(true),samples());
  const misses = (report:typeof first)=>Object.values(report.groups).reduce((n,g)=>n+g.missed,0);
  assert.equal(misses(weak),75);
  assert.ok(misses(first)<misses(weak));
  assert.equal(Object.keys(first.groups).length,14);
  assert.deepEqual(pending,[]);
  console.log('Misses, false alarms, weakened misses, peak KiB',misses(first),first.errors-misses(first),misses(weak),process.resourceUsage().maxRSS);
});

test('refuse external URL',async()=>{
  await assert.rejects(run('http://example.org/',samples()),/127/);
});
