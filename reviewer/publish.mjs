import {execFileSync} from 'node:child_process'
import {repo} from './core.mjs'
const branch='latlas-reviews'
function gh(path,body){
 const args=['api','repos/'+repo+'/'+path]
 if(body)args.push('--method','PUT','--input','-')
 return JSON.parse(execFileSync('gh',args,{input:body?JSON.stringify(body):undefined,encoding:'utf8',timeout:30000}))
}
export function publish(records){
 const previous=gh('contents/reviews.json?ref='+branch)
 const rows=JSON.parse(Buffer.from(previous.content,'base64').toString())
 const combined=new Map(rows.map(r=>[r.id,r]))
 for(const r of records){
  const {id,url,score,note,seconds,padInputs,reviewed}=r
  if(!combined.has(id)||combined.get(id).reviewed<=reviewed)
   combined.set(id,{id,url,score,note,seconds,padInputs,reviewed})
 }
 const content=Buffer.from(JSON.stringify([...combined.values()],null,2)+'\n').toString('base64')
 if(previous.content.replace(/\s/g,'')!==content){
  gh('contents/reviews.json',{message:'Update playtest reviews',branch,sha:previous.sha,content})
 }
 console.log('Published feed contains',combined.size,'reviews.')
}
