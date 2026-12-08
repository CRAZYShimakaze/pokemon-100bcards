"""Adapt the checked-out 100bcards page while preserving its UI and animations."""

import argparse
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument('--source', type=Path, default=ROOT.parent / '100bcards-ten-pull' / 'index.html')
args = parser.parse_args()
html = args.source.read_text()


def replace(old, new, count=1):
    global html
    if html.count(old) != count:
        raise ValueError(f'Original page changed near {old[:90]!r}')
    html = html.replace(old, new)


def replace_block(start, end, new):
    global html
    first = html.index(start)
    last = html.index(end, first)
    html = html[:first] + new + '\n' + html[last:]


replace('<script>\n(()=>{', '<script>\n' + (ROOT / 'data.js').read_text() + '\n</script>\n<script>\n(()=>{\n' + (ROOT / 'pokemon-adapter.js').read_text())
replace("const STORE='human-archive-pixel-2';", "const STORE='pokemon-100bcards:v2';")
replace("const LANG_KEY='archive-lang';", "const LANG_KEY='pokemon-100bcards:lang';")
replace('let save=load();', 'pokemonMigrate();\nlet save=load();')
# Keep the original presentation, with ten real packs recorded under their existing key.
replace_block('(function installBasicTenPull() {', '\n})();', (ROOT / 'ten-pull.js').read_text().rstrip())
replace_block('    const readPending=p=>', '    let pending=readPending(raw.pending);', '''    const readPending=p=>{
      if(!validPack(p?.cards))return null;
      const pack=validPackKey(p.pack)?p.pack:'base:1',batch=p.batch===10?10:1;
      const validRest=Array.isArray(p.rest)&&p.rest.length<packCards(pack)*batch&&p.rest.every(c=>c&&validPack([c.key])&&Number.isInteger(c.tier));
      if(batch===10&&(!validRest||p.rest.length!==packCards(pack)*10-1||!(packs[pack]>=10)))return null;
      return {cards:p.cards.slice(0,1),queue:validDramaQueue(p.queue),name:typeof p.name==='string'?p.name.slice(0,20):undefined,wishId:p.wishId,pack,batch,
        rest:validRest?p.rest.map(c=>({key:c.key,wishId:c.wishId,queue:validDramaQueue(c.queue),tier:c.tier})):undefined};
    };
''')
replace('  let person=pending;\n  revealQueue=[];', '''  const snapshot=JSON.stringify(save),chargeSize=chargeQueue.length;
  let person=pending;
  revealQueue=[];''')
replace('  const packKey=save.pending?.pack??save.currentPack,total=packCards(packKey);', '''  const packKey=save.pending?.pack??save.currentPack,batch=save.pending?.batch===10?10:1,size=packCards(packKey),total=size*batch;
  if((save.packs[packKey]??0)<batch){recoverPackInput();return;}
  let group=[];''')
replace('    advancePackPity(pityProgress,who.tier);\n  };', '''    advancePackPity(pityProgress,who.tier);
    group.push(who);
    if(group.length===size){save.draws++;trophyOnPack(packKey,group);pityAfterPack(group);group=[];}
  };''')
replace('  save.draws++;trophyDay();', '  trophyDay();')
replace('    dots.innerHTML=Array.from({length:revealTotal},(_,i)=>`<i class="${i<shown?\'on\':\'\'}"></i>`).join(\'\');', '''    const steps=Math.min(10,revealTotal),done=Math.ceil(shown*steps/revealTotal);
    dots.innerHTML=Array.from({length:steps},(_,i)=>`<i class="${i<done?'on':''}"></i>`).join('');''')
replace("save.packs[packKey]--;if(!save.packs[packKey])", "save.packs[packKey]-=batch;if(!save.packs[packKey])")
replace('  {const people=[person,...revealQueue];trophyOnPack(packKey,people);pityAfterPack(people);addCharge(people.map(p=>p.tier));}', '  addCharge([person,...revealQueue].map(p=>p.tier));')
replace('  storeSave();counters();\n  const rect=pouch.getBoundingClientRect();', '''  storeSave();
  if(storageIssue&&batch===10){
    save=JSON.parse(snapshot);pending=savedPending();revealQueue=[];revealTotal=1;chargeQueue.length=chargeSize;applyLevel();recoverPackInput();counters();
    byId('basicTenPullStatus').textContent='未能保存开包结果，卡包未扣除，可稍后重试。';return;
  }
  counters();
  const rect=pouch.getBoundingClientRect();''')
