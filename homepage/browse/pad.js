// Spatial navigation uses the rendered column count so it also works on TV zoom.
function selectCard(index){
 const cards=list.querySelectorAll('article a')
 const card=cards[Math.max(0,Math.min(index,cards.length-1))]
 document.body.classList.add('pad')
 if(!card){list.querySelector('button')?.focus();return}
 card.focus({preventScroll:true})
 card.parentElement.scrollIntoView({block:'nearest',inline:'nearest'})
}
function action(key){
 const cards=[...list.querySelectorAll('article a')]
 const i=cards.indexOf(document.activeElement)
 const cols=getComputedStyle(list).gridTemplateColumns.split(' ').length
 const category=[...$('#genres').children]
 if(key==='Y'||key==='B'){
  reset(key==='Y'&&!favorites)
  window.scrollTo(0,0)
  return selectCard(0)
 }
 if(key==='View'||key==='LS'||key==='RS'){
  if(key==='View')cyclePointer()
  else if(key==='LS')$('#local').click()
  else{
   sort.selectedIndex=(sort.selectedIndex+1)%sort.options.length
   render()
  }
  window.scrollTo(0,0)
  return selectCard(0)
 }
 if(key==='LT'||key==='RT'){
  $(key==='LT'?'#xbox':'#new').click()
  window.scrollTo(0,0)
  return selectCard(0)
 }
 if(key==='LB'||key==='RB'){
  const current=category.findIndex(b=>b.ariaPressed==='true')
  category[(current+(key==='LB'?-1:1)+category.length)%category.length].click()
  window.scrollTo(0,0)
  return selectCard(0)
 }
 if(!cards.length){if(key==='A')reset(false);return selectCard(0)}
 if(i<0)return selectCard(0)
 if(key==='A'){
  // Gamepad events cannot reliably open a popup. Keep browser Back available.
  location.assign(cards[i].href)
  return
 }
 if(key==='X'){
  cards[i].parentElement.querySelector('button').click()
  return selectCard(i)
 }
 const delta={left:-1,right:1,up:-cols,down:cols}[key]
 if(key==='up'&&i<cols||key==='down'&&i>=Math.floor((cards.length-1)/cols)*cols)return
 selectCard(i+delta)
}
document.addEventListener('keydown',e=>{
 if(e.target===input||e.target===sort||e.target===device||e.ctrlKey||e.metaKey||e.altKey)return
 const key={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',Escape:'B',x:'X',y:'Y','[':'LB',']':'RB'}[e.key]
 if(key){e.preventDefault();action(key)}
})
document.addEventListener('pointerdown',()=>document.body.classList.remove('pad'))
let previous='',repeatAt=0,connected=false
function poll(time){
 requestAnimationFrame(poll)
 if(document.hidden||!document.hasFocus())return
 const pad=Array.from(navigator.getGamepads()).find(p=>p&&p.mapping==='standard')
 if(!pad){previous='';connected=false;return}
 const down=n=>pad.buttons[n]?.pressed
 const [x,y]=pad.axes
 const button=['A','B','X','Y','LB','RB','LT','RT','View',null,'LS','RS'].find((key,i)=>key&&down(i))
 const direction=down(12)?'up':down(13)?'down':down(14)?'left':down(15)?'right':
  Math.max(Math.abs(x),Math.abs(y))<.55?'':Math.abs(x)>Math.abs(y)?(x>0?'right':'left'):(y>0?'down':'up')
 const key=button||direction
 if(!connected){
  connected=true
  previous=key
  repeatAt=time+420
  return selectCard(0)
 }
 if(key&&(previous!==key||(!button&&time>=repeatAt))){
  repeatAt=time+(previous===key?165:420)
  action(key)
 }
 previous=key
}
if(navigator.getGamepads){
 try{navigator.getGamepads();requestAnimationFrame(poll)}catch{/* Gamepad access restricted by host. */}
}
