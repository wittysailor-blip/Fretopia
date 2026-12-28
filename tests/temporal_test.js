// node tests/temporal_test.js [JIM2012 Guitar_Only directory]
'use strict';
const assert=require('node:assert/strict');
const {lab,analyse,clips,sr}=require('./lab_eval');

function frame(midis){
  const peaks=new Float32Array(54),c=new Float32Array(12);
  for(const m of midis)peaks[m-35]=c[m%12]=1;
  return {m0:35,rms:.3,c,pe:c,peaks,act:peaks};
}
const d=frame([50,57,62,66]),dm=frame([50,57,62,65]),am=frame([45,52,57,60,64]);
const e=frame([40,47,52,56,59,64]),silence=frame([]);
const r=d.peaks.slice(3,50),fit={quality:.9,r,direct:r,late:r,partial:new Float32Array(47)};
const repeat=(v,n)=>Array(n).fill(v);
function decode(views){
  const rank=lab.ccName(views,fit,[],4).rank;
  return lab.ccTemporal(views,rank);
}
const flicker=[...repeat(d,8),dm,...repeat(d,8)];
assert.equal(lab.ccTemporal(flicker,lab.ccName(flicker,fit,[],4).rank,false)[8],'Dm');
assert.deepEqual(decode(flicker),repeat('D',17));
const change=[...repeat(d,8),...repeat(am,8)];
assert.deepEqual(decode(change),[...repeat('D',8),...repeat('Am',8)]);
assert.equal(lab.ccSegment(change,decode(change)),null,'tied runs');
for(const gap of [silence,{...d,mono:true}]){
  const split=[...repeat(d,5),gap,...repeat(d,5)];
  const path=decode(split);
  assert.equal(path[5],null);
  assert.equal(lab.ccSegment(split,path),null);
}
const gap=repeat(d,10).map((v,i)=>({...v,t:i*.023+(i>=5 ? .1:0)}));
assert.equal(lab.ccSegment(gap,decode(gap)),null,'capture gap');
assert.deepEqual(decode(repeat(silence,12)),repeat(null,12));
const tail=[...repeat(e,7),...repeat(d,11)];
assert.equal(lab.ccJudge(tail,null,fit,[],4).heard,null);
assert.equal(lab.ccRecognize(tail,null,fit,[]).heard,'D');
for(const target of [{chord:'D',shape:[-1,-1,0,2,3,2]},{chord:'Em',shape:[0,2,2,0,0,0]}]){
  const old=lab.ccJudge(tail,target,fit,[],4),current=lab.ccJudge(tail,target,fit,[]);
  assert.equal(current.heard,'D','independent of target');
  assert.equal(current.counts,old.counts);
  assert.deepEqual(current.verdict,old.verdict);
}
assert.equal(lab.ccRecognize(tail,null,fit,[],true),null,'no voice override from a partial span');
assert.equal(lab.ccRecognize(tail,null,{...fit,quality:.40},[])?.heard??null,null);
assert.equal(lab.ccRecognize(repeat(silence,12),null,fit,[]),null);
assert.equal(lab.ccRecognize(repeat(am,12),null,{...fit,r:am.peaks.slice(3,50),direct:am.peaks.slice(3,50),
  late:am.peaks.slice(3,50)},[])?.heard,'Am','new attack is independent');
console.log('Temporal fixtures passed');

// Assemble five real strums at 600 ms intervals. The final 120 ms of
// each clip fade over the next attack. Measure changes and repeats at
// known onsets, then test a noise-only attack after the last release.
function sequences(dir){
  const step=Math.round(.6*sr),fade=Math.round(.12*sr),lead=Math.round(.3*sr);
  const bank={quiet:{},noisy:{}};
  for(const {group,label,x,start} of clips(dir,'test')){
    const pool=bank[group][label]??=[];
    if(pool.length>=15)continue;
    const take=x.slice(start,start+step+fade);
    let peak=0;
    for(const v of take)peak=Math.max(peak,Math.abs(v));
    for(let i=0;i<take.length;i++)take[i]*=.35/peak*Math.min(1,(step+fade-i)/fade);
    pool.push(take);
  }
  const totals={4:{right:0,wrong:0,miss:0},5:{right:0,wrong:0,miss:0},9:{right:0,wrong:0,miss:0}};
  const frames={total:0,raw:0,smooth:0,rawChanges:0,smoothChanges:0};
  let seed=51050,noise=0;
  const rand=()=>2*(seed=seed*16807%2147483647)/2147483647-1;
  for(const room of Object.values(bank)){
    const names=Object.keys(room);
    for(let j=0;j<30;j++){
      const order=[0,1,1,4,7].map(i=>names[(j+i)%names.length]);
      const noiseStart=lead+6*step;
      const pcm=Float32Array.from({length:noiseStart+step},(_,i)=>rand()*(i>=noiseStart ? .20:.002));
      order.forEach((name,k)=>{
        const take=room[name].pop();
        for(let i=0;i<take.length;i++)pcm[lead+step*k+i]+=take[i];
      });
      order.forEach((label,k)=>{
        const {rd,before,evidence}=analyse(pcm,lead+step*k);
        const result=lab.ccRecognize(rd,null,evidence,before);
        for(const phase of [4,5,9]){
          const name=phase===9?result?.heard:result&&lab.ccJudge(rd,null,evidence,before,phase).heard;
          totals[phase][!name?'miss':name===label?'right':'wrong']++;
        }
        if(!result)return;
        const rank=lab.ccName(rd,evidence,before,4).rank;
        if(!rank.length)return;
        frames.total+=rd.length;
        for(const key of ['raw','smooth']){
          const path=lab.ccTemporal(rd,rank,key==='smooth');
          frames[key]+=path.filter(x=>x===label).length;
          frames[key+'Changes']+=path.filter((x,i)=>i&&path[i-1]!==x).length;
        }
      });
      const s=analyse(pcm,noiseStart);
      if(lab.ccRecognize(s.rd,null,s.evidence,s.before)?.heard)noise++;
    }
  }
  console.log({totals,frames,noise});
  assert.equal(noise,0);
  assert.ok(totals[5].right>=totals[4].right);
  assert.ok(totals[5].wrong<=totals[4].wrong);
  assert.ok(frames.smoothChanges<frames.rawChanges);
  assert.ok(frames.smooth>=frames.raw);
}
if(process.argv[2])sequences(process.argv[2]);