replace('const packKind=key=>', 'pokemonConfigurePacks();\nconst packKind=key=>')
replace("return supportedPersonId(id)&&age<122*12&&!retiredHistoricalIds.has(id);", 'return POKE_BY_ID.has(id)&&age===0;')
replace_block('function loadPerson(key){', '\n\nconst PHYSICAL_TRAITS', "function loadPerson(key){return pokemonPerson(Number(key.split(':')[0]));}\n")
replace_block('function drawFromPack(key,state=save.drama,lv=save.level.lv){', '// Bookkeeping for one collected card;', 'function drawFromPack(key,state=save.drama,lv=save.level.lv){return pokemonDraw(key,state,lv);}')
replace_block('function collectCard(who,queue){', '// Every card of a multi-card pack', "function collectCard(who,queue){const key=personKey(who);if(!save.keys.includes(key))save.keys.push(key);}")
replace_block('function portrait(canvas,p){', '\n\n/* ===================== presentation layer:', 'function portrait(canvas,p){pokemonPortrait(canvas,p);}')
replace('function applyWish(person,id){', 'function applyWish(person,id){\n  if(person.pokemon)return person;')
replace('if(!packKind(pending.pack).famous&&dramaScore(person)<requiredDrama(drama)', 'if(!person.pokemon&&!packKind(pending.pack).famous&&dramaScore(person)<requiredDrama(drama)')
replace("String(p.id).padStart(11,'0')", "String(p.id).padStart(3,'0')")

# Change the card's content within the original record, portrait, radar and tag elements.
replace("  const tags=p.tags.slice(0,shown).map(tagMarkup).join('')+(p.tags.length>shown?`<button class=\"ability-more\" data-more-tags>查看更多<b>${p.tags.length}</b></button>`:'');", "  const tags=p.pokemon.typeLabels.map(type=>`<span class=\"ability-tag ${RARITIES[p.tier].key}\"><b>${RARITIES[p.tier].key}</b><span>${safe(type)}</span></span>`).join('');")
replace("${birthLabel(p)}出生 · ${origin}<br>${calendar(p.year)} · ${p.female?'女':'男'}${role}", '${origin}<br>${safe(p.pokemon.genus)} · 全国图鉴 No. ${String(p.id).padStart(3,\'0\')}')
replace_block('    <dl class="life">', '    ${radarMarkup(p.attributes)}', '''    <dl class="life"><div><dt>身高</dt><dd><strong>${p.pokemon.height}</strong>米</dd></div><div><dt>体重</dt><dd><strong>${p.pokemon.weight}</strong>千克</dd></div><div><dt>种族值合计</dt><dd><strong>${p.pokemon.baseTotal}</strong></dd></div></dl>
    <p class="wish"><b>图鉴描述</b>${safe(p.pokemon.flavor)}</p>
''')
replace('<div class="tags-heading"><strong>天赋</strong></div>${tags?', '<div class="tags-heading"><strong>属性</strong></div>${tags?')
replace("${safe(p.place)} · ${Math.floor(p.age/12)||p.age}${p.age>=12?'岁':'个月'}", "${safe(p.pokemon.typeLabels.join(' / '))} · ${safe(p.pokemon.genus)}")
replace('已收录 ${number(save.keys.length)} 张卡 · ${number(save.favorites.length)} 张已收藏', '已收录 ${number(save.keys.length)} / ${number(POKEMON_DATA.length)} 种 · ${number(save.favorites.length)} 张已收藏')
replace('${safe(person.place)} · ${person.score} 分', '${safe(person.pokemon.typeLabels.join(\' / \'))} · 种族值 ${person.score}')

