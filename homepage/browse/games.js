const links = ["", "https://thinair.hridya.tech", "https://sandwake.apps.grok.bot", "https://split82.itch.io/no-flat-ground", null, "https://catsvsdogs.fun", "https://salmon.petergostev.chatgpt.site", "https://claude.ai/artifact/7oqt7kpFXbzUNrziLSJQ9C", "https://arcade.goldy.xyz/games/yum-cha-rumble", "https://sakura-touge.pages.dev/?v=2", "https://downhill-sf.pages.dev", "https://claude.ai/artifact/Ad1AgixsAzWAp4y6p6zkCA"]
links.rally='https://rallybenchbymatthewabides.xyz/'
links.dario='https://chetaslua.github.io/super-mario-realism/'
const games=[
 [9,'Sakura Touge','Racing','Drift through cherry blossoms on a Japanese mountain pass at golden hour.'],
 ['dario','Super Dario — The Crown Conduit','Action','Jump across a crumbling aqueduct, recover three stolen cores and take on Krag Ironjaw.'],
 [1,'Thin Air','Sports','Switch between skis and a speed wing to outrun an avalanche on a snowy mountain.'],
 [6,'Salmon Run','Arcade','Orbit a mountain stream, splash the water and follow leaping salmon fillets. Requires WebGPU.'],
 [2,'Sand Wake','Action','Ride a giant sandworm, eat spice and leap onto rival worms to take control.'],
 [5,'Cats vs. Dogs','Action','Pick a side and team up in a colorful first-person battle for pet supremacy.'],
 ['rally','Trollvei 84','Racing','Race down a rain-slick forest road in a 1.5 km rally stage. Requires WebGPU.'],
 [10,'Downhill SF','Sports','Chain skateboard tricks down San Francisco’s steep streets and over cable cars.'],
 [8,'Yum Cha Rumble','Action','Duel a friend as a dumpling while dodging cleavers and chopsticks.'],
 [7,'Thirty Floors Up','Simulation','Launch a paper plane over Manhattan and ride the updrafts between skyscrapers.'],
 [3,'No Flat Ground','Sports','Race a mountain bike through narrow alleys and down flights of stone stairs.'],
 [11,'Low Sun','Arcade','Carve down a winding coastal road on a longboard as the sun sets.']
]
const catalog = [
 ['rain','Rain Stage VIII · Apex Trails','Racing','Ride a 6 km motorcycle rally in the rain. Practice seven sectors or race your best ghost.','https://rain-stage-viii.dsaroha231.workers.dev/'],
 ['fly','Fly Pieter','Simulation','Take off in a prop plane and explore a shared sky. Use both sticks to fly and the triggers for power.','https://fly.pieter.com/'],
 ['bash','Bash Fighter','Action','Knock rivals off a platform in battles with up to 20 fighters, including bots.','https://bashfighter.com/'],
 ['wen','WenWare','Puzzle','Search a panoramic scene for clues, then guess the place and year.','https://wen-ware.com/'],
 ['cap','A Game About Capybaras Delivering Food','Arcade','Balance a stack of orders on a scooter as you deliver food around Capywood.','https://capybara-vibejam26.leocoout.dev/'],
 ['wow','World of ClaudeCraft','Simulation','Choose a class, explore dungeons and team up for raids in a shared fantasy world.','https://worldofclaudecraft.com/'],
 ['taxi','The Great Taxi Assignment','Racing','Pick up fares and race the clock through the streets of 1980s Vibe City.','https://great-taxi-assignment.netlify.app/'],
 ['tiny','Tiny Skies','Simulation','Explore a miniature world with friends by biplane, flying carpet or boat.','https://tinyskies.vercel.app/'],
 ['fanto','Fanto’s Mega-Mart','Arcade','Steer a rocket-powered shopping cart through the aisles of a haunted supermarket.','https://fantos-megamart.vercel.app/'],
 ['craft','Infinite Craft','Puzzle','Combine water, fire, wind and earth, then mix your discoveries to invent new things.','https://neal.fun/infinite-craft/'],
 ['eyrie','Eyrie','Action','Catch spirits and feed the shrine as you defend it with other players.','https://playeyrie.com/'],
 ['salt','Saltline','Action','Fight through a rain-soaked container port to disable three uplink relays.','https://claude.ai/artifact/BGY1SztrAYcJQHSsnHHGmp'],
 ['neon','Neon Intercept','Action','Follow the courier, dodge obstacles and choose a route in an interactive video chase.','https://foundplay.io/games/neon-intercept#play'],
 ['vibe','Vibeware','Arcade','Play as a bot and work through a rapid series of miniature tasks.','https://vibeware.vercel.app/']
]
const genres=['Action','Racing','Sports','Arcade','Puzzle','Simulation']
const supported=new Set([9,'dario',1,5,'rally',10,8,'fly','bash','wow','fanto'])
// Curated by input design, independently of whether the game also accepts a pad.
// Prefer direct manipulation, dedicated touch controls or precision mouse aiming.
const inputs=new Map()
const inputNames={touch:'Phone / touch',mouse:'Mouse only',keyboard:'Keyboard + mouse'}
function tagInputs(id,values){
 const valid=Object.keys(inputNames).filter(k=>values.includes(k))
 if(valid.length)inputs.set(id,valid)
}
// Dragging, tapping and selecting objects on a board, map or canvas.
for(const id of ['craft','wen','mudwater','swamp-civilization','little-lives','apeville','swampmon-pocket','pawhold'])
 tagInputs(id,['touch','mouse'])
