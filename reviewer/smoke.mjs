import {chromium} from 'playwright-core'
import {act,installPad} from './input.mjs'
import assert from 'node:assert/strict'
const opts=process.platform==='win32'?{channel:'chrome'}:{executablePath:'/usr/bin/chromium'}
const browser=await chromium.launch({...opts,chromiumSandbox:true})
try{
 const page=await browser.newPage({viewport:{width:1152,height:648}})
 await page.evaluate(installPad)
 await page.setContent('<button style="width:100vw;height:100vh">Fixture</button>')
 await page.evaluate(()=>{
  window.actions=[]
  addEventListener('gamepadconnected',()=>actions.push(navigator.getGamepads()[0].buttons[7].pressed))
  addEventListener('keydown',e=>actions.push(e.key))
  addEventListener('click',()=>actions.push('click'))
 })
 await act(page,{kind:'pad',press:['RT'],axes:[1,0,0,0],ms:100})
 await act(page,{kind:'keys',press:['w'],ms:100})
 await act(page,{kind:'click',x:500,y:500,ms:100})
 assert.deepEqual(await page.evaluate(()=>[...actions,navigator.getGamepads()[0].buttons[7].pressed]),[true,'w','click',false])
 console.log('Chrome controller, keyboard and click smoke test passed.')
}finally{await browser.close()}
