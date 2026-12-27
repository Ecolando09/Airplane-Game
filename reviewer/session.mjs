import {chromium} from 'playwright-core'
import {appendFileSync,writeFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {publicURL,validAction,changed,evidence,review} from './core.mjs'
import {act,installPad} from './input.mjs'
import {decide,judge} from './vision.mjs'

export async function session(game,settings,dir,clock={now:Date.now,sleep:wait}){
 const browser=await chromium.launch({channel:'chrome',headless:false,chromiumSandbox:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(TOKEN|SECRET|PASSWORD|API_KEY)/i.test(k)))})
 const limit=(settings.minutes*2+4)*60000
 const timer=setTimeout(()=>browser.close().catch(()=>{}),limit)
 try{
  const context=await browser.newContext({viewport:{width:1152,height:648},acceptDownloads:false,
   permissions:[],serviceWorkers:'block'})
  if(game.xbox)await context.addInitScript(installPad)
  const page=await context.newPage()
  page.setDefaultTimeout(12000)
  context.on('page',p=>{if(p!==page)p.close().catch(()=>{})})
  page.on('dialog',d=>d.dismiss().catch(()=>{}))
  // Never allow model actions to take the tab outside the chosen game origin.
  const origin=new URL(game.url).origin
  await context.route('**/*',route=>{
   const r=route.request(),url=r.url()
   if(!publicURL(url))return route.abort()
   if(r.isNavigationRequest()&&r.frame()===page.mainFrame()&&new URL(url).origin!==origin)return route.abort()
   return route.continue()
  })
  const res=await page.goto(game.url,{waitUntil:'domcontentloaded',timeout:60000})
  if(!res?.ok())throw Error('Game unavailable '+res?.status())
  const start=clock.now(),steps=[],images=[]
  let before,last=start,previous='none',idle=0,attempt=0
  while(clock.now()-start<limit && steps.length<settings.callsPerGame-1){
   if(new URL(page.url()).origin!==origin)throw Error('Navigation left game')
   if(await page.locator('input[type=password]:visible').count())throw Error('Sign-in screen')
   await clock.sleep(Math.max(550,5000-(clock.now()-last)))
   const shot=await page.screenshot({type:'jpeg',quality:76,timeout:15000})
   const now=clock.now()
   const a=await decide(settings.model,{...game},steps,shot)
   if(a.phase==='blocked')throw Error('Blocked: '+String(a.observation).slice(0,180))
   if(!game.xbox&&a.kind==='pad')a.kind='none'
   const step={tokens:a.tokens,phase:a.phase,observation:String(a.observation).slice(0,180),progress:a.progress===true,
    elapsed:now-last,previous,changed:!!before&&changed(before,shot)}
   const action=validAction(a)?a:{kind:'none'}
   step.next={kind:action.kind,press:action.press,axes:action.axes,x:action.x,y:action.y,ms:action.ms}
   if(step.phase==='play'&&step.progress&&step.changed&&previous!=='none'){
    idle=0
    if(attempt++%4===0){
     writeFileSync(dir+'/frame-'+steps.length+'.jpg',shot)
     images.push(shot)
    }
   }else idle++
   steps.push(step)
   appendFileSync(dir+'/events.jsonl',JSON.stringify(step)+'\n')
   const e=evidence(steps)
   console.log(game.id,steps.length,step.phase,e.seconds+'s',step.observation)
   if(e.seconds>=settings.minutes*60&&e.responses>=6)break
   if(idle>=14&&now-start>90000)throw Error('No clear progress. See events.jsonl')
   await act(page,action,clock.sleep)
   previous=action.kind
   before=shot
   last=now
  }
  const e=evidence(steps)
  if(e.seconds<settings.minutes*60||e.responses<6||images.length<2)throw Error('Not enough play evidence')
  await browser.close()
  const report=await judge(settings.model,game,steps,[images[0],images[Math.floor(images.length/2)],images.at(-1)])
  writeFileSync(dir+'/assessment.json',JSON.stringify(report,null,2))
  return review(game,steps,report)
 }finally{clearTimeout(timer);await browser.close()}
}
