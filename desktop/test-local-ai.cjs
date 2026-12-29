'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {LocalAI,portOf}=require('./local-ai.cjs');
(async()=>{
  let mode='normal',last;
  const server=http.createServer(async(req,res)=>{
    if(mode==='redirect'){res.writeHead(302,{Location:'https://example.invalid'});return res.end();}
    if(mode==='slow')return;
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-llm'},{id:'test-llm'}]}));
    if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
    let body='';for await(const chunk of req)body+=chunk;
    last=JSON.parse(body);
    res.end(mode==='bad'?'broken':JSON.stringify({choices:[{message:{content:'Bonjour Philippe !'},finish_reason:'stop'}]}));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port,ai=new LocalAI({timeout:150});
  const args={port,model:'test-llm',speaker:'nova',prompt:'Bonjour',tokens:64,context:{turn:42,residents:2,secret:'private'}};
  try{
    assert.throws(()=>portOf('http://evil.example'));assert.throws(()=>portOf(80));
    assert.deepEqual(await ai.models({port}),{models:['test-llm']});
    assert.equal((await ai.chat(args)).reply,'Bonjour Philippe !');
    assert.equal(last.max_tokens,64);assert.equal(last.stream,false);
    assert.match(last.messages[0].content,/Nova/);assert.match(last.messages[0].content,/"turn":42/);assert.doesNotMatch(last.messages[0].content,/secret|private/);
    mode='redirect';await assert.rejects(ai.models({port}),/HTTP 302/);
    mode='bad';await assert.rejects(ai.chat(args),/JSON/);
    mode='slow';const pending=ai.chat(args);await assert.rejects(ai.chat(args),/déjà/);ai.cancel();await assert.rejects(pending,/annulée/);
    await assert.rejects(ai.chat(args),/Délai/);
    mode='normal';assert.equal((await ai.chat({...args,speaker:'gizmo'})).reply,'Bonjour Philippe !');assert.match(last.messages[0].content,/Gizmo/);
    console.log('IA locale : catalogue, dialogue, contexte limité, refus redirection, annulation et délai validés');
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
