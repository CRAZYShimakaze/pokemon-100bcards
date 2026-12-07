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
