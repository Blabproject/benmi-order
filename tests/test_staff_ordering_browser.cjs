const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {fixture}=require('./helpers/staff-ordering.cjs');
const {handleStaffRoute}=require('../benmi-worker-official/src/modules/staff.ts');
const {getConfig,updateConfig}=require('../benmi-worker-official/src/modules/config.ts');
const {createTenantRepository}=require('../benmi-worker-official/src/repositories/tenant.repository.ts');
const {invalidateBootstrapCache}=require('../benmi-worker-official/src/modules/bootstrap.ts');
const {getTenantBootstrap}=require('../benmi-worker-official/src/modules/bootstrap.ts');
const {getOptionCatalog}=require('../benmi-worker-official/src/modules/option-groups.ts');
const {chromium,webkit}=require('playwright');
for(const [name,engine] of Object.entries({chromium,webkit})) test(`${name}: shared LIFF staff creates, retries, appends and takes away`,async t=>{
 const f=await fixture(t);
 await f.apply(`UPDATE tenant_config SET features='["dine_in"]',allow_dine_in=1,allow_scheduled_pickup=0 WHERE tenant_id='a';`);
 await f.apply(`UPDATE menu_items SET badge_text='推薦',max_per_order=12,sort_order=0,image_key='meal.jpg' WHERE id='meal-a';
 INSERT INTO menu_items(id,tenant_id,category_id,name,price,badge_text,sort_order,out_of_stock_until)
 VALUES('sold-a','a','food-a','雞腿肉',70,'熱銷',1,'2099-01-01T00:00:00Z'),
 ('opt-a','a','food-a','Cơm',60,NULL,2,NULL);`);
 await f.apply(`INSERT INTO modifier_groups(id,tenant_id,name,selection_type,is_required,min_selection,max_selection,scope)
 VALUES('sauce-a','a','Sauce','single',1,1,1,'item'),
 ('opt-group-a','a','Lượng cơm','single',0,0,1,'item');
 INSERT INTO modifier_options(id,tenant_id,group_id,name,price,is_default) VALUES
 ('sauce-choice','a','sauce-a','Sauce choice',10,0),
 ('rice-less','a','opt-group-a','Ít cơm',0,0);
 INSERT INTO item_modifier_links(tenant_id,item_id,group_id) VALUES('a','meal-a','sauce-a'),('a','opt-a','opt-group-a');`);
 await f.apply(`INSERT INTO modifier_groups(id,tenant_id,name,selection_type,is_required,min_selection,max_selection,scope)
 VALUES('order-flavor','a','Khẩu vị','single',0,0,1,'order'),('order-extra','a','Dùng kèm','multiple',0,0,2,'order');
 INSERT INTO modifier_options(id,tenant_id,group_id,name,price,is_default) VALUES
 ('mild','a','order-flavor','Không cay',0,1),('hot','a','order-flavor','Cay vừa',0,0),
 ('cutlery','a','order-extra','Lấy dụng cụ ăn',0,0),('soup','a','order-extra','Súp thêm',15,0);`);
 const distRoot=path.join(process.cwd(),'dist');
 if(!fs.existsSync(path.join(distRoot,'.vite/manifest.json'))||!fs.existsSync(path.join(distRoot,'orders.html'))){
  require('node:child_process').execFileSync(process.execPath,[path.join(process.cwd(),'node_modules/vite/bin/vite.js'),'build','--config','vite.config.mts'],{cwd:process.cwd(),stdio:'inherit'});
 }
 const server=http.createServer((req,res)=>{
  const rel=new URL(req.url,'http://local').pathname.slice(1);
  const file=path.resolve(distRoot,rel);
  if((!file.startsWith(distRoot+path.sep)&&file!==distRoot)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
  const contentType=file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.wasm')?'application/wasm':'text/html';
  res.setHeader('Content-Type',contentType);res.end(fs.readFileSync(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const browser=await engine.launch();t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1024,height:768}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  if(!localStorage.getItem('staff_order_lang'))localStorage.setItem('staff_order_lang','vi');
  if(!localStorage.getItem('benmi_lang'))localStorage.setItem('benmi_lang','vi');
 });
 let loseResponse=true;const writes=[];
 await page.route('**/api/**',async route=>{
  try{
   const r=route.request(),url=new URL(r.url()),p=url.pathname;
   const request=new Request(r.url(),{method:r.method(),headers:r.headers(),...(['GET','HEAD'].includes(r.method())?{}:{body:r.postData()})});
   let response;
   if(p==='/api/config'){const ctx=await createTenantRepository(f.env.DB,f.env.ORDER_STATE,f.env).getTenantContext(url.searchParams.get('tenant_id'));response=await (r.method()==='POST'?updateConfig:getConfig)(request,f.env,ctx);}
   else if(p.startsWith('/api/staff'))response=await handleStaffRoute(request,f.env,p,f.context('a'));
   else if(p==='/api/tenant/bootstrap')response=await getTenantBootstrap(request,f.env);
   else if(p==='/api/menu/options')response=await getOptionCatalog(request,f.env);
   else response=new Response('{}');
   if(p==='/api/staff/orders'&&r.method()==='POST'){
    writes.push(JSON.parse(r.postData()));
    if(loseResponse){loseResponse=false;await route.abort();return;}
   }
   await route.fulfill({status:response.status,body:await response.text(),headers:{'Content-Type':'application/json'}});
  }catch(e){errors.push(String(e));await route.fulfill({status:500,body:'{}'});}
 });
 await page.addInitScript(()=>localStorage.setItem('cart_save_a',JSON.stringify({cart:{food_Meal:8}})));
 await page.route('https://static.line-scdn.net/**',r=>r.fulfill({body:''}));
 await page.goto(`http://127.0.0.1:${server.address().port}/staff-order.html?tenant_id=a&env=dev`);
 await page.waitForFunction(()=>window.StaffOrder?.ready());
 assert.equal(await page.locator('#store-header-box').isVisible(),false);
 assert.equal(await page.locator('.powered-by-blab-wrap').isVisible(),false);
 assert.equal(await page.locator('#view-tables,#view-review').count(),0);
 assert.equal(await page.locator('select#dinein-table-number').count(),1);
 assert.equal(await page.locator('#dinein-table-input-group').isVisible(),false);
 assert.equal(await page.locator('#staff-bar-legend').isVisible(),false);
 assert.equal(await page.locator('#dinein-table-number').inputValue(),'');
 assert.equal(await page.locator('#pickup-time-dinein-notice').isVisible(),false);
 assert.equal(await page.locator('#pickup-time-section-title').isVisible(),false);
 assert.equal(await page.locator('#desktop-center-auth-overlay').isVisible(),false);
 assert.equal(await page.evaluate(()=>Object.values(cart).reduce((n,q)=>n+q,0)),0);
 assert(await page.evaluate(()=>!!localStorage.getItem('cart_save_a')));
 const add=async()=>{
  await page.evaluate(()=>updateQty('food','Meal',1));
  await page.locator('#unified-option-modal [data-choose],#unified-option-modal [data-add]').first().click();
  await page.locator('#unified-option-modal [data-confirm]').click();
 };
 const submit=()=>page.evaluate(()=>submitOrder());
 await add();await page.locator('[data-staff-table="table-a"]').click();
 assert.equal(await page.locator('[data-staff-table="table-a"]').getAttribute('aria-checked'),'true');
 for(const viewport of [{width:1024,height:768},{width:704,height:1024},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  const badges=await page.locator('.staff-tile-badges .badge').evaluateAll(elements=>elements.filter(el=>el.getClientRects().length).map(el=>{
   const r=el.getBoundingClientRect(),card=el.closest('.card').getBoundingClientRect();
   return {text:el.textContent,fragments:el.getClientRects().length,left:r.left,right:r.right,cardLeft:card.left,cardRight:card.right};
  }));
  assert(badges.length>=3);
  assert(badges.every(b=>b.fragments===1&&b.left>=b.cardLeft&&b.right<=b.cardRight),JSON.stringify(badges));
  const sold=page.locator('.staff-item-unavailable').filter({hasText:'今日已售完'});
  assert.equal(await sold.evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
  assert.equal(await page.locator('#item-food-Meal .card-info').evaluate(el=>getComputedStyle(el).minHeight),'0px');
  const rowCards=await page.locator('#catalog-sections .section-container:not(.staff-tab-hidden) .grid .card').evaluateAll(cards=>cards.filter(c=>c.getClientRects().length).map(c=>{
   const r=c.getBoundingClientRect();
   const priceEl=c.querySelector('.card-price');
   const badgeEl=c.querySelector('.staff-tile-badges');
   const footerEl=c.querySelector('.staff-tile-opt-btn,.staff-tile-add-btn,.staff-item-unavailable');
   const priceRect=priceEl?.getBoundingClientRect();
   const badgeRect=badgeEl?.getBoundingClientRect();
   const footerRect=footerEl?.getBoundingClientRect();
   return {
    id:c.id,
    top:Math.round(r.top),
    width:r.width,
    height:r.height,
    priceTop:priceRect?Math.round(priceRect.top):null,
    badgeBottom:badgeRect?Math.round(badgeRect.bottom):null,
    footerTop:footerRect?Math.round(footerRect.top):null,
    footerHeight:footerRect?Math.round(footerRect.height):null
   };
  }));
  assert(rowCards.length>=3);
  assert(rowCards.every(c=>c.badgeBottom===null||c.badgeBottom<=c.priceTop),`Badges must sit above price: ${JSON.stringify(rowCards)}`);
  assert(rowCards.every(c=>c.footerHeight>=48),`Bottom action/status slot must be at least 48px: ${JSON.stringify(rowCards)}`);
  const rowsByTop=new Map();
  for(const card of rowCards){
   const key=[...rowsByTop.keys()].find(k=>Math.abs(k-card.top)<=2)??card.top;
   if(!rowsByTop.has(key))rowsByTop.set(key,[]);
   rowsByTop.get(key).push(card);
  }
  for(const row of rowsByTop.values()){
   const first=row[0];
   assert(row.every(c=>Math.abs(c.height-first.height)<=1&&Math.abs(c.width-first.width)<=1),JSON.stringify(row));
   assert(row.every(c=>Math.abs(c.priceTop-first.priceTop)<=1),`Prices in row must align: ${JSON.stringify(row)}`);
   assert(row.every(c=>Math.abs(c.footerTop-first.footerTop)<=1),`Bottom action/status slots in row must align: ${JSON.stringify(row)}`);
  }
  fs.mkdirSync('artifacts/staff-order-review-20261108',{recursive:true});
  await page.screenshot({path:`artifacts/staff-order-review-20261108/${name}-${viewport.width}-badges.png`});
 }
 await page.setViewportSize({width:1024,height:768});
 await page.locator('#main-nav [data-staff-sec="sec-order-option"]').click();
 assert.match(await page.locator('.staff-cart-order-options').innerText(),/Không cay/);
 await page.locator('[data-option-id="hot"]').check();
 await page.locator('input[data-option-id="cutlery"]').check();
 await page.locator('input[data-option-id="soup"]').check();
 assert.match(await page.locator('.staff-cart-order-options').innerText(),/Cay vừa/);
 assert.match(await page.locator('.staff-cart-order-options').innerText(),/Lấy dụng cụ ăn/);
 assert.equal(await page.locator('.staff-cart-order-extra').innerText(),'+$15');
 assert.equal(await page.locator('.staff-cart-line.staff-cart-has-opts').count() >= 1, true);
 await page.locator('.staff-cart-line-info').first().click();
 assert.equal(await page.locator('#unified-option-modal').isVisible(), true);
 await page.locator('#unified-option-modal [data-confirm]').click();
 for(const viewport of [{width:1024,height:768},{width:704,height:1024},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  assert.equal(await page.locator('#btn-desktop-submit').isVisible(),true);
  const button=await page.locator('#btn-desktop-submit').boundingBox();
  assert(button.y+button.height<=viewport.height+1,`Staff submit outside ${JSON.stringify({viewport,button})}`);
  assert(button.height>=48,'Staff submit target must be at least 48px');
  const touchTargets=await page.locator('.staff-chip,#dinein-table-number').evaluateAll(elements=>elements.filter(el=>el.getClientRects().length).map(el=>({label:el.textContent,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})));
  assert(touchTargets.every(rect=>rect.width>=48&&rect.height>=48),JSON.stringify(touchTargets));
  const stepBtns=await page.locator('.staff-step-btn').evaluateAll(elements=>elements.filter(el=>el.getClientRects().length).map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height})));
  assert(stepBtns.length>0&&stepBtns.every(rect=>rect.width>=48&&rect.height>=48),`Staff quantity controls must meet the 48px POS touch target: ${JSON.stringify(stepBtns)}`);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  fs.mkdirSync('artifacts/staff-order-review-20261108',{recursive:true});
  await page.screenshot({path:`artifacts/staff-order-review-20261108/${name}-${viewport.width}-summary.png`});
 }
 await page.setViewportSize({width:1024,height:768});
 await submit();assert.match(await page.locator('#staff-order-status').innerText(),/Chưa xác nhận/);
 await submit();assert.match(await page.locator('#staff-order-status').innerText(),/Đã gửi/);
 assert.equal(writes.length,2);assert.equal(writes[0].requestId,writes[1].requestId);
 let orders=await f.DB.prepare("SELECT * FROM orders WHERE tenant_id='a'").all();
 assert.equal(orders.results.length,1);assert.equal(orders.results[0].total_amount,125);
 const detail=await f.call(`/api/staff/orders/${orders.results[0].key}`);
 assert.deepEqual(detail.detailSnapshot.rounds[0].groups.flatMap(group=>group.items.map(choice=>choice.name)).sort(),['Cay vừa','Lấy dụng cụ ăn','Súp thêm'].sort());
 await add();await page.locator('[data-staff-table="table-a"]').click();await submit();
 let order=await f.DB.prepare('SELECT * FROM orders WHERE key=?').bind(orders.results[0].key).first();
 assert.equal(order.round_count,2);assert.equal(order.total_amount,235);
 await add();await page.evaluate(()=>setCustomerDiningOption('takeaway'));await submit();
 assert.match(await page.locator('#staff-order-status').innerText(),/Đã gửi/);
 orders=await f.DB.prepare("SELECT * FROM orders WHERE tenant_id='a'").all();assert.equal(orders.results.length,2);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 {
  const mobileCart=await page.locator('#cart-summary').boundingBox();
  assert(mobileCart&&mobileCart.height>=40,`Mobile standalone #cart-summary must not collapse: ${JSON.stringify(mobileCart)}`);
  // A fixed footer can cover content that is already inside the viewport.
  // Scroll explicitly before checking that the final control is reachable.
  await page.evaluate(()=>{
   window.scrollTo({top:document.scrollingElement.scrollHeight,behavior:'instant'});
   return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const scrollMetrics=await page.evaluate(()=>({
   scrollTop:document.scrollingElement.scrollTop,
   scrollHeight:document.scrollingElement.scrollHeight,
   clientHeight:document.scrollingElement.clientHeight,
   noteBottom:document.getElementById('staff-note-toggle').getBoundingClientRect().bottom,
   submitTop:document.querySelector('.desktop-sidebar-submit-wrap').getBoundingClientRect().top
  }));
  assert(scrollMetrics.noteBottom<=scrollMetrics.submitTop+1,`Mobile standalone order content overlaps submit footer: ${JSON.stringify(scrollMetrics)}`);
 }
 fs.mkdirSync('artifacts/staff-liff-local',{recursive:true});
 await page.screenshot({path:`artifacts/staff-liff-local/${name}-mobile.png`,fullPage:true});
 await page.evaluate(()=>{localStorage.setItem('staff_order_lang','zh-TW');setCustomerDiningOption('dine_in');});
 await add();await page.locator('[data-staff-table="table-a"]').click();await page.reload();
 await page.waitForFunction(()=>window.StaffOrder?.ready());
 assert.equal(await page.locator('html').getAttribute('lang'),'zh-TW');
 assert.equal(await page.locator('#dinein-table-number').inputValue(),'table-a');
 assert.equal(await page.evaluate(()=>cart.food_Meal),1);
 // Another tablet closes the order after this device selected the table.
 await f.DB.prepare("UPDATE orders SET status='PAID',revision=revision+1 WHERE table_id='table-a'").run();
 await submit();assert.match(await page.locator('#staff-order-status').innerText(),/桌位訂單已變更/);
 assert.equal((await f.DB.prepare("SELECT count(*) n FROM orders WHERE tenant_id='a'").first()).n,2);
 await f.DB.prepare("UPDATE restaurant_tables SET is_active=0 WHERE tenant_id='a'").run();
 await page.reload();await page.waitForFunction(()=>window.StaffOrder?.ready());
 assert.match(await page.locator('#staff-order-status').innerText(),/尚未設定桌號/);
 await submit();assert.match(await page.locator('#staff-order-status').innerText(),/請選擇桌號/);
 // POS status updates must open the real customer checkout on a scheduled holiday.
 await f.apply("UPDATE tenant_config SET operating_hours='{}',allow_scheduled_pickup=1,store_status='paused' WHERE tenant_id='a';");
 await invalidateBootstrapCache('a',f.env);
 await page.goto(`http://127.0.0.1:${server.address().port}/index.html?tenant_id=a&guest=1`);
 await page.waitForFunction(()=>window.bootstrapData?.tenant?.id==='a'&&window.bootstrapData?.tenant?.storeStatus==='paused');
 await page.evaluate(()=>{cart={food_Meal:1};window.cart=cart;updateTotal();checkStoreStatus();});
 assert.equal(await page.locator('#btn-submit').isDisabled(),true);
 assert.equal(await page.locator('#btn-desktop-submit').isDisabled(),true);
 async function setPOSStatus(status){
  assert.equal(await page.evaluate(async status=>{const res=await fetch(WORKER_BASE+'/api/config?tenant_id=a',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeStatus:status})});await fetchMenu();return res.status;},status),200);
 }
 await setPOSStatus('open');
 assert.equal(await page.evaluate(()=>isStoreOpen(getTaiwanDate())),true);
 assert.equal(await page.locator('#store-status').innerText(),'營業中');
 assert.equal(await page.locator('#btn-submit').isDisabled(),false);
 assert.equal(await page.locator('#btn-desktop-submit').isDisabled(),false);
 assert.equal(await page.locator('#pickup-date').inputValue(),await page.evaluate(()=>formatTaiwanDateTime(getTaiwanDate()).dateStr));
 assert(await page.locator('#pickup-time').inputValue());
 assert.equal(await page.evaluate(()=>generatePickupSlots(formatTaiwanDateTime(new Date(getTaiwanDate().getTime()+86400000)).dateStr).length),0);
 await setPOSStatus('busy');
 assert.equal(await page.evaluate(()=>isStoreOpen(getTaiwanDate())),true);
 assert.equal(await page.locator('#store-status').getAttribute('class'),'store-status busy');
 await setPOSStatus('paused');
 assert.equal(await page.locator('#btn-submit').isDisabled(),true);
 assert.equal(await page.locator('#btn-desktop-submit').isDisabled(),true);
 await page.goto(`http://127.0.0.1:${server.address().port}/staff-order.html?tenant_id=b&env=dev`);
 await page.locator('#staff-access-error').waitFor();
 assert.equal(await page.locator('#dinein-table-number').count(),0);

 // Non-dine-in + no-scheduled-pickup tenant (like bsc) in staff order mode
 await f.apply(`UPDATE tenant_config SET allow_dine_in=0,allow_scheduled_pickup=0,features='["reports","flex_notifications"]',store_status='open' WHERE tenant_id='a';`);
 await f.env.ORDER_STATE.delete('tenant:a:config_cache');
 await invalidateBootstrapCache('a',f.env);
 await page.unroute('**/api/**');
 await page.route('**/api/**',async route=>{
  try{
   const r=route.request(),url=new URL(r.url()),p=url.pathname;
   const request=new Request(r.url(),{method:r.method(),headers:r.headers(),...(['GET','HEAD'].includes(r.method())?{}:{body:r.postData()})});
   let response;
   if(p==='/api/config'){const ctx=await createTenantRepository(f.env.DB,f.env.ORDER_STATE,f.env).getTenantContext(url.searchParams.get('tenant_id'));response=await (r.method()==='POST'?updateConfig:getConfig)(request,f.env,ctx);}
   else if(p.startsWith('/api/staff'))response=await handleStaffRoute(request,f.env,p);
   else if(p==='/api/tenant/bootstrap')response=await getTenantBootstrap(request,f.env);
   else if(p==='/api/menu/options')response=await getOptionCatalog(request,f.env);
   else response=new Response('{}');
   await route.fulfill({status:response.status,body:await response.text(),headers:{'Content-Type':'application/json'}});
  }catch(e){errors.push(String(e));await route.fulfill({status:500,body:'{}'});}
 });
 await page.evaluate(()=>localStorage.setItem('staff_order_lang','vi'));
 await page.goto(`http://127.0.0.1:${server.address().port}/staff-order.html?tenant_id=a&env=dev`);
 await page.waitForFunction(()=>window.StaffOrder?.ready());
 assert.equal(await page.locator('#item-food-Meal .staff-tile-opt-btn').count(),0);
 assert.equal(await page.locator('#item-food-Cơm .staff-tile-req').count(),0);
 assert.equal(await page.locator('#item-food-Cơm .staff-tile-opt-btn').isVisible(),true);
 assert.match(await page.locator('#item-food-Cơm .staff-tile-opt-btn').innerText(),/Tùy chọn/);
 await page.locator('#item-food-Cơm .staff-tile-opt-btn').click();
 assert.equal(await page.locator('#unified-option-modal').isVisible(),true);
 assert.equal(await page.evaluate(()=>cart.food_Cơm||0),0);
 await page.locator('#unified-option-modal [data-choose]').first().click();
 await page.locator('#unified-option-modal [data-confirm]').click();
 assert.equal(await page.locator('#unified-option-modal').isVisible(),false);
 assert.equal(await page.evaluate(()=>cart.food_Cơm),1);
 assert.equal(await page.locator('#item-food-Cơm .staff-tile-qty').innerText(),'×1');
 await page.locator('#item-food-Cơm .card-main').click();
 assert.equal(await page.locator('#unified-option-modal').isVisible(),false);
 assert.equal(await page.evaluate(()=>cart.food_Cơm),2);
 await page.locator('#item-food-Cơm .staff-tile-opt-btn').click();
 assert.equal(await page.locator('#unified-option-modal').isVisible(),true);
 await page.locator('#unified-option-modal [data-close]').click();
 assert.equal(await page.evaluate(()=>window.currentDiningOption),'takeaway');
 assert.equal(await page.locator('#dinein-table-input-group').isVisible(),false);
 assert.equal(await page.locator('#dining-option-wrapper').isVisible(),false);
 assert.equal(await page.locator('#checkout-dining-option-group').isVisible(),false);
 assert.equal(await page.locator('#pickup-time-picker-group').isVisible(),false);
 assert.equal(await page.locator('#pickup-time-asap-notice').isVisible(),false);
 assert.equal(await page.locator('#pickup-time-dinein-notice').isVisible(),false);
 assert.equal(await page.locator('#pickup-time-section-title').isVisible(),false);
 assert.match(await page.locator('#staff-order-status').innerText(),/Đơn mang đi lấy ngay sẽ tạo đơn mới/);
 await add();
 await submit();
 assert.match(await page.locator('#staff-order-status').innerText(),/Đã gửi .*?-T00/);
 assert.deepEqual(errors,[]);

 // The store status control remains available; only the staff table dropdown is hidden.
 let releaseCore;
 const delayedCore=new Promise(resolve=>releaseCore=resolve);
 await page.route('**/js/orders-core.js*',async route=>{await delayedCore;await route.continue();});
 await page.setViewportSize({width:1024,height:768});
 await page.goto(`http://127.0.0.1:${server.address().port}/orders.html?tenant=a&env=dev#staff-order`,{waitUntil:'commit'});
 await page.locator('#store-status-dropdown').waitFor({state:'attached'});
 assert.equal(await page.locator('#store-status-dropdown').isVisible(),true);
 const beforeHeader=await page.locator('#main-topbar').boundingBox();
 releaseCore();
 await page.waitForFunction(()=>document.body.classList.contains('is-staff-order-active'));
 assert.equal(await page.locator('#store-status-dropdown').isVisible(),true);
 const afterHeader=await page.locator('#main-topbar').boundingBox();
 assert.equal(afterHeader.height,beforeHeader.height,'Staff header height stays stable');
 if(await page.locator('#i18n-btn-start-shift').isVisible())await page.locator('#i18n-btn-start-shift').click();
 await page.waitForFunction(()=>document.getElementById('staff-order-iframe').contentWindow.StaffOrder?.ready());
 await page.evaluate(()=>switchTab('live'));
 assert.equal(await page.locator('#store-status-dropdown').isVisible(),true,'Other POS tabs retain their status control');
 await page.evaluate(()=>switchTab('staff-order'));
 const staffFrame=page.frameLocator('#staff-order-iframe');
 await staffFrame.locator('.card').first().click();
 await staffFrame.locator('#unified-option-modal [data-choose],#unified-option-modal [data-add]').first().click();
 await staffFrame.locator('#unified-option-modal [data-confirm]').click();
 await staffFrame.locator('#main-nav [data-staff-sec="sec-order-option"]').click();
 await staffFrame.locator('input[data-option-id="hot"]').check();
 await staffFrame.locator('input[data-option-id="cutlery"]').check();
 await staffFrame.locator('input[data-option-id="soup"]').check();
 for(const viewport of [{width:1024,height:768},{width:768,height:1024},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  if(viewport.width===390){
   await page.evaluate(()=>toggleSidebar(false));
   await page.waitForFunction(()=>document.getElementById('app-sidebar').getBoundingClientRect().right<=1);
  }
  assert.equal(await page.locator('#store-status-dropdown').isVisible(),true);
  assert.equal(await staffFrame.locator('#dinein-table-input-group').isVisible(),false);
  assert.equal(await staffFrame.locator('#staff-bar-legend').isVisible(),false);
  const submitBox=await staffFrame.locator('#btn-desktop-submit').boundingBox();
  assert(submitBox.y+submitBox.height<=viewport.height+1,`Embedded staff submit outside ${JSON.stringify({viewport,submitBox})}`);
  if(viewport.width===390){
   const frameMetrics=await page.evaluate(()=>{
    const ifr=document.getElementById('staff-order-iframe');
    const doc=ifr.contentDocument;
    const win=ifr.contentWindow;
    win.scrollTo(0,doc.scrollingElement.scrollHeight);
    return {
     cartHeight:doc.getElementById('cart-summary').getBoundingClientRect().height,
     scrollHeight:doc.scrollingElement.scrollHeight,
     clientHeight:doc.scrollingElement.clientHeight,
     scrollTop:doc.scrollingElement.scrollTop,
     noteBottom:doc.getElementById('staff-note-toggle').getBoundingClientRect().bottom,
     submitTop:doc.querySelector('.desktop-sidebar-submit-wrap').getBoundingClientRect().top
    };
   });
   assert(frameMetrics.cartHeight>=40,`Embedded mobile #cart-summary collapsed: ${JSON.stringify(frameMetrics)}`);
   if(frameMetrics.scrollHeight>frameMetrics.clientHeight){
    assert(frameMetrics.scrollTop>0,`Embedded mobile staff frame did not scroll: ${JSON.stringify(frameMetrics)}`);
   }
   assert(frameMetrics.noteBottom<=frameMetrics.submitTop+1,`Embedded mobile order content overlaps submit footer: ${JSON.stringify(frameMetrics)}`);
  }
  await page.screenshot({path:`artifacts/staff-order-review-20261108/${name}-pos-${viewport.width}-summary.png`});
 }
 assert.deepEqual(errors,[]);
});

for(const [name,engine] of Object.entries({chromium,webkit})) test(`${name}: staff multi-portion editing and copy-previous persist all portions`,async t=>{
 const f=await fixture(t);
 await f.apply("UPDATE tenant_config SET features='[\"dine_in\"]',allow_dine_in=1,allow_scheduled_pickup=0 WHERE tenant_id='a';");
 await f.apply(`INSERT INTO menu_items(id,tenant_id,category_id,name,price,sort_order) VALUES('rice-ball','a','food-a','辣味飯糰',50,1);`);
 await f.apply(`
  INSERT INTO modifier_groups(id,tenant_id,name,selection_type,is_required,min_selection,max_selection,scope)
  VALUES('add15','a','加料 15 元','multiple',0,0,6,'item'),
        ('rice','a','選米','single',0,0,1,'item'),
        ('add25','a','加料 25 元','multiple',0,0,6,'item');
  INSERT INTO modifier_options(id,tenant_id,group_id,name,price,is_default) VALUES
  ('egg','a','add15','滷蛋',15,0),('pe','a','add15','皮蛋',15,0),
  ('white','a','rice','白米',0,1),('purple','a','rice','紫米',5,0),
  ('cheese','a','add25','起司',25,0);
  INSERT INTO item_modifier_links(tenant_id,item_id,group_id) VALUES('a','rice-ball','add15'),('a','rice-ball','rice'),('a','rice-ball','add25');
 `);
 const distRoot=path.join(process.cwd(),'dist');
 if(!fs.existsSync(path.join(distRoot,'.vite/manifest.json'))||!fs.existsSync(path.join(distRoot,'orders.html'))){
  require('node:child_process').execFileSync(process.execPath,[path.join(process.cwd(),'node_modules/vite/bin/vite.js'),'build','--config','vite.config.mts'],{cwd:process.cwd(),stdio:'inherit'});
 }
 const server=http.createServer((req,res)=>{
  const rel=new URL(req.url,'http://local').pathname.slice(1);
  const file=path.resolve(distRoot,rel);
  if((!file.startsWith(distRoot+path.sep)&&file!==distRoot)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return;}
  const contentType=file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.wasm')?'application/wasm':'text/html';
  res.setHeader('Content-Type',contentType);res.end(fs.readFileSync(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const browser=await engine.launch();t.after(()=>browser.close());
 const ctx=await browser.newContext({viewport:{width:1180,height:820},hasTouch:true});
 const page=await ctx.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  if(!localStorage.getItem('staff_order_lang'))localStorage.setItem('staff_order_lang','zh-TW');
  if(!localStorage.getItem('benmi_lang'))localStorage.setItem('benmi_lang','zh-TW');
 });
 await page.route('**/api/**',async route=>{
  const r=route.request(),url=new URL(r.url()),p=url.pathname;
  const request=new Request(r.url(),{method:r.method(),headers:r.headers(),...(['GET','HEAD'].includes(r.method())?{}:{body:r.postData()})});
  let response;
  if(p==='/api/config'){const tc=await createTenantRepository(f.env.DB,f.env.ORDER_STATE,f.env).getTenantContext('a');response=await getConfig(request,f.env,tc);}
  else if(p.startsWith('/api/staff'))response=await handleStaffRoute(request,f.env,p,f.context('a'));
  else if(p==='/api/tenant/bootstrap')response=await getTenantBootstrap(request,f.env);
  else if(p==='/api/menu/options')response=await getOptionCatalog(request,f.env);
  else response=new Response('{}');
  await route.fulfill({status:response.status,body:await response.text(),headers:{'Content-Type':'application/json'}});
 });
 await page.route('https://static.line-scdn.net/**',r=>r.fulfill({body:''}));
 await page.goto(`http://127.0.0.1:${server.address().port}/orders.html?tenant=a&env=dev#staff-order`);
 if(await page.locator('#i18n-btn-start-shift').isVisible())await page.locator('#i18n-btn-start-shift').click();
 await page.waitForFunction(()=>document.getElementById('staff-order-iframe')?.contentWindow?.StaffOrder?.ready());
 const staffFrame=page.frameLocator('#staff-order-iframe');
 const riceCard=staffFrame.locator('#item-food-辣味飯糰 .staff-tile-main, #item-food-辣味飯糰').first();
 await riceCard.tap();
 await riceCard.tap();
 await riceCard.tap();
 await staffFrame.locator('#item-food-辣味飯糰 .staff-tile-opt-btn').tap();
 await staffFrame.locator('#unified-option-modal [data-portion="0"]').tap();
 await staffFrame.locator('#unified-option-modal [data-choose="1"][data-option="1"]').tap();
 assert.match(await staffFrame.locator('#unified-option-modal [data-confirm]').textContent(),/\$55/);
 await staffFrame.locator('#unified-option-modal [data-portion="1"]').tap();
 await staffFrame.locator('#unified-option-modal [data-copy]').tap();
 assert.equal(await staffFrame.locator('#unified-option-modal [data-choose="1"][data-option="1"]').getAttribute('aria-pressed'),'true');
 assert.match(await staffFrame.locator('#unified-option-modal [data-confirm]').textContent(),/\$55/);
 await staffFrame.locator('#unified-option-modal [data-portion="2"]').tap();
 await staffFrame.locator('#unified-option-modal [data-copy]').tap();
 assert.equal(await staffFrame.locator('#unified-option-modal [data-choose="1"][data-option="1"]').getAttribute('aria-pressed'),'true');
 assert.match(await staffFrame.locator('#unified-option-modal [data-confirm]').textContent(),/\$55/);
 await staffFrame.locator('#unified-option-modal [data-confirm]').tap();
 assert.match(await staffFrame.locator('#cart-summary').innerText(),/\$165/);
 await staffFrame.locator('.staff-cart-line-info').first().tap();
 for(const p of ['0','1','2']){
  await staffFrame.locator(`#unified-option-modal [data-portion="${p}"]`).tap();
  assert.equal(await staffFrame.locator('#unified-option-modal [data-choose="1"][data-option="1"]').getAttribute('aria-pressed'),'true');
 }
 await staffFrame.locator('#unified-option-modal [data-confirm]').tap();
 await staffFrame.locator('[data-staff-table="table-a"]').tap();
 await Promise.all([
  page.waitForResponse(r=>r.url().includes('/api/staff/orders')&&r.request().method()==='POST'),
  staffFrame.locator('#btn-desktop-submit').tap()
 ]);
 const orders=await f.DB.prepare("SELECT * FROM orders WHERE tenant_id='a'").all();
 assert.equal(orders.results.length,1);
 assert.equal(orders.results[0].total_amount,165);
 const detail=await f.call(`/api/staff/orders/${orders.results[0].key}`);
 const portions=detail.detailSnapshot.rounds[0].items[0].portions;
 assert.equal(portions.length,3);
 for(const portion of portions){
  assert(portion.groups.some(g=>g.items.some(i=>i.name==='紫米')));
 }
 assert.deepEqual(errors,[]);
});
