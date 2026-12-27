import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import jpeg from 'jpeg-js'
import {catalog,evidence,validAction,review,changed,score,publicURL} from './core.mjs'
import {installPad,act} from './input.mjs'
import {runInNewContext} from 'node:vm'
const base=JSON.parse(readFileSync('base.json'))
const game=base[0]
test('catalog respects removals and duplicates',()=>{
 const row={id:'test',title:'Test',url:'https://example.com/',image:'https://example.com/i.jpg',added:'2026-01-01'}
 const games=catalog(base,[row,row,{removedUrl:game.url}])
 assert.equal(games.length,base.length)
 assert.equal(games.at(-1).id,'test')
 for(const url of ['file:///etc','http://example.com/','https://127.0.0.1','https://abc.local','https://x:y@google.com/'])
  assert.equal(publicURL(url),false)
})
test('controller maps sticks, triggers and releases inputs',async()=>{
 const ctx={navigator:{},Event,performance,window:{dispatchEvent(){}}}
 runInNewContext('('+installPad.toString()+')()',ctx)
 const seen=[]
 const frame={evaluate:async(_,args)=>{ctx.window.__latlasPad(...args);seen.push(ctx.navigator.getGamepads()[0])}}
 await act({frames:()=>[frame],viewportSize:()=>({})},{kind:'pad',axes:[1,0,0,0],press:['RT','X'],ms:80})
 assert.equal(seen[0].buttons[7].value,1)
 assert.equal(seen[0].buttons[2].pressed,true)
 assert.equal(seen[0].axes[0],1)
 assert.equal(seen[1].buttons[7].value,0)
 assert(!validAction({kind:'keys',press:['Control','l']}))
 assert(!validAction({kind:'click',x:1200,y:0}))
})
test('reject passive, short and low confidence sessions',()=>{
 const report={fun:9,controls:8,replay:7,visuals:9,stability:7,confident:true,note:'The turns are sharp and responsive.'}
 const steps=Array.from({length:61},()=>({previous:'pad',phase:'play',changed:true,progress:true,elapsed:5000}))
 assert.equal(evidence(steps).seconds,300)
 for(const patch of [{changed:false},{phase:'menu'},{previous:'none'},{progress:false},{elapsed:1500}])
  assert.throws(()=>review(game,steps.map(s=>({...s,...patch})),report))
 assert.throws(()=>review(game,steps,{...report,confident:false}))
 assert.throws(()=>score({...report,fun:11}))
 assert.equal(review(game,steps,report).score,8.3)
 const shot=n=>jpeg.encode({width:100,height:100,data:Buffer.alloc(40000,n)}).data
 assert(!changed(shot(0),shot(0)))
 assert(changed(shot(0),shot(200)))
})