// On-screen steering, movement sticks or action buttons.
for(const id of ['cap','tiny','bash','eyrie','dario',9,8,1,2,'black-salt','apekart','bike-lisbon','homestead',
 'one-more-box','project-skyroad','too-close','lego-sky','descenso'])
 tagInputs(id,['touch'])
// Precision camera, aim and combat. Some also have mobile controls.
for(const id of ['breakline','komodo-kings','grand-escapes','boosted-volleyball',5])
 tagInputs(id,['keyboard'])
tagInputs('wow',['touch','keyboard'])
function inputLabel(id){
 const types=inputs.get(id)
 return types?`<div class="inputLabel">${types.map(k=>inputNames[k]).join(' · ')}</div>`:''
}
// First impressions. Keep missing scores distinct from zero.
const reviews=new Map()
function review(id,fun,controls,replay,clarity,note){
 const score=Math.round((40*fun+25*controls+20*replay+15*clarity)/10)/10
 reviews.set(id,{score,note})
}
review('craft',9,9,9,8,'Turning steam into mud and then brick made it hard to stop experimenting.')
review('bash',9,8,9,6,'Quick knockouts make for great rematches, though eight fighters are hard to track.')
review('mudwater',8,9,8,6,'Upgrading a card to steal back a square felt great once the placement rules clicked.')
review('swampmon-pocket',8,7,8,8,'Rain weakened my fire starter. Seeing the catch odds made the next move an interesting gamble.')
review('neon',7,7,5,8,'Picking the ghostline paid off, but the chase left little room to improvise.')
// Only publish for a current title at its exact play URL. Keep initial scores as fallback.
function applyReviews(rows){
 if(!Array.isArray(rows))return
 const ids=new Map(games.map(([id])=>[String(id),id]))
 let changed=false
 for(const r of rows){
  const id=ids.get(r?.id)
  if(id===undefined||links[id]!==r.url||!Number.isFinite(r.score)||r.score<0||r.score>10||
   !Number.isInteger(r.seconds)||r.seconds<300||r.seconds>3600||
   typeof r.note!=='string'||!r.note.trim()||r.note.length>220||
   !/^\d{4}-\d{2}-\d{2}$/.test(r.reviewed)||!Number.isFinite(Date.parse(r.reviewed)))continue
  reviews.set(id,{score:r.score,note:r.note,seconds:r.seconds,reviewed:r.reviewed,padInputs:r.padInputs})
  changed=true
 }
 if(!changed)return
 const focus=document.activeElement?.closest?.('article')?.querySelector('a')?.href
 render()
 if(focus)Array.from(list.querySelectorAll('article a')).find(a=>a.href===focus)?.focus({preventScroll:true})
}
function rating(id){
 const r=reviews.get(id)
 if(!r)return '<div class="unrated">Not yet rated</div>'
 const byline=r.seconds?`<div class="byline">AI playtest · ${Math.floor(r.seconds/60)} min · ${displayDate.format(new Date(r.reviewed))}${Number.isInteger(r.padInputs)&&r.padInputs>=3?' · Simulated pad':''}</div>`:''
 return `<div class="rating"><strong>${r.score.toFixed(1)} / 10</strong><div aria-hidden="true" style="--fill:${Math.round(r.score*10)}%"></div></div><div class="note">${byline}${escapeHTML(r.note)}</div>`
}
// These modes use one camera. Online rooms alone do not qualify.
const modes=new Map([
 ['bash',{shared:'2 players · Local match'}],
 [8,{shared:'2 players · Versus'}],
 ['tabletop-champions',{shared:'Up to 4 · Party'}],
 ['apekart',{shared:'2 players · Boss co-op'}]
])
function localLabel(id){
 const m=modes.get(id)
 return ['split','shared'].filter(k=>m?.[k]).map(k=>
  `<div class="local">${k==='split'?'Split':'Shared'} screen${m[k]===true?'':' · '+escapeHTML(m[k])}</div>`).join('')
}
const added=new Map(), images=new Map()
for(const [id,,,,url] of catalog) links[id]=url
games.unshift(...catalog)
for(const [id] of games){
 added.set(id,'2026-12-27')
 images.set(id,'/browse/'+id+'.jpg')
}
images.set('rain','/browse/rain-a7fa6e31de04.jpg')
const displayDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})
function isNew(date,now=Date.now()){
 const age=now-Date.parse(date+'T00:00:00Z')
 return age>=0&&age<7*86400000
}
function escapeHTML(value){
 return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
}
function https(value){
 try{
  const u=new URL(value)
  return u.protocol==='https:'&&!u.username&&!u.password
 }catch{return false}
}
function addEntries(rows){
 if(!Array.isArray(rows))return
 const removed=new Set(rows.map(row=>row?.removedUrl).filter(https))
 let changed=false
 for(let i=games.length-1;i>=0;i--){
  if(removed.has(links[games[i][0]])){
   games.splice(i,1)
   changed=true
  }
 }
 const fresh=[]
 const urls=new Set(Object.values(links))
 for(const row of rows){
  if(!row||typeof row!=='object')continue
  const {id,title,genre,description,url,image,added:date,xbox,evidence}=row
  if(![id,title,description,url,image,date].every(x=>typeof x==='string'&&x.trim())||
   !/^[a-z][a-z0-9-]{0,65}$/.test(id)||id in links||urls.has(url)||removed.has(url)||!genres.includes(genre)||
   !https(url)||!https(image)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
   new Date(date).toISOString().slice(0,10)!==date||Date.parse(date)>Date.now())continue
  links[id]=url
  urls.add(url)
  images.set(id,image)
  added.set(id,date)
  if(xbox===true&&typeof evidence==='string'&&evidence.includes('https://'))supported.add(id)
  if(['split','shared'].includes(row.localMode)&&https(row.localEvidence))
   modes.set(id,{...modes.get(id),[row.localMode]:true})
  if(Array.isArray(row.inputs)&&typeof row.inputEvidence==='string'&&https(row.inputEvidence))
   tagInputs(id,row.inputs)
  fresh.unshift([id,title,genre,description])
 }
 if(!fresh.length&&!changed)return
 const focus=document.activeElement?.closest?.('article')?.querySelector('a')?.href
 games.unshift(...fresh)
 games.sort((a,b)=>added.get(b[0]).localeCompare(added.get(a[0])))
 render()
 if(focus)Array.from(list.querySelectorAll('article a')).find(a=>a.href===focus)?.focus()
}

