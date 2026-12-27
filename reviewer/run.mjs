import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {catalog,catalogURL} from './core.mjs'
import {publish} from './publish.mjs'
import {session} from './session.mjs'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const settings=read('settings.json')
const [cmd,id]=process.argv.slice(2)
const root=path.resolve('runs')
fs.mkdirSync(root,{recursive:true})
const save=(name,obj)=>{
 fs.writeFileSync(name+'.tmp',JSON.stringify(obj,null,2)+'\n')
 fs.renameSync(name+'.tmp',name)
}
async function main(){
 for(const [name,min,max] of [['dailyLimit',1,51],['minutes',5,10],['retryDays',1,365],['callsPerGame',65,180]]){
  const n=settings[name]
  if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid '+name)
 }
 if(settings.callsPerGame<settings.minutes*12+2)throw Error('Allow at least 12 calls per minute plus 2')
 const response=await fetch(catalogURL,{signal:AbortSignal.timeout(20000)})
 if(!response.ok)throw Error('Cannot refresh game feed '+response.status)
 const games=catalog(read('base.json'),await response.json())
 const stateFile=path.join(root,'state.json')
 const state=fs.existsSync(stateFile)?read(stateFile):{}
 const status=g=>Object.hasOwn(state,g.id)&&state[g.id].url===g.url?state[g.id]:null
 const results=()=>games.map(g=>status(g)?.review).filter(Boolean)
 if(cmd==='list'){
  console.table(games.map(g=>({id:g.id,title:g.title,pad:g.xbox,score:status(g)?.review?.score??status(g)?.failure??'-'})))
  return
 }
 if(cmd==='publish')return publish(results())
 if(!['one','daily','batch'].includes(cmd))throw Error('Choose list, one, batch, daily or publish')
 const due=games.filter(g=>!settings.skip.includes(g.id)&&!status(g)?.review&&
  (!status(g)||Date.now()-status(g).at>=settings.retryDays*86400000))
 // Fresh attempts first, then retry failures. Never repeat completed reviews by default.
 due.sort((a,b)=>Number(!!status(a))-Number(!!status(b))||Number(b.xbox)-Number(a.xbox))
 const queue=cmd==='one'?games.filter(g=>g.id===id):due.slice(0,settings.dailyLimit)
 if(cmd==='one'&&!queue.length)throw Error('Unknown game ID. See list.')
 if(queue.length&&!process.env.OPENAI_API_KEY)throw Error('No API key. Use setup first.')
 console.log(new Date().toISOString(),games.length,'games,',due.length,'due,',queue.length,'selected.')
 for(const game of queue){
  const dir=path.join(root,game.id+'-'+Date.now())
  fs.mkdirSync(dir)
  console.log('Starting',game.title)
  try{
   const review=await session(game,settings,dir)
   save(dir+'/review.json',review)
   state[game.id]={at:Date.now(),url:game.url,review}
   console.log(review.score,review.note)
  }catch(err){
   const failure=String(err.message).split('\n')[0].slice(0,180)
   console.error('Unrated:',failure)
   save(dir+'/failure.json',{failure})
   if(/API error|fetch failed|browserType.launch|Chrome distribution|aborted due to timeout/.test(failure))throw err
   if(!status(game)?.review)state[game.id]={at:Date.now(),url:game.url,failure}
  }
  save(stateFile,state)
 }
 console.log(results().length,'local reviews saved in',root)
 if(fs.existsSync('auto-publish.flag')&&cmd!=='one')publish(results())
}
const lock=path.join(root,'lock')
try{
 if(fs.existsSync(lock)){
  let active=true
  try{process.kill(Number(fs.readFileSync(lock,'utf8')),0)}catch{active=false}
  if(active)throw Error('Another reviewer is running')
  fs.unlinkSync(lock)
 }
 fs.writeFileSync(lock,String(process.pid),{flag:'wx'})
 try{await main()}finally{fs.unlinkSync(lock)}
}catch(err){console.error(err.message);process.exitCode=1}
