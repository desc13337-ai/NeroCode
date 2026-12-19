import { test } from "node:test";
import assert from "node:assert/strict";
import {executeTurn} from "../src/main/executeTurn.ts";

const settings={autoContinue:true,strictPlan:true,quietAgent:true};
test("hidden retries have a hard limit", async()=>{
  const delays=[],events=[],inputs=[];
  await executeTurn(settings,"r",new AbortController().signal,(...args)=>events.push(args),async(send,input)=>{
    inputs.push(input);
    send("agent:error","r","offline");
  },async ms=>delays.push(ms));
  assert.deepEqual(delays,[3000,5000]);
  assert.equal(inputs.length,4);
  assert.ok(inputs.slice(1).every(s=>s.startsWith("Continue.")));
  assert.deepEqual(events,[["agent:error","r","offline"]]);
});
test("stop during backoff cancels continuation",async()=>{
  const controller=new AbortController();
  let attempts=0;
  await executeTurn(settings,"r",controller.signal,()=>assert.fail(),async()=>{
    attempts++;
    throw Error("offline");
  },async()=>controller.abort());
  assert.equal(attempts,2);
});
test("unfinished plan is checked once and progress is muted",async()=>{
  let attempts=0;
  const events=[];
  await executeTurn(settings,"r",new AbortController().signal,c=>events.push(c),async send=>{
    attempts++;
    send("agent:tool","r",{name:"report_progress"});
    send("agent:tool","r",{name:"update_plan",status:"done",input:{tasks:[{id:"1",label:"test",status:"in_progress"}]}});
    send("agent:done","r");
  });
  assert.equal(attempts,2);
  assert.equal(events.filter(c=>c==="agent:done").length,1);
  assert.equal(events.filter(c=>c==="agent:tool").length,3);
});
test("quiet mode withholds all text until the last successful response",async()=>{
 const events=[];
 let count=0;
 await executeTurn(settings,"r",new AbortController().signal,(...args)=>events.push(args),async send=>{
   send("agent:reasoning","r","reasoning");
   send("agent:chunk","r","checking files");
   send("agent:tool","r",{name:"read_file",status:"running",input:{}});
   send("agent:tool","r",{name:"read_file",status:"done",input:{}});
   send("agent:chunk","r","fixed files");
   if(++count===1){send("agent:error","r","offline");return}
   send("agent:chunk","r","[[NERO_");
   send("agent:chunk","r","FINAL]]\nComplete");
   assert.ok(events.every(([channel])=>channel==="agent:tool"));
   send("agent:done","r");
 });
 assert.deepEqual(events.filter(([channel])=>channel!=="agent:tool"),[["agent:chunk","r","Complete"],["agent:done","r"]]);
});
test("unmarked final answer survives and quiet mode can be disabled",async()=>{
 for(const quietAgent of [true,false]){
  const chunks=[];
  await executeTurn({...settings,quietAgent},"r",new AbortController().signal,(channel,id,value)=>{if(channel==="agent:chunk")chunks.push(value)},async send=>{
    send("agent:chunk","r","working");
    send("agent:tool","r",{name:"read_file",status:"running",input:{}});
    send("agent:chunk","r","result");
    send("agent:done","r");
  });
  assert.deepEqual(chunks,quietAgent?["result"]:["working","result"]);
 }
});
