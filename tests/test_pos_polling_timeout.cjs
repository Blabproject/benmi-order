const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('a stalled orders request aborts, releases polling and allows the next refresh',async()=>{
  const source=fs.readFileSync('js/orders-core.js','utf8');
  const start=source.indexOf('async function fetchOrders()');
  const end=source.indexOf('\n}',start)+2;
  let deadline,requests=0,cleared=0;
  const context={AbortController,WORKER_BASE:'https://example.invalid',lastOrdersETag:'',
    posSessionVersion:0,isPosAuthLocked:()=>false,getTenantIdFromUrl:()=> 'fixture',console:{warn(){},error(){}},
    setTimeout(callback,delay){assert.equal(delay,8000);deadline=callback;return 1;},
    clearTimeout(){cleared++;},
    fetch:async(_url,{signal})=>{requests++;return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'}))));}
  };
  vm.runInNewContext('let isFetchingOrders=false;'+source.slice(start,end)+';this.refresh=fetchOrders;',context);
  const stalled=context.refresh();await context.refresh();assert.equal(requests,1);
  deadline();await stalled;assert.equal(cleared,1);
  context.fetch=async()=>{requests++;return{status:304};};
  await context.refresh();assert.equal(requests,2);assert.equal(cleared,2);
});

test('polling discards an orders payload decoded after the POS session changes', async () => {
  const source = fs.readFileSync('js/orders-core.js', 'utf8');
  const start = source.indexOf('async function fetchOrders()');
  const end = source.indexOf('\n}', start) + 2;
  let finishBody;
  let startedDecoding;
  const decoding = new Promise(resolve => { startedDecoding = resolve; });
  const context = {
    AbortController, setTimeout, clearTimeout,
    WORKER_BASE: 'https://example.invalid',
    getTenantIdFromUrl: () => 'fixture',
    isPosAuthLocked: () => false,
    posSessionVersion: 0,
    latestOrders: [],
    lastOrdersETag: '',
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => '"stale-session"' },
      json() {
        startedDecoding();
        return new Promise(resolve => { finishBody = resolve; });
      }
    })
  };
  vm.runInNewContext('let isFetchingOrders=false;' + source.slice(start, end) + ';this.refresh=fetchOrders;', context);
  const request = context.refresh();
  await decoding;
  context.posSessionVersion += 1;
  finishBody([{ key: 'SESSION-OLD', status: 'PAID' }]);
  await request;
  assert.deepEqual(context.latestOrders, []);
  assert.equal(context.lastOrdersETag, '');
});
