import {buttons,validAction} from './core.mjs'
import {setTimeout as wait} from 'node:timers/promises'
// Inject into the disposable game context only. No Windows driver or global key events.
export function installPad(){
 let pad=null
 Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[pad,null,null,null]})
 window.__latlasPad=(axes,held)=>{
  const first=!pad
  pad={id:'Latlas simulated standard gamepad',index:0,mapping:'standard',connected:true,
   timestamp:performance.now(),axes,buttons:Array.from({length:17},(_,i)=>({
    value:Number(held.includes(i)),pressed:held.includes(i),touched:held.includes(i)}))}
  if(first)window.dispatchEvent(Object.assign(new Event('gamepadconnected'),{gamepad:pad}))
 }
}
export async function act(page,a,sleep=wait){
 if(!validAction(a))throw Error('Rejected input')
 const ms=Math.min(3500,Math.max(80,Number(a.ms)||250))
 const {width,height}=page.viewportSize()
 const xy=(x,y)=>[Math.round(x*(width-1)/1000),Math.round(y*(height-1)/1000)]
 if(a.kind==='none')return sleep(550)
 if(a.kind==='keys'){
  try{for(const k of a.press)await page.keyboard.down(k);await sleep(ms)}
  finally{for(const k of a.press)await page.keyboard.up(k)}
 }else if(a.kind==='pad'){
  const send=async(axes,held)=>{
   const frames=page.frames()
   await Promise.all(frames.map(f=>f.evaluate(([x,b])=>window.__latlasPad?.(x,b),[axes,held]).catch(()=>{})))
  }
  try{await send(a.axes,a.press.map(k=>buttons.indexOf(k)));await sleep(ms)}
  finally{await send([0,0,0,0],[])}
 }else{
  await page.mouse.move(...xy(a.x,a.y),{steps:5})
  if(a.kind==='move')return
  await page.mouse.down()
  try{if(a.kind==='drag')await page.mouse.move(...xy(a.x2,a.y2),{steps:14})
   else await sleep(ms)
  }finally{await page.mouse.up()}
 }
}
