import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {chromium} from 'playwright-core'
import jpeg from 'jpeg-js'
import {session} from './session.mjs'

test('replay through session, simulated input, vision request and evidence gates',async t=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'latlas-fixture-'))
 const start=Date.now()
 let calls=0,inputs=0,frames=0
 const images=[0,245].map(n=>jpeg.encode({width:48,height:48,data:Buffer.alloc(48*48*4,n)}).data)
 const frame={evaluate:async(_,args)=>{if(args[1].includes(7))inputs++}}
 const url='https://example.com/'
 const page={setDefaultTimeout(){},on(){},goto:async()=>({ok:()=>true}),url:()=>url,locator:()=>({count:()=>0}),
   screenshot:async()=>images[frames++%2],frames:()=>[frame],viewportSize:()=>({width:1152,height:648})}
 const context={addInitScript(){},newPage:()=>page,on(){},route(){}}
 t.mock.method(chromium,'launch',async opts=>{
  assert.equal(opts.env.OPENAI_API_KEY,undefined)
  return {newContext:()=>context,close(){}}
 })
 t.mock.method(globalThis,'fetch',async (endpoint,opts)=>{
  assert.equal(endpoint,'https://api.openai.com/v1/responses')
  const body=JSON.parse(opts.body)
  assert.equal(body.store,false)
  calls++
  const isFinal=body.text.format.schema.properties.confident
  const result=isFinal?{confident:true,note:'Test fixture only. This never goes to the feed.',fun:8,controls:8,replay:8,visuals:8,stability:8}:
    {phase:'play',kind:'pad',press:['RT'],axes:[0,0,0,0],ms:80,progress:true,observation:'Fixture advancement'}
  return {ok:true,json:async()=>({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(result)}]}]})}
 })
 try{
  const result=await session({url,id:'fixture',xbox:true},{model:'mock',minutes:5,callsPerGame:85},dir,
   {now:()=>start+frames*5100,sleep:async()=>{}})
  assert.equal(result.score,8)
  assert.equal(result.padInputs,59)
  assert.equal(inputs,59)
  assert.equal(calls,61)
  assert.equal(readFileSync(path.join(dir,'events.jsonl'),'utf8').trim().split('\n').length,60)
 }finally{rmSync(dir,{recursive:true,force:true})}
})
