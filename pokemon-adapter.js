// Runs inside the original 100bcards closure. Presentation remains in that engine.
const POKE_BY_ID = new Map(POKEMON_DATA.map(p => [p.id, p]));
const POKE_TIER = {C:0, UC:1, R:2, UR:3, EX:4};
const POKE_STATS = ['hp','attack','defense','specialAttack','specialDefense','speed'];
const POKE_STAT_NAMES = ['体力','攻击','防御','特攻','特防','速度'];
const POKE_IMAGES = new Map();

function pokemonPerson(id) {
  const pokemon = POKE_BY_ID.get(Number(id));
  if (!pokemon) throw new Error('未知宝可梦编号');
  const tier = POKE_TIER[pokemon.rarity];
  const attributes = POKE_STATS.map((key, i) => {
    const value = pokemon.stats[key];
    const score = Math.min(180, Math.round(value / 180 * 100));
    const attributeTier = value >= 150 ? 4 : value >= 120 ? 3 : value >= 90 ? 2 : value >= 65 ? 1 : 0;
    return {name:POKE_STAT_NAMES[i], value, score, tier:attributeTier, rank:RARITIES[attributeTier].threshold};
  });
  return {
    id:pokemon.id, age:0, name:pokemon.name, pokemon,
    tier, score:pokemon.baseTotal, attributes, tags:[],
    place:pokemon.region, nation:pokemon.region, era:pokemon.generationName, profile:'pokemon',
    birth:1996, year:1996, life:null, remaining:0, female:false,
    role:pokemon.genus, historical:null, wish:'', wishId:0, wishKind:'',
  };
}

function pokemonDraw(key, state, lv) {
  const kind = packKind(key);
  const candidates = POKEMON_DATA.filter(p => !kind.pokemonTypes || p.types.some(type => kind.pokemonTypes.includes(type)));
  let weights;
  if(kind.famous){
    const {regularTiers,urChance}=kind.famous;
    const counts=RARITIES.map((_,tier)=>candidates.filter(p=>POKE_TIER[p.rarity]===tier).length);
    const total=regularTiers.reduce((sum,tier)=>sum+counts[tier],0);
    weights=counts.map((count,tier)=>tier===4?urChance:regularTiers.includes(tier)?(1-urChance)*count/total:0);
  }else{
    weights=urPityWeights(pityWeights(kind.weights), lv);
  }
  // A type pack can only roll tiers present in its pool.
  const available = weights.map((weight, tier) => candidates.some(p => POKE_TIER[p.rarity] === tier) ? weight : 0);
  const tier = rollCardTier(available);
  const pool = candidates.filter(p => POKE_TIER[p.rarity] === tier);
  const pokemon = pool[Math.floor(Math.random() * pool.length)];
  return {person:pokemonPerson(pokemon.id), queue:state.queue.slice()};
}

function pokemonPortrait(canvas, person) {
  const p = person.pokemon;
  const colors = {
    grass:['#b4d8b0','#e8eed2'], fire:['#e5b99e','#f7e2c1'],
    water:['#accbdc','#dce9e0'], electric:['#e3d395','#f4edcb'],
    psychic:['#c9b9da','#ecdfeb'], ghost:['#a8a6c8','#d5d1e4'],
  };
  const [top,bottom] = colors[p.types[0]] || ['#bacfc3','#e4e8d9'];
  canvas.width = 672; canvas.height = 352;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0,0,0,352);
  gradient.addColorStop(0,top); gradient.addColorStop(1,bottom);
  function paint(image) {
    ctx.fillStyle = gradient; ctx.fillRect(0,0,672,352);
    ctx.fillStyle = '#ffffff25';
    for(let x=0;x<672;x+=32) for(let y=0;y<352;y+=32) if((x+y)%64===0) ctx.fillRect(x,y,32,32);
    ctx.fillStyle = '#304d3c18'; ctx.beginPath(); ctx.ellipse(336,308,102,16,0,0,Math.PI*2); ctx.fill();
    if(image) {
      const scale = Math.min(360/image.naturalWidth,308/image.naturalHeight);
      const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
      ctx.drawImage(image,336-w/2,174-h/2,w,h);
    }
  }
  let image = POKE_IMAGES.get(p.id);
  if(!image) { image = new Image(); image.src=p.image; POKE_IMAGES.set(p.id,image); }
  paint(image.complete && image.naturalWidth ? image : null);
  if(!image.complete) image.addEventListener('load',()=>paint(image),{once:true});
}

