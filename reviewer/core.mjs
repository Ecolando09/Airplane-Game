import jpeg from 'jpeg-js'
import {isIP} from 'node:net'

export const repo='Ecolando09/Airplane-Game'
export const catalogURL='https://raw.githubusercontent.com/'+repo+'/codex/browse-games/homepage/browse/additions.json'
export function publicURL(raw){
 try{
  const u=new URL(raw)
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
    /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)&&!isIP(u.hostname)&&
    !/\.(localhost|local|internal|lan|home|arpa)$/i.test(u.hostname)
 }catch{return false}
}
export function catalog(base,rows){
 const removed=new Set(rows.map(r=>r?.removedUrl))
 const all=new Map(),urls=new Set()
 for(const row of [...base,...rows]){
  if(!row||removed.has(row.url)||!publicURL(row.url)||!(/^[a-z0-9-]{1,66}$/.test(row.id))||
    typeof row.title!=='string'||urls.has(row.url)||all.has(row.id))continue
  if(!base.includes(row)&&(!row.added||Date.parse(row.added)>Date.now()||!publicURL(row.image)))continue
  urls.add(row.url)
  all.set(row.id,{id:row.id,title:row.title,url:row.url,xbox:row.xbox===true})
 }
 return [...all.values()]
}
export function changed(a,b){
 const A=jpeg.decode(a,{useTArray:true}),B=jpeg.decode(b,{useTArray:true})
 if(A.width!==B.width||A.height!==B.height)return false
 let n=0,total=0
 for(let y=4;y<A.height;y+=8)for(let x=4;x<A.width;x+=8){
  const i=4*(y*A.width+x)
  if([0,1,2].some(j=>Math.abs(A.data[i+j]-B.data[i+j])>24))n++
  total++
 }
 return n/total>.008
}
export const actions=['none','click','drag','move','keys','pad']
export const keys='w a s d e f g r q c z x b j k l p Space ArrowUp ArrowDown ArrowLeft ArrowRight Enter Escape Shift 1 2 3 4'.split(' ')
export const buttons='A B X Y LB RB LT RT View Menu LS RS Up Down Left Right'.split(' ')
export function validAction(a){
 const coord=k=>Number.isInteger(a[k])&&a[k]>=0&&a[k]<=1000
 if(!actions.includes(a.kind))return false
 if(['click','drag','move'].includes(a.kind))
  return coord('x')&&coord('y')&&(a.kind!=='drag'||(coord('x2')&&coord('y2')))
 if(a.kind==='keys'||a.kind==='pad'){
  const allow=a.kind==='pad'?buttons:keys
  if(!Array.isArray(a.press)||a.press.length>4||!a.press.every(k=>allow.includes(k)))return false
  if(a.kind==='keys')return a.press.length>0
  return Array.isArray(a.axes)&&a.axes.length===4&&a.axes.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)&&
   (a.axes.some(Boolean)||a.press.length>0)
 }
 return true
}
export const metrics={fun:35,controls:20,replay:15,visuals:15,stability:10}
export function score(values){
 if(!Object.keys(metrics).every(k=>Number.isFinite(values?.[k])&&values[k]>=0&&values[k]<=10))throw Error('Invalid ratings')
 return Math.round(Object.entries(metrics).reduce((sum,[k,v])=>sum+values[k]*v,0)*10/95)/10
}
export function evidence(steps){
 // Credit only intervals bounded by gameplay frames, following actual inputs.
 const active=steps.filter((s,i)=>s.phase==='play'&&steps[i-1]?.phase==='play'&&s.previous!=='none'&&s.changed)
 return {seconds:Math.floor(active.reduce((n,s)=>n+Math.min(10000,s.elapsed),0)/1000),
  responses:active.filter(s=>s.progress).length,
  pad:active.filter(s=>s.previous==='pad'&&s.progress).length}
}
export function review(game,steps,result){
 const e=evidence(steps)
 if(e.seconds<300||e.responses<6||result?.confident!==true||typeof result.note!=='string'||
   result.note.trim().length<20||result.note.length>220||/https?:|@|[<>]/i.test(result.note))throw Error('Insufficient evidence or invalid review')
 return {id:game.id,url:game.url,score:score(result),note:result.note.trim(),seconds:e.seconds,
  padInputs:e.pad,reviewed:new Date().toISOString().slice(0,10)}
}