replace_block('function cardScoreDetails(person){', 'function lifeDetails(person){', 'function cardScoreDetails(person){pokemonScoreDetails(person);}')
replace_block('function attributeDetails(index){', 'function abilityDetails(i,back=null){', '''function attributeDetails(index){
  const item=viewed?.attributes[index];if(!item)return;
  openDialog(item.name,`<div class="rank-panel ${RARITIES[item.tier].key}"><strong>${item.value}</strong><small>${safe(viewed.name)} · ${item.name}种族值</small></div><p>六项种族值来自宝可梦公开图鉴数据。</p>`);
}''')
replace('axesAttributes.map(({name,score,rank,tier},i)=>{', 'axesAttributes.map(({name,score,rank,tier,value},i)=>{')
replace('<b>${score}</b>${badge(tier)}</span></button>', '<b>${value??score}</b>${badge(tier)}</span></button>')
replace('超越了 ${exceededPercent(rank)}% 的人类，查看排名', '宝可梦种族值 ${value??score}，查看详情')
replace_block('function rules(){', 'function attributeDetails(index){', "function rules(){openDialog('开包说明','<p>点击卡包，或向右拖动封口即可撕开。当前选中的同一种卡包满 10 包即可十连，保留每包原有张数，自动逐张展示并显示结果总览。</p><p>相同编号代表同一只宝可梦。市场、升级与宝箱沿用原版流程。</p>');}")

replace("heading.firstElementChild.textContent=tr('1000亿');", "heading.firstElementChild.textContent='宝可梦';")
replace("heading.lastChild.nodeValue=tr('分之一');", "heading.lastChild.nodeValue='收藏卡';")
replace("byId('gameTagline').textContent=tr('从地球历史上的所有人类中抽一个！');", "byId('gameTagline').textContent=`从全国图鉴的 ${POKEMON_DATA.length} 只宝可梦中抽一个！`;")
replace("document.title=tr('1000亿分之一');", "document.title='宝可梦收藏卡';")
replace('function detectLang(){', "function detectLang(){return 'zh';\n")
replace('const stepGoal=(track,k)=>', 'pokemonConfigureTrophies();\nconst stepGoal=(track,k)=>')
replace('if(!save.draws&&!save.keys.length&&pending&&pending.tier>0&&!packKind(save.currentPack).famous){', 'if(!save.draws&&!save.keys.length&&pending&&!pending.pokemon&&pending.tier>0&&!packKind(save.currentPack).famous){')

replace("const art=document.createElement('canvas');pxPaint(art,pxBuild(person),0);", "const art=document.createElement('canvas');pokemonPortrait(art,person);")
replace("shareButton.addEventListener('click',()=>{", "shareButton.addEventListener('click',async()=>{")
replace("  sharePicture=giftPicture(viewed,code,byId('personName').textContent);", "  await pokemonReady(viewed);\n  sharePicture=giftPicture(viewed,code,byId('personName').textContent);")
replace('function redeemGift(text){', 'async function redeemGift(text){')
replace('if(!supportedPersonId(id)||wish>=WISH_BY_ID.length)return null;', 'if(!POKE_BY_ID.has(id)||age!==0||wish!==0)return null;')
replace("  let identity=null;try{identity=card&&identityOf(card.id);}catch{}\n  if(!identity||card.age>identity.maxAge){say('无法识别');return;}", "  if(!card){say('无法识别');return;}")
replace("  const person=applyWish(loadPerson(key),card.wish);", "  const person=applyWish(loadPerson(key),card.wish);\n  await pokemonReady(person);")
replace('BigInt(wish)<<48n|5n<<61n', 'BigInt(wish)<<48n|6n<<61n')
replace('if(v>>61n!==5n)return null;', 'if(v>>61n!==6n)return null;')

# Keep original dialogs and close handling, replace only the About dialog content.
replace_block('function showAbout(){', "byId('aboutButton').addEventListener", '''function showAbout(){
  openDialog('关于', '<p>宝可梦收藏卡 0.4.0。收录全国图鉴 1025 只宝可梦。界面与开包动画改编自 100bcards，宝可梦数据及绘像来自 PokeAPI。</p><p>这是非官方同人版本。进度保存在当前浏览器，与原版独立。</p>');
}
''')
replace('aria-label="抽到的人生档案"', 'aria-label="抽到的宝可梦档案"')
html = re.sub(r'<link rel="canonical" href="[^"]*">', '', html, count=1)
html = re.sub(r'<meta name="description" content="[^"]*">', '<meta name="description" content="沿用 100bcards 界面与动画的宝可梦收藏版本。">', html, count=1)
html = html.replace('<title>1 in 100 Billion</title>', '<title>宝可梦收藏卡</title>')
html = html.replace('</head>', '''<style>
@font-face{font-family:PokemonFallback;src:url(assets/fonts/noto-sans-sc-400.woff2) format('woff2');font-display:swap}
body{font-family:Archive,PokemonFallback,sans-serif}
</style>
</head>''', 1)
(ROOT / 'index.html').write_text(html)
print('Generated original 100bcards UI with Pokemon content.')