function pokemonScoreDetails(person) {
  if(!person) return;
  const p=person.pokemon;
  openDialog('宝可梦档案',`<div class="rank-panel ${RARITIES[person.tier].key}"><strong>${safe(p.name)}</strong><small>全国图鉴 No. ${String(p.id).padStart(3,'0')} · ${safe(p.genus)}</small></div><p>${safe(p.flavor)}</p><p>身高 ${p.height} 米 · 体重 ${p.weight} 千克 · 种族值合计 ${p.baseTotal}</p>`);
}

async function pokemonReady(person) {
  let image=POKE_IMAGES.get(person.id);
  if(!image){image=new Image();image.src=person.pokemon.image;POKE_IMAGES.set(person.id,image);}
  try{await image.decode();}catch{ /* Keep the text readable when an image cannot load. */ }
}

function pokemonConfigurePacks() {
  const themed = {
    africa:['草与虫宝可梦包',['grass','bug']],
    asia:['火与格斗宝可梦包',['fire','fighting']],
    europe:['水与冰宝可梦包',['water','ice']],
    americas:['电与飞行宝可梦包',['electric','flying']],
    oceania:['超能力与幽灵包',['psychic','ghost']],
  };
  const keep = new Set(['base','rare','gold','superRare','mega','famous','goldFamous',...Object.keys(themed)]);
  for(const key of Object.keys(PACK_KINDS)) if(!keep.has(key)) delete PACK_KINDS[key];
  for(const [key,[name,types]] of Object.entries(themed)) {
    PACK_KINDS[key].name=name; PACK_KINDS[key].pokemonTypes=types;
  }
  PACK_KINDS.base.name='基础包';
  PACK_KINDS.famous.name='进化宝可梦包';
  PACK_KINDS.goldFamous.name='黄金传说包';
  PACK_KINDS.goldFamous.famous={regularTiers:[3],urChance:.05};
}

function pokemonMigrate() {
  if(localStorage.getItem(STORE)) return;
  try {
    const previous=JSON.parse(localStorage.getItem('kanto-field-archive:v1'));
    if(!previous) return;
    const keys=Object.keys(previous.owned||{}).filter(id=>POKE_BY_ID.has(Number(id))).map(id=>`${Number(id)}:0`);
    const pulls=Number.isSafeInteger(previous.pulls)&&previous.pulls>=0?previous.pulls:0;
    localStorage.setItem(STORE,JSON.stringify({
      keys, favorites:[], draws:pulls, sound:previous.sound!==false,
      baseLimited:true, packs:{'base:1':Math.max(0,Math.floor(previous.tickets||0))},
      currentPack:'base:1', guideSeen:keys.length>0,
      level:{lv:1+Math.floor(pulls/10),charge:pulls%10},
    }));
  } catch { /* Keep the earlier save available when migration cannot be written. */ }
}

function pokemonConfigureTrophies() {
  const keep=new Set(['open','cards','level','r','sr','ssr','ur','rainbow','kinds','ten','gold','blue','twin','hot','dry','night','dawn','streak','market','fav','shares','gifts','total']);
  const limits={cards:[10,30,60,100,151],r:[1,5,10,20,30],sr:[1,5,15,30,45],ssr:[1,3,7,14],ur:[1,3,5],kinds:[3,6,9,12],fav:[1,5,20,50,100],total:[10,20,40,60,80]};
  const tracks=TROPHY_TRACKS.filter(track=>keep.has(track.id));
  for(const track of tracks) if(limits[track.id]) track.steps=track.steps.map(([,grade],i)=>[limits[track.id][i],grade]).filter(([n])=>n!==undefined);
  tracks.splice(tracks.length-1,0,{
    id:'national',name:'全国图鉴',goal:n=>`收录 ${n} 种宝可梦`,
    steps:[[251,1],[386,2],[649,3],[809,4],[POKEMON_DATA.length,4]],
    value:()=>save.keys.length,
  });
  TROPHY_TRACKS.splice(0,TROPHY_TRACKS.length,...tracks);
}
