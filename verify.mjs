import { chromium } from 'playwright-core';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const root = process.env.PROJECT_ROOT || '/project';
const base = process.env.BASE_URL || 'http://192.168.2.230:8094';
const store = 'pokemon-100bcards:v2';
const output = `${root}/verification`;
await mkdir(output, { recursive:true });
const pageSource = await readFile(`${root}/index.html`, 'utf8');
const referenceSource = await readFile(process.env.REFERENCE_HTML || '/reference/index.html', 'utf8');
const bridge = `Object.defineProperty(window,'game',{value:{
 get save(){return save},get screen(){return screen},get pending(){return pending},
 get total(){return revealTotal},get queue(){return revealQueue},
 get viewed(){return viewed},get ready(){return canAdvanceResult()},
 get artReady(){return [...POKE_IMAGES.values()].every(image=>image.complete&&image.naturalWidth>0)},
 draw(key){return drawFromPack(key).person},createPending(){createPending()},
 get packKeys(){return Object.keys(PACK_KINDS).flatMap(kind=>(PACK_KINDS[kind].famous?[1]:[1,3,5,10]).map(size=>kind+':'+size))},
 pauseTear(){recoverPackInput()},
 deferTrophies(){trophyReady=false},settleTrophies(){trophyReady=true;checkTrophies()},
 seedDraws(value){const original=drawFromPack;drawFromPack=(...args)=>{const random=Math.random;try{Math.random=()=>((value=(Math.imul(value,1664525)+1013904223)>>>0)/4294967296);return original(...args)}finally{Math.random=random}}},
 instantSingle(){show('home');revealQueue=[];createPending();setTear(1);finishPack()},
 store(){storeSave()},sync(){syncCurrentPack()}
}});`;
function instrument(html) {
  const index=html.lastIndexOf('})();');
  if(index<0) throw new Error('Missing game closure');
  return html.slice(0,index)+bridge+html.slice(index);
}
function check(condition,message) { if(!condition) throw new Error(message); }
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--no-sandbox']});
const passed=[];

async function setup({mobile=false, reference=false, seed=null, legacy=null, motion='reduce'}={}) {
  const context=await browser.newContext({viewport:{width:mobile?390:1280,height:mobile?844:900},hasTouch:mobile,isMobile:mobile,locale:'zh-CN',reducedMotion:motion});
  await context.addInitScript(({key,seed,legacy})=>{
    if(seed && !localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(seed));
    if(legacy && !localStorage.getItem('kanto-field-archive:v1'))localStorage.setItem('kanto-field-archive:v1',JSON.stringify(legacy));
    localStorage.setItem('archive-lang','zh');
  },{key:reference?'human-archive-pixel-2':store,seed,legacy});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',reference?'reference':'pokemon',e.stack);});
  page.on('requestfailed',request=>console.error('REQUEST FAILED',request.url(),request.failure()?.errorText));
  page.on('console',message=>{if(message.type()==='error')console.error('CONSOLE',message.text());});
  await page.route(`${base}/`,route=>route.fulfill({body:instrument(reference?referenceSource:pageSource),contentType:'text/html'}));
  // Fulfilled fixture documents have no network address-space metadata in Chromium.
  // Serve their local assets from disk as well, then test the real URL separately.
  await page.route(`${base}/assets/**`,route=>{
    const relative=new URL(route.request().url()).pathname.slice(new URL(`${base}/`).pathname.length);
    return route.fulfill({path:`${root}/${relative}`});
  });
  await page.goto(`${base}/`,{waitUntil:'networkidle'});
  check(!errors.length,errors.join('\n'));
  await page.waitForFunction(()=>window.game && document.querySelector('#basicTenPull'));
  return {context,page,errors};
}

