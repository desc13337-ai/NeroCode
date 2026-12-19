const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const esbuild=require("esbuild");
function load(file,dependencies={}){
 const mod={};
 const js=esbuild.transformSync(fs.readFileSync("src/main/"+file+".ts","utf8"),{format:"cjs",loader:"ts"}).code;
 new Function("require","module",js)(key=>key.startsWith("node:")?require(key):dependencies[key]??{},mod);
 return mod.exports;
}
const {registerAgent}=load("agent",{
 "./thinkingRouter":load("thinkingRouter"),
 "./modelProbe":load("modelProbe"),
 "./settings":{getGeneralSettings:()=>({})},
 "./vision":{providerModelHasVision:()=>false},
 "./agentTools":{TOOL_DEFS:[]},
 "./providers":{getActiveProvider:async (_,target)=>({
   config:{api:"openai",id:target.providerId,baseUrl:"https://example.invalid/v1"},model:target.modelId,apiKey:"dummy-key"
 })}
});
let probe;
registerAgent({on(){},handle(name,fn){if(name==="providers:probe")probe=fn}});
const packet=value=>"data: "+JSON.stringify(value)+"\n\n";
const delta=content=>packet({choices:[{delta:{content}}]});
const done="data: [DONE]\n\n";
for(const [name,reply,expected] of [
 ["split success",s=>delta(s.slice(0,3))+delta(s.slice(3))+done,null],
 ["error after token",s=>delta(s)+packet({error:{message:"quota exceeded"}})+done,/quota exceeded/],
 ["truncated",s=>delta(s),/прерван/],
 ["empty",()=>done,/текст/],
 ["error in content",()=>delta("upstream error")+done,/контрольной/],
 ["error in JSON",()=>JSON.stringify({error:{message:"no access"}}),/no access/],
 ["bad credentials",()=>new Response(JSON.stringify({error:{message:"invalid dummy-key"}}),{status:401}),/401.*invalid/]
]){
 test(name,async t=>{
  t.mock.method(global,"fetch",async (url,options)=>{
   assert.equal(url,"https://example.invalid/v1/chat/completions");
   const body=JSON.parse(options.body);
   assert.equal(body.model,"selected");
   const value=reply(body.messages.at(-1).content.match(/OK[a-f0-9]{8}/)[0]);
   return value instanceof Response?value:new Response(value);
  });
  const result=await probe(null,"provider","selected");
  if(expected)assert.match(result.error,expected);
  else assert.ok(result.ms>=0,JSON.stringify(result));
  assert.ok(!JSON.stringify(result).includes("dummy-key"));
 });
}
test("retire bundled Hy3 on fresh and existing profiles, preserving custom models",async()=>{
 const bundled={id:"opencode-free-default",models:[{id:"hy3-free"}]};
 const custom={id:"mine",models:[{id:"test",label:"test"},{id:"second",label:"second"}]};
 for(const prev of [undefined,{providers:[bundled,custom],activeId:bundled.id,activeModel:"hy3-free"}]){
   let state;
   class Store{
     constructor({defaults}){state=prev??defaults.providers}
     get(){return state}
     set(k,v){state=v}
   }
   const api=load("providers",{"electron-store":Store,"../shared/contextUsage.ts":{contextWindowForModel:()=>1000}});
   assert.equal(state.providers.length,prev?1:0);
   assert.equal(state.activeId,prev?"mine":null);
   if(prev){
    assert.equal((await api.getActiveProvider(undefined,{providerId:"mine",modelId:"second"})).model,"second");
    assert.equal(state.activeModel,"test");
    assert.equal(await api.getActiveProvider(undefined,{providerId:"mine",modelId:"missing"}),null);
   }
 }
});
