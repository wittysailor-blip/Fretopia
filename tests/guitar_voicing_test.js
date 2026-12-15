// Exact sounding pitches, alternatives and worker parity. No codecs required.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync(path.resolve(__dirname,'../src',n+'.js'),'utf8');
const app=new Function('Ear','CHORD_SHAPES',read('engine')+read('voicing')+read('hear')+
  'return {Hear,guitarShape,guitarSet,guitarChordPlans,guitarEvents,guitarDecision};');
const ear={},shape=[0,2,2,1,0,0];
const {Hear:h,guitarShape:compile,guitarSet:set,guitarChordPlans:plans,guitarEvents:events,guitarDecision:judge}=app(ear,{E:shape});
const em=[0,2,2,0,0,0],am=[-1,0,2,2,1,0];
const e=compile(shape),a=compile(am),minor=compile(em);
const evidence=notes=>{
  const r=new Float32Array(47);
  for(const m of notes)r[m-38]=1;
  return {r,quality:.96};
};
const grade=(ms,p)=>judge(evidence(ms),[p]);
assert.deepEqual(e.notes,[40,47,52,56,59,64]);
assert.deepEqual(compile(shape,[38,45,50,55,59,64],1).notes,[39,48,53,57,60,65]);
assert.equal(compile([0,1]),null);
assert.equal(compile([0,2,2,1,0,24],undefined,2),null);
assert.equal(compile([0,2,2,1,0,21]),null);
assert.equal(compile([-1,-1,-1,-1,-1,-1]),null);
assert.equal(grade([64],set([40])).reason,'OCTAVE');
assert.equal(grade([59],set([59,64])).reason,'SINGLE');
assert.equal(grade([59,64],set([55,59,64])).reason,'MISSING');
assert.equal(grade([40,...a.notes],a).reason,'EXTRA');
assert.equal(grade([...e.notes,71],e).reason,'EXTRA');
assert.equal(grade(minor.notes,e).status,'RETRY');
assert.equal(grade([40,47,52,59,64],e).reason,'MISSING');
assert.equal(grade([40,47,52,56],e).status,'PASS');
assert.equal(grade([40,47,52,56],set(e.notes)).reason,'MISSING');
assert.equal(grade([40,47,56],e).reason,'MISSING');
assert.equal(judge({quality:.54,r:evidence(a.notes).r},[a]).reason,'UNCLEAR');
assert.equal(judge({error:'SOLVER'},[e]).status,'UNSCORABLE');
assert.equal(judge(null,[]).reason,'TARGET');
const shared=compile([5,0,2,null,-1,0]);
assert.deepEqual(grade([45,52,64],shared).hints,['SHARED_PITCH','SHARED_PITCH','SUPPORTED','OMIT','MUTE','SUPPORTED']);
const choices=plans({chord:'E',alternatives:[em,em,shape]});
assert.equal(choices.length,2);
assert.deepEqual(judge(evidence(minor.notes),choices).notes,minor.notes);
assert.equal(judge(evidence([40,47,52,56,59]),[e,compile([0,2,2,1,0,12])]).reason,'AMBIGUOUS');
assert.equal(judge(evidence(e.notes),[e,e]).status,'PASS');
assert.deepEqual(plans({chord:'E',alternatives:[[0]]}),[]);
assert.deepEqual(plans({chord:'E',midis:[41,52,56]}),[]);
const tab=(s,f,midi,start=0)=>({s,f,midi,start,beats:1});
const grouped=events([tab(5,0,64,1),tab(4,0,59),tab(5,0,64)],'tab',120);
assert.equal(grouped.length,2);
assert.equal(grouped[0].plans[0].mode,'EXACT');
assert.deepEqual(grouped[0].plans[0].notes,[59,64]);
assert.equal(events(grouped,'tab',120)[0].cues.length,2);
assert.deepEqual(events([tab(4,0,59),tab(4,1,60)],'tab',120)[0].plans,[]);
assert.deepEqual(events([tab(5,0,65)],'tab',120)[0].plans,[]);
assert.deepEqual(events([tab(5,0,64)],'tab',0)[0].plans,[]);
assert.deepEqual(events([tab(4,5,64),tab(5,0,64)],'tab',120)[0].plans[0].notes,[64]);

// A lower string's overtone and an independently ringing octave can have
// very similar fitted fundamentals. Do not change the cached NNLS vector.
const ghost=evidence(e.notes),j=71-38;
ghost.r[j]=.56;ghost.late=ghost.r.slice();ghost.direct=ghost.r.slice();ghost.partial=new Float32Array(47);
assert.equal(judge(ghost,[e]).status,'PASS');
assert.ok(ghost.r[j]>.55);
ghost.r[j]=.04;ghost.late[j]=.10;ghost.partial[j]=.75;
assert.deepEqual(judge(ghost,[e]).extra,[71]);

// Execute the actual generated worker and compare it with the inline engine.
const replies=[],send=new Function('postMessage','let onmessage;'+h.glue()+'return onmessage;')(m=>replies.push(m));
for(const sr of [44100,48000]){
  const gen=sr,epoch=sr+1,id=2;
  send({data:{t:'start',sr,gen,profile:'guitar'}});
  const audio=Float32Array.from({length:Math.ceil(sr*.17)},(_,k)=>
    .04*Math.sin(2*Math.PI*246.94*k/sr)+.04*Math.sin(2*Math.PI*329.63*k/sr));
  const msg={t:'voicing',gen,sr,id,epoch,audio,room:new Float32Array(Math.ceil(.52*sr))};
  send({data:{...msg,gen:gen-1}});
  assert.equal(replies.length,0);
  send({data:msg});
  const reply=replies.pop(),attack={id};
  assert.deepEqual(reply.fit,h.fitInline(msg));
  assert.equal(judge(reply.fit,[set([59,64])]).status,'PASS');
  h.ok=true;h.gen=gen;ear.attacks={epoch,list:[attack]};
  for(const stale of [{gen:gen-1},{epoch:epoch-1},{id:id+1}])h.onView({...reply,...stale});
  assert.equal(attack.fit,undefined);
  h.onView(reply);
  assert.equal(attack.fit,reply.fit);
}
console.log('Guitar voicings, grouped tabs, alternative shapes, worker parity and stale replies passed');
