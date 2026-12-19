const fs=require("fs"),assert=require("node:assert/strict"),test=require("node:test");
function load(file){
 const mod={};const js=require("esbuild").transformSync(fs.readFileSync("src/renderer/src/state/"+file+".ts","utf8"),{loader:"ts",format:"cjs"}).code;
 new Function("module","require",js)(mod,()=>({}));
 return mod.exports;
}
const {appReducer:apply,ARCHIVE_TTL}=load("appReducer"),{parseState}=load("persistence");
const repo={id:"p",path:"folder",conversationIds:["c"]};
const chat={id:"c",title:"test",repositoryId:"p",repositoryPath:"folder",messages:[{content:"original"}]};
const state={activeConversationId:"c",activeRepositoryId:"p",repositories:[repo],conversations:{c:chat}};
for(const type of ["CLOSE_CHAT","DELETE_CONVERSATION","DELETE_PROJECT"]){
 test(type+" stays archived after reopening",()=>{
 const removed=apply(state,{type,id:type==="DELETE_PROJECT"?"p":"c",next:null});
 const reopened=apply(parseState(JSON.stringify(removed)),{type:"OPEN_PROJECT",repository:{...repo,id:"new"}});
 assert.equal(reopened.activeConversationId,null);
 assert.equal(reopened.conversations.c,undefined);
 assert.deepEqual(reopened.repositories[0].conversationIds,[]);
 const restored=apply(reopened,{type:"RESTORE_CHAT",id:"c"});
 assert.deepEqual(restored.repositories[0].conversationIds,["c"]);
 assert.deepEqual(restored.conversations.c.messages,chat.messages);
 assert.equal(restored.archived.c,undefined);
 });
}
test("legacy closed chats and expiry",()=>{
 const old=parseState(JSON.stringify({...state,conversations:{c:{...chat,closed:true}}}));
 assert.equal(old.activeConversationId,null);
 assert.equal(ARCHIVE_TTL,1209600000);
 old.archived.c.archivedAt=Date.now()-ARCHIVE_TTL;
 assert.equal(apply(old,{type:"RESTORE_CHAT",id:"c"}),old);
 assert.equal(apply(old,{type:"PURGE_CHAT",id:"c"}).archived.c,undefined);
});