function seed(count=20) {return {keys:[],packs:{'base:1':count},baseLimited:true,currentPack:'base:1',draws:1,sound:false,guideSeen:true};}
async function geometry(page) {
  return page.evaluate(()=>Object.fromEntries(['gameTitle','stage','packWrap','pouch','sharedDock','trayWrap'].map(id=>{
    const r=document.getElementById(id).getBoundingClientRect();
    return [id,{x:r.x,y:r.y,w:r.width,h:r.height}];
  })));
}
try {
  for(const mobile of [false,true]) {
    const reference=await setup({mobile,reference:true,seed:seed()});
    const subject=await setup({mobile,seed:seed()});
    const expected=await geometry(reference.page),actual=await geometry(subject.page);
    for(const id of ['stage','packWrap','pouch','sharedDock','trayWrap']) {
      for(const field of ['x','y','w','h'])check(Math.abs(actual[id][field]-expected[id][field])<2,`${mobile?'mobile':'desktop'} ${id}.${field} differs from original`);
    }
    const prefix=mobile?'mobile':'desktop';
    await reference.page.screenshot({path:`${output}/${prefix}-original.png`});
    await subject.page.screenshot({path:`${output}/${prefix}-home.png`});
    check(await subject.page.locator('#gameTitle').innerText()==='宝可梦收藏卡','Pokemon title');
    check(await subject.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
    await subject.page.locator('#pouch').click();
    await subject.page.waitForFunction(()=>game.screen==='result');
    await subject.page.waitForFunction(()=>game.artReady);
    await subject.page.evaluate(()=>document.fonts.ready);
    check(await subject.page.evaluate(()=>POKEMON_DATA.some(p=>p.id===game.viewed.id) && !!game.viewed.pokemon),'single pull is Pokemon');
    check(await subject.page.locator('#personCard .life').innerText().then(t=>t.includes('身高')&&t.includes('体重')),'Pokemon facts in original card');
    check(await subject.page.evaluate(()=>game.save.packs['base:1']===19),'single exact cost');
    await subject.page.screenshot({path:`${output}/${prefix}-reveal.png`});
    await subject.page.waitForFunction(()=>game.ready);
    await subject.page.locator('#againButton').click();
    await subject.page.waitForFunction(()=>game.screen==='home');
    await subject.page.locator('#basicTenPull').click();
    await subject.page.waitForFunction(()=>game.screen==='result' && game.total===10);
    check(await subject.page.evaluate(()=>game.save.packs['base:1']===9),'ten pull exact cost');
    check(await subject.page.evaluate(()=>[game.viewed,...game.queue].every(p=>p.pokemon)),'all ten are Pokemon');
    await subject.page.waitForSelector('#tenPullSummary:visible',{timeout:35000});
    check(await subject.page.locator('[data-summary-index]').count()===10,'ten-card original summary');
    await subject.page.screenshot({path:`${output}/${prefix}-summary.png`});
    await subject.page.locator('[data-summary-index="0"]').click();
    check(await subject.page.locator('#personName').innerText()!=='','summary detail');
    await subject.page.locator('#resultBack').click();
    await subject.page.locator('#tenPullSummaryDone').click();
    if(await subject.page.locator('#levelDialogOk').isVisible())await subject.page.locator('#levelDialogOk').click();
    await subject.page.locator('#binderButton').click();
    await subject.page.waitForFunction(()=>game.screen==='binder');
    check(await subject.page.locator('.binder-card').count()>0,'original binder contains Pokemon');
    await subject.page.screenshot({path:`${output}/${prefix}-binder.png`});
    await subject.page.locator('#marketButton').click();
    await subject.page.waitForFunction(()=>game.screen==='market');
    check(!await subject.page.locator('#marketView').innerText().then(t=>/中国|欧洲|名人|前世/.test(t)),'market is Pokemon themed');
    await subject.page.screenshot({path:`${output}/${prefix}-market.png`});
    await subject.page.locator('#trophyButton').click();
    check(!await subject.page.locator('#trophyView').innerText().then(t=>/寿命|职业|个前世|出生的人/.test(t)),'Pokemon trophy content');
    const keys=await subject.page.evaluate(()=>game.save.keys);
    await subject.page.reload({waitUntil:'networkidle'});
    check(await subject.page.evaluate(keys=>JSON.stringify(game.save.keys)===JSON.stringify(keys),keys),'collection survives reload');
    check(!subject.errors.length,subject.errors.join('\n'));
    check(!reference.errors.length,reference.errors.join('\n'));
    passed.push(`${prefix}: original layout, single, automatic ten-pull, summary/details, binder, market, trophies, reload`);
    await subject.context.close(); await reference.context.close();
  }

  const catalog=await setup({seed:seed()});
  const packKeys=await catalog.page.evaluate(()=>game.packKeys);
  await catalog.context.close();
  for(const key of packKeys){
    const batch=await setup({mobile:key.endsWith(':10')||key==='goldFamous:1',seed:{...seed(),packs:{[key]:12,'base:1':key==='base:1'?12:7},currentPack:key}});
    const size=Number(key.split(':')[1]);
    await batch.page.evaluate(()=>game.createPending());
    const predrawn=await batch.page.evaluate(()=>[game.pending.id,...game.save.pending.rest.map(card=>Number(card.key.split(':')[0]))]);
    await batch.page.evaluate(()=>{const button=document.querySelector('#basicTenPull');button.click();button.click();});
    await batch.page.waitForFunction(()=>game.screen==='result');
    const actual=await batch.page.evaluate(key=>({
      people:[game.viewed,...game.queue].map(person=>({id:person.id,tier:person.tier,types:person.pokemon.types})),
      total:game.total,left:game.save.packs[key],draws:game.save.draws,level:game.save.level,
      basic:game.save.packs['base:1'],pending:game.save.pending
    }),key);
    check(actual.total===size*10&&actual.people.length===size*10,`${key}: ten full packs retain all cards`);
    check(actual.left===2&&actual.draws===11,`${key}: exactly ten packs consumed and counted despite duplicate tap`);
    check(await batch.page.locator('#againDots i').count()<=10,`${key}: progress dots fit the original button`);
    check(await batch.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${key}: reveal fits viewport`);
    if(key!=='base:1')check(actual.basic===7,`${key}: other inventory untouched`);
    check(actual.people.slice(0,size).map(p=>p.id).join(',')===predrawn.join(','),`${key}: existing pre-draw retained`);
    const exp=actual.people.reduce((sum,p)=>sum+[1,2,5,10,50][p.tier],0);
    check(actual.level.lv===1+Math.floor(exp/10)&&actual.level.charge===exp%10,`${key}: all card experience awarded`);
    if(key==='goldFamous:1'){
      check(actual.people.every(person=>person.tier>=3),'golden batch retains SSR/UR pool');
      await batch.page.waitForSelector('#tenPullSummary:visible',{timeout:35000});
      check(await batch.page.locator('[data-summary-index]').count()===10,'golden ten-pack automatic summary');
      await batch.page.screenshot({path:`${output}/mobile-any-pack-summary.png`});
    }
    const themes={africa:['grass','bug'],asia:['fire','fighting'],europe:['water','ice'],americas:['electric','flying'],oceania:['psychic','ghost']};
    const types=themes[key.split(':')[0]];
    if(types)check(actual.people.every(person=>person.types.some(type=>types.includes(type))),`${key}: theme pool retained`);
    check(!batch.errors.length,batch.errors.join('\n'));
    await batch.context.close();
    console.log(`Verified ten-pack batch: ${key}`);
  }
  passed.push(`all ${packKeys.length} pack variants: exact ten-pack cost, 10/30/50/100 cards, predraw, experience, pools, double taps and golden automatic summary`);

  const selection=await setup({mobile:true,seed:{...seed(),packs:{'base:1':10,'goldFamous:1':10,'rare:1':9,'base:3':6,'base:5':6}}});
  await selection.page.locator('[data-pack="goldFamous:1"]').click({force:true});
  await selection.page.waitForFunction(()=>document.querySelector('#basicTenPull').textContent.includes('黄金传说包'));
  check(await selection.page.locator('#basicTenPull').isEnabled(),'equal-count selection updates ten-pull target');
  await selection.page.screenshot({path:`${output}/mobile-any-pack-home.png`});
  await selection.page.locator('[data-pack="rare:1"]').click({force:true});
  await selection.page.waitForFunction(()=>document.querySelector('#basicTenPull').textContent.includes('9 包'));
  check(await selection.page.locator('#basicTenPull').isDisabled(),'nine selected packs blocked even with ten other packs');
  await selection.page.locator('[data-pack="base:3"]').click({force:true});
  await selection.page.waitForFunction(()=>document.querySelector('#basicTenPull').textContent.includes('3张'));
  check(await selection.page.locator('#basicTenPull').isDisabled(),'different pack sizes cannot be pooled');
  await selection.context.close();

  const interrupted=await setup({seed:{...seed(),packs:{'rare:10':10,'base:1':10},currentPack:'rare:10'}});
  await interrupted.page.evaluate(()=>{document.querySelector('#basicTenPull').click();game.pauseTear();});
  const batchPending=await interrupted.page.evaluate(()=>JSON.stringify(game.save.pending));
  check(JSON.parse(batchPending).rest.length===99,'all 100 predrawn cards saved before opening');
  await interrupted.page.locator('[data-pack="base:1"]').click({force:true});
  await interrupted.page.waitForFunction(()=>game.save.currentPack==='base:1');
  await interrupted.page.reload({waitUntil:'networkidle'});
  check(await interrupted.page.evaluate(expected=>{
    const actual=game.save.parked['rare:10'],prior=JSON.parse(expected),fields=p=>[p.pack,p.batch,p.cards,p.rest];
    return JSON.stringify(fields(actual))===JSON.stringify(fields(prior));
  },batchPending),'parked hundred-card batch survives reload');
  await interrupted.page.locator('[data-pack="rare:10"]').click({force:true});
  await interrupted.page.waitForFunction(()=>game.save.currentPack==='rare:10');
  await interrupted.page.evaluate(()=>game.createPending());
  const restored=await interrupted.page.evaluate(()=>[game.save.pending.batch,game.save.pending.rest.length,game.save.packs['rare:10']]);
  check(restored.join(',')==='10,99,10','batch resumes intact with no packs spent before tearing');
  await interrupted.page.reload({waitUntil:'networkidle'});
  const expectedIds=[JSON.parse(batchPending).cards[0],...JSON.parse(batchPending).rest.map(card=>card.key)];
  await interrupted.page.locator('#pouch').click();
  await interrupted.page.waitForFunction(()=>game.screen==='result');
  check(await interrupted.page.evaluate(ids=>[game.viewed,...game.queue].map(p=>`${p.id}:0`).join(',')===ids.join(',')&&!game.save.packs['rare:10']&&game.save.packs['base:1']===10,expectedIds),'resumed batch delivers all predetermined results and exact cost');
  await interrupted.context.close();

  for(const failure of ['backup','prepare','finish']){
    const quota=await setup({seed:{...seed(10)}});
    await quota.page.evaluate(({key,failure})=>{
      window.restoreStorage=Storage.prototype.setItem;
      Storage.prototype.setItem=function(name,value){
        if(name===key+':ten-pull-backup'&&failure==='backup'||name===key&&failure==='prepare'||name===key&&failure==='finish'&&JSON.parse(value).draws>1)throw new DOMException('Storage full','QuotaExceededError');
        return window.restoreStorage.call(this,name,value);
      };
      document.querySelector('#basicTenPull').click();
    },{key:store,failure});
    await quota.page.waitForFunction(()=>document.querySelector('#basicTenPullStatus').textContent.includes('未能'));
    check(await quota.page.evaluate(()=>game.save.packs['base:1']===10&&game.save.draws===1&&game.save.keys.length===0),'storage failure keeps inventory and collection intact: '+failure);
    await quota.page.evaluate(()=>{Storage.prototype.setItem=window.restoreStorage;});
    await quota.page.reload({waitUntil:'networkidle'});
    check(await quota.page.evaluate(()=>game.save.packs['base:1']===10&&game.save.draws===1),'storage failure reload retains balance: '+failure);
    if(failure==='finish'){
      check(await quota.page.evaluate(()=>game.save.pending.batch===10),'saved batch retained after result storage failure');
      await quota.page.locator('#basicTenPull').click();
      await quota.page.waitForFunction(()=>game.screen==='result');
      check(await quota.page.evaluate(()=>!game.save.packs['base:1']&&game.save.draws===11),'saved batch retries successfully');
    }
    await quota.context.close();
  }
  passed.push('selected-pack availability, equal-count switching, no mixed sizes, hundred-card reload/parking/resume, storage failure rollback and retry');

  for(const key of ['base:1','base:3','base:10','rare:5','goldFamous:1']){
    const fixture={...seed(10),packs:{[key]:10},currentPack:key,level:{lv:99,charge:8}};
    const together=await setup({seed:fixture}),separate=await setup({seed:fixture});
    // Compare pack rewards independently of when the presentation pays trophy bonuses.
    await together.page.evaluate(()=>{game.seedDraws(123456);game.deferTrophies();});
    await separate.page.evaluate(()=>{game.seedDraws(123456);game.deferTrophies();});
    await together.page.locator('#basicTenPull').click();
    await together.page.waitForFunction(()=>game.screen==='result');
    const batchIds=await together.page.evaluate(()=>[game.viewed,...game.queue].map(person=>person.id)),singleIds=[];
    for(let pack=0;pack<10;pack++){
      await separate.page.evaluate(()=>game.instantSingle());
      await separate.page.waitForFunction(()=>game.screen==='result');
      singleIds.push(...await separate.page.evaluate(()=>[game.viewed,...game.queue].map(person=>person.id)));
    }
    check(batchIds.join(',')===singleIds.join(','),`${key}: batch cards equal ten ordinary openings with the same random draws`);
    const state=page=>page.evaluate(()=>{
      const {draws,level,pity,pitySR,urPity,chests}=game.save;
      return {draws,level,pity,pitySR,urPity,chests};
    });
    check(JSON.stringify(await state(together.page))===JSON.stringify(await state(separate.page)),`${key}: level, pity and rewards equal ten ordinary openings`);
    await together.page.evaluate(()=>game.settleTrophies());
    await separate.page.evaluate(()=>game.settleTrophies());
    check(JSON.stringify(await state(together.page))===JSON.stringify(await state(separate.page)),`${key}: trophy bonuses match after both presentations settle`);
    await together.context.close();await separate.context.close();
  }
  passed.push('seeded comparison with ten actual single-pack openings: same cards, levels, chests and pity including crossing level 100');

  const migration=await setup({legacy:{owned:{25:'2026-12-07',133:'2026-12-07'},tickets:17,pulls:3}});
  check(await migration.page.evaluate(()=>game.save.keys.includes('25:0')&&game.save.keys.includes('133:0')&&game.save.packs['base:1']===17),'previous version save migration');
  check(await migration.page.evaluate(()=>!!localStorage.getItem('kanto-field-archive:v1')),'original save retained');
  await migration.context.close();
  passed.push('existing Pokemon save migrates with collection and balance retained');
  const exhausted=await setup({legacy:{owned:{25:'2026-12-07'},tickets:0,pulls:30}});
  check(await exhausted.page.evaluate(()=>game.save.level.lv>=2),'old exhausted save keeps access to pack replenishment');
  check(await exhausted.page.locator('#marketButton').isVisible(),'migrated market unlocked');
  await exhausted.context.close();

  const pending=await setup({seed:seed()});
  await pending.page.evaluate(()=>game.createPending());
  const predetermined=await pending.page.evaluate(()=>game.pending.id);
  await pending.page.reload({waitUntil:'networkidle'});
  check(await pending.page.evaluate(()=>game.pending.id)===predetermined,'pending card survives reload');
  check(!pending.errors.length,pending.errors.join('\n'));
  await pending.context.close();
  passed.push('predrawn card survives reload');
  const golden=await setup({seed:{...seed(),packs:{'goldFamous:1':2},currentPack:'goldFamous:1'}});
  const probabilities=await golden.page.evaluate(()=>{
    const original=Math.random,result={};
    try{
      for(const key of ['goldFamous:1','famous:1']){
        const counts=[0,0,0,0,0];
        for(let i=0;i<10000;i++){
          let first=true;
          Math.random=()=>{if(first){first=false;return (i+.5)/10000;}return .5;};
          counts[game.draw(key).tier]++;
        }
        result[key]=counts;
      }
      Math.random=()=>.5;game.createPending();
      return result;
    }finally{Math.random=original;}
  });
  check(probabilities['goldFamous:1'].join(',')==='0,0,0,9500,500','golden pack is exactly 95% SSR and 5% UR across stratified rolls');
  check(probabilities['famous:1'][4]===100,'evolution pack UR chance is exactly 1% across stratified rolls');
  await golden.page.reload({waitUntil:'networkidle'});
  check(await golden.page.evaluate(()=>game.pending.tier===3),'golden SSR predraw survives reload');
  await golden.page.locator('#pouch').click();
  await golden.page.waitForFunction(()=>game.screen==='result');
  check(await golden.page.evaluate(()=>game.viewed.tier===3&&game.save.packs['goldFamous:1']===1),'golden pack opens an SSR and consumes one pack');
  check(!golden.errors.length,golden.errors.join('\n'));
  await golden.context.close();
  passed.push('golden pack 95% SSR/5% UR, evolution pack 1% UR, actual golden SSR opening and reload verified');
  const national=await setup({seed:seed()});
  check(await national.page.evaluate(()=>POKEMON_DATA.length===1025 && new Set(POKEMON_DATA.map(p=>p.id)).size===1025),'1025 unique species');
  check(await national.page.locator('#gameTagline').innerText().then(text=>text.includes('1025')),'National Dex headline');
  const reachable=await national.page.evaluate(()=>{
    const original=Math.random;
    const samples=[152,252,387,495,650,722,810,906,1000,1025];
    try{
      return samples.map(id=>{
        const pokemon=POKEMON_DATA.find(p=>p.id===id);
        const pool=POKEMON_DATA.filter(p=>p.rarity===pokemon.rarity);
        const rolls=[{C:0,UC:.9,R:.995,UR:.9999,EX:.999999}[pokemon.rarity],(pool.findIndex(p=>p.id===id)+.5)/pool.length];
        Math.random=()=>rolls.shift();
        return {wanted:id,drawn:game.draw('base:1').id};
      });
    }finally{Math.random=original;}
  });
  check(reachable.every(row=>row.wanted===row.drawn),'new generations are reachable through the basic pack');
  await national.context.close();
  const newest=await setup({mobile:true,seed:{...seed(),pending:{cards:['1025:0'],queue:[],wishId:0,pack:'base:1',rest:[]}}});
  await newest.page.locator('#pouch').click();
  await newest.page.waitForFunction(()=>game.screen==='result'&&game.artReady);
  check(await newest.page.locator('#personName').innerText()==='桃歹郎','last National Dex species name');
  check(await newest.page.locator('#personCard .origin').innerText().then(text=>text.includes('北上乡')&&text.includes('第九世代')),'new species generation and region');
  check(await newest.page.locator('#personCard').evaluate(card=>card.scrollHeight<=card.clientHeight+1),'new species card fits original layout');
  await newest.page.screenshot({path:`${output}/mobile-national-dex.png`});
  check(!newest.errors.length,newest.errors.join('\n'));
  await newest.context.close();
  const upgrade=await setup({seed:{...seed(7),keys:['1:0','25:0','150:0'],favorites:['25:0']}});
  check(await upgrade.page.evaluate(()=>game.save.keys.join(',')==='1:0,25:0,150:0'&&game.save.favorites.includes('25:0')&&game.save.packs['base:1']===7),'0.2 collection, favorites and balance survive expansion');
  await upgrade.page.locator('#binderButton').click();
  check(await upgrade.page.locator('#binderCount').innerText().then(text=>text.replace(/\D/g,'').includes('1025')),'National Dex total in binder');
  await upgrade.context.close();
  passed.push('1025 species, new generations reachable, ninth-generation card and existing 0.2 save verified');
  const rare=await setup({motion:'no-preference',seed:{...seed(),keys:['150:0'],pending:{cards:['150:0'],queue:[],wishId:0,pack:'base:1',rest:[]}}});
  // The original floating pack never becomes geometrically stationary.
  await rare.page.locator('#pouch').click({force:true});
  await rare.page.waitForFunction(()=>game.screen==='result'&&game.viewed.id===150&&game.ready,{timeout:20000});
  check(await rare.page.locator('#personCard').getAttribute('class').then(value=>value.includes('UR')),'original UR ceremony');
  await rare.page.screenshot({path:`${output}/desktop-ur.png`});
  await rare.page.locator('#againButton').click();
  if(await rare.page.locator('#levelDialogOk').isVisible())await rare.page.locator('#levelDialogOk').click();
  await rare.page.locator('#binderButton').click();
  await rare.page.locator('[data-person="150:0"]').click();
  await rare.page.locator('#shareButton').click();
  await rare.page.waitForSelector('.share-code');
  const code=await rare.page.locator('.share-code').innerText();
  check(await rare.page.locator('.share-picture').evaluate(image=>image.complete&&image.naturalWidth===600),'Pokemon share picture');
  const receiver=await setup({seed:{...seed(),level:{lv:3,charge:0}}});
  await receiver.page.locator('#giftButton').click();
  await receiver.page.locator('#giftInput').fill(code);
  await receiver.page.locator('[data-gift="claim"]').click();
  await receiver.page.waitForSelector('[data-gift="confirm"]');
  await receiver.page.locator('[data-gift="confirm"]').click();
  check(await receiver.page.evaluate(()=>game.save.keys.includes('150:0')),'Pokemon gift redemption');
  check(!rare.errors.length,rare.errors.join('\n'));
  check(!receiver.errors.length,receiver.errors.join('\n'));
  await rare.context.close();await receiver.context.close();
  passed.push('full-motion UR reveal and Pokemon share/gift round trip');
  const live=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'});
  const livePage=await live.newPage(),liveErrors=[];
  livePage.on('pageerror',error=>liveErrors.push(error.message));
  await livePage.goto(`${base}/`,{waitUntil:'networkidle'});
  await livePage.locator('#pouch').click();
  await livePage.waitForSelector('#personName');
  await livePage.waitForTimeout(500);
  check(await livePage.locator('#personCard canvas').evaluate(canvas=>canvas.toDataURL().length>15000),'live card portrait paints');
  check(!liveErrors.length,liveErrors.join('\n'));
  await live.close();
  passed.push('real LAN page opens and draws a Pokemon with its bundled portrait');
  await writeFile(`${output}/results.json`,JSON.stringify({passed},null,2));
  console.log(passed.join('\n'));
} finally {
  await browser.close();
}
