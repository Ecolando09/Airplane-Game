const links = ["", "https://thinair.hridya.tech", "https://sandwake.apps.grok.bot", "https://split82.itch.io/no-flat-ground", "https://breakyard.pushmatrix.com", "https://catsvsdogs.fun", "https://salmon.petergostev.chatgpt.site", "https://claude.ai/artifact/7oqt7kpFXbzUNrziLSJQ9C", "https://arcade.goldy.xyz/games/yum-cha-rumble", "https://sakura-touge.pages.dev/?v=2", "https://downhill-sf.pages.dev", "https://claude.ai/artifact/Ad1AgixsAzWAp4y6p6zkCA"]
links.rally='https://rallybenchbymatthewabides.xyz/'
links.dario='https://chetaslua.github.io/super-mario-realism/'
const games=[
 [9,'Sakura Touge','Racing','Drift through cherry blossoms on a Japanese mountain pass at golden hour.'],
 ['dario','Super Dario — The Crown Conduit','Action','Jump across a crumbling aqueduct, recover three stolen cores and take on Krag Ironjaw.'],
 [1,'Thin Air','Sports','Switch between skis and a speed wing to outrun an avalanche on a snowy mountain.'],
 [6,'Salmon Run','Arcade','Leap upstream as a salmon fillet and fight the current on your way home.'],
 [2,'Sand Wake','Action','Ride a giant sandworm, eat spice and leap onto rival worms to take control.'],
 [5,'Cats vs. Dogs','Action','Pick a side and team up in a colorful first-person battle for pet supremacy.'],
 ['rally','Trollvei 84','Racing','Race down a rain-slick forest road in a 1.5 km rally stage. Requires WebGPU.'],
 [10,'Downhill SF','Sports','Chain skateboard tricks down San Francisco’s steep streets and over cable cars.'],
 [8,'Yum Cha Rumble','Action','Duel a friend as a dumpling while dodging cleavers and chopsticks.'],
 [7,'Thirty Floors Up','Simulation','Launch a paper plane over Manhattan and ride the updrafts between skyscrapers.'],
 [3,'No Flat Ground','Sports','Race a mountain bike through narrow alleys and down flights of stone stairs.'],
 [4,'Breakyard VR','Simulation','Pilot a scrapyard mech and tear cars apart with your hands. Requires a Quest headset.'],
 [11,'Low Sun','Arcade','Carve down a winding coastal road on a longboard as the sun sets.']
]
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
let saved=new Set(), favorites=false, genre='All games'
try{saved=new Set(JSON.parse(localStorage.latlas||'[]'))}catch{}
function render(){
 $('#browse').ariaPressed=String(!favorites)
 $('#favorites').ariaPressed=String(favorites)
 $('#genres').innerHTML=['All games','Action','Racing','Sports','Arcade','Simulation'].map(g=>`<button aria-pressed="${genre===g}">${g}</button>`).join('')
 const visible=games.filter(([id,title,category,desc])=>
 (!favorites||saved.has(id))&&(genre==='All games'||genre===category)&&
 [title,category,desc].join(' ').toLowerCase().includes(input.value.trim().toLowerCase()))
 list.innerHTML=visible.map(([id,title,category,desc])=>`<article>
 <a target="_blank" rel="noopener" href="${links[id]}"><img src="/browse/${id}.jpg" alt="${title} gameplay"><small>${category}</small>
 <h2>${title}${icon('arrow')}</h2><p>${desc}</p></a>
 <button aria-label="Favorite ${title}" aria-pressed="${saved.has(id)}">${icon('heart')}</button></article>`).join('')||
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
 const pool=visible.length?visible:games
 const shuffle=()=>$('#random').href=links[pool[Math.floor(Math.random()*pool.length)][0]]
 shuffle()
 $('#random').onclick=()=>setTimeout(shuffle,0)
}
function reset(mode){favorites=mode;genre='All games';input.value='';render()}
$('#favorites').onclick=()=>reset(true)
$('#browse').onclick=()=>reset(false)
$('#genres').onclick=e=>{if(e.target.matches('button')){genre=e.target.textContent;render();$('#genres [aria-pressed=true]').focus()}}
input.oninput=render
render()