const paths={
 heart:'M20.5 5.5a5.5 5.5 0 0 0-8 .2L12 6.3l-.5-.6a5.5 5.5 0 1 0-8 7.5L12 21l8.5-7.8a5.5 5.5 0 0 0 0-7.7Z',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5',
 dice:'M3 6q0-3 3-3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3ZM7 7h.4M17 7h.4M7 17h.4M17 17h.4M12 12h.4',
 arrow:'M5 19 19 5M6 5h13v13'
}
const icon=name=>`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
document.querySelectorAll('i').forEach(i=>i.innerHTML=icon(i.dataset.icon))
const $=s=>document.querySelector(s), input=$('input'), list=$('#games')
const device=$('#device')
let pointerOnly=false
function setPointer(enabled){
 pointerOnly=enabled
 device.value=''
 render()
}
$('#pointer').onclick=()=>setPointer(!pointerOnly)
device.onchange=render
function cyclePointer(){
 if(!pointerOnly)return setPointer(true)
 if(device.selectedIndex===device.options.length-1)return setPointer(false)
 device.selectedIndex++
 render()
}
let localOnly=false
const sort=$('#sort')
sort.onchange=render
$('#local').onclick=()=>{localOnly=!localOnly;render()}
let xboxOnly=false, newOnly=false
let saved=new Set(), favorites=false, genre='All genres'
try{saved=new Set(JSON.parse(localStorage.latlas||'[]'))}catch{}
function render(){
 $('#browse').ariaPressed=String(!favorites)
 $('#favorites').ariaPressed=String(favorites)
 $('#genres').innerHTML=['All genres',...genres].map(g=>`<button aria-pressed="${genre===g}">${g}</button>`).join('')
 const visible=games.filter(([id,title,category,desc])=>
 (!pointerOnly||(inputs.has(id)&&(!device.value||inputs.get(id).includes(device.value))))&&
 (!localOnly||modes.has(id))&&(!favorites||saved.has(id))&&(genre==='All genres'||genre===category )&&(!xboxOnly||supported.has(id))&&(!newOnly||isNew(added.get(id)))&&
 [title,category,desc].join(' ').toLowerCase().includes(input.value.trim().toLowerCase()))
 if(sort.value==='high'||sort.value==='low'){
  const sign=sort.value==='high'?-1:1
  visible.sort(([a],[b])=>{
   const left=reviews.get(a),right=reviews.get(b)
   if(!left||!right)return Number(!!right)-Number(!!left)
   return sign*(left.score-right.score)
  })
 }
 device.hidden=!pointerOnly
 $('#pointer').ariaPressed=String(pointerOnly)
 $('#local').ariaPressed=String(localOnly)
 $('#xbox').ariaPressed=String(xboxOnly)
 $('#new').ariaPressed=String(newOnly)
 $('#count').textContent=visible.length+(visible.length===1?' game':' games')
 $('#clear').hidden=!(pointerOnly||localOnly||xboxOnly||newOnly||genre!=='All genres'||input.value)
 list.innerHTML=visible.map(([id,title,category,desc])=>{
 const date=added.get(id), pad=supported.has(id)
 return `<article>
 <a target="_blank" rel="noopener" href="${escapeHTML(links[id])}"><img loading="lazy" referrerpolicy="no-referrer" src="${escapeHTML(images.get(id))}" alt="${escapeHTML(title)} preview"><small>${isNew(date)?'<strong>New</strong>':''}${category}</small>
 <h2>${escapeHTML(title)}${icon('arrow')}</h2><p>${escapeHTML(desc)}</p>
 <div class="details">${rating(id)}${inputLabel(id)}${localLabel(id)}<div class="${pad?'supported':''}">${pad?'Xbox controller supported':'Controller gameplay not verified'}</div>
 <time datetime="${date}">Date added · ${displayDate.format(new Date(date))}</time></div></a>
 <button aria-label="Favorite ${escapeHTML(title)}" aria-pressed="${saved.has(id)}">${icon('heart')}</button></article>`
 }).join('')||
 `<div class="empty">${favorites&&!saved.size?'Tap a heart to save your favorite games here.':'No games match your filters.'}<button>Browse all games</button></div>`
 list.querySelectorAll('button').forEach((button,i)=>button.onclick=()=>{
 if(!visible.length)return reset(false)
 const id=visible[i][0]
 if(saved.has(id))saved.delete(id)
 else saved.add(id)
 try{localStorage.latlas=JSON.stringify([...saved])}catch{}
 if(favorites)render()
 else button.ariaPressed=String(saved.has(id))
 })
 const pool=visible
 if(!pool.length){$('#random').removeAttribute('href');$('#random').onclick=null;return}
 const shuffle=()=>$('#random').href=links[pool[Math.floor(Math.random()*pool.length)][0]]
 shuffle()
 $('#random').onclick=()=>setTimeout(shuffle,0)
}
$('#xbox').onclick=()=>{xboxOnly=!xboxOnly;render()}
$('#new').onclick=()=>{newOnly=!newOnly;render()}
$('#clear').onclick=()=>reset(favorites)
function reset(mode){favorites=mode;pointerOnly=false;device.value='';localOnly=false;xboxOnly=false;newOnly=false;genre='All genres';input.value='';render()}
$('#favorites').onclick=()=>reset(true)
$('#browse').onclick=()=>reset(false)
$('#genres').onclick=e=>{if(e.target.matches('button')){genre=e.target.textContent;render();$('#genres [aria-pressed=true]').focus()}}
input.oninput=render
render()
if(typeof window!=='undefined'){
 const feed='https://raw.githubusercontent.com/Ecolando09/Airplane-Game/codex/browse-games/homepage/browse/additions.json'
 const loaded=fetch(feed,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache'})
  .then(response=>response.ok?response.json():[]).then(addEntries)
  .catch(()=>console.warn('Daily additions unavailable. Showing the built-in games.'))
 const reviewFeed='https://raw.githubusercontent.com/Ecolando09/Airplane-Game/latlas-reviews/reviews.json'
 Promise.all([loaded,fetch(reviewFeed,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache'})
  .then(response=>response.ok?response.json():[])])
  .then(([,rows])=>applyReviews(rows))
  .catch(()=>console.warn('AI reviews unavailable. Showing initial ratings.'))
}
