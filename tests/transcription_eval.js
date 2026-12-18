// Full performances, no reference attack times given to the tracker.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {readWav}=require('./real_chords_eval');
const {api,recordings}=require('./transcription_samples');

// Mix seeded white noise at 15 dB SNR over each complete performance.
function addNoise(x,seed){
  let sum=0;
  for(const v of x)sum+=v*v;
  const gain=Math.sqrt(3*sum/x.length)*10**(-15/20);
  return x.map(v=>v+gain*(2*(seed=seed*16807%2147483647)/2147483647-1));
}

function evaluate(audio,annotations,players,tracks,noisy=false){
  const stats={};
  for(const {kind,x,sr,notes,contours} of recordings(audio,annotations,players,tracks)){
    const s=stats[kind]??={files:0,seconds:0,reference:0,predicted:0,onsets:0,offsets:0,
      overlap:0,overlapMatched:0,onsetError:0,offsetError:0,points:0,within50:0,moving:0,movingWithin50:0};
    const events=[],tracker=api.guitarTranscriber(sr,n=>events.push(n));
    tracker.push(noisy?addNoise(x,(kind==='solo'?7100:8100)+s.files):x);
    tracker.flush();
    s.files++;
    s.seconds+=x.length/sr;
    s.reference+=notes.length;
    s.predicted+=events.length;
    // One-to-one nearest onset within 50 ms and half a semitone.
    for(const n of notes){
      // Reference-only subset. Another distinct pitch must sound alongside
      // this one 50 ms after its onset. Keep the global matching unchanged.
      const t0=n.start+.05;
      const overlap=n.end>t0&&notes.some(o=>o.start<=t0&&o.end>t0&&Math.round(o.midi)!==Math.round(n.midi));
      if(overlap)s.overlap++;
      const found=events.filter(e=>!e.used&&Math.abs(e.start-n.start)<=.05&&Math.abs(e.midi-n.midi)<=.5)
        .sort((a,b)=>Math.abs(a.start-n.start)-Math.abs(b.start-n.start))[0];
      if(!found)continue;
      found.used=true;
      if(overlap)s.overlapMatched++;
      s.onsets++;
      s.onsetError+=Math.abs(found.start-n.start);
      s.offsetError+=Math.abs(found.end-n.end);
      if(Math.abs(found.end-n.end)<=Math.max(.05,(n.end-n.start)*.2))s.offsets++;
      const {time,value}=contours[n.string];
      let i=0;
      for(const [t,m] of found.points){
        if(t<n.start||t>=n.end)continue;
        while(i<time.length&&time[i]<t-.003)i++;
        if(!(time[i]<=t+.003&&value[i].voiced&&value[i].frequency>0))continue;
        const truth=69+12*Math.log2(value[i].frequency/440);
        const close=Math.abs(m-truth)<=.5;
        s.points++;
        s.within50+=close;
        if(Math.abs(truth-n.midi)>.5){s.moving++;s.movingWithin50+=close;}
      }
    }
  }
  for(const [kind,s] of Object.entries(stats)){
    s.onsetF1=2*s.onsets/(s.reference+s.predicted);
    s.offsetF1=2*s.offsets/(s.reference+s.predicted);
    s.onsetMs=s.onsetError*1000/s.onsets;
    s.offsetMs=s.offsetError*1000/s.onsets;
    console.log(kind,s);
  }
  return stats;
}
// IDMT-SMT-Guitar dataset2 supplies bend event labels, not bend depth.
function bends(audio,annotations){
  let detected=0,count=0;
  for(const guitar of ['AR','FS','LP']){
    const name=guitar+'_G_V_bending';
    const {x,sr}=readWav(path.join(audio,name+'.wav'));
    const xml=fs.readFileSync(path.join(annotations,name+'.xml'),'utf8');
    const events=[],tracker=api.guitarTranscriber(sr,n=>events.push(n));
    tracker.push(x);
    tracker.flush();
    count+=events.length;
    for(const event of xml.split('<event>').slice(1)){
      const tag=k=>event.split('<'+k+'>')[1].split('</'+k+'>')[0];
      assert.equal(tag('expressionStyle'),'BE');
      const start=+tag('onsetSec'),end=+tag('offsetSec');
      const found=events.find(e=>e.midi===+tag('pitch')&&Math.abs(e.start-start)<.10&&
        Math.abs(e.end-end)<.10&&e.bend>=50);
      if(found)detected++;
      console.log(name,start,found?.bend,'cents');
    }
  }
  console.log({detected,count});
  assert.equal(detected,9);
  assert.ok(count<=12);
}
if(require.main===module){
  const [audio,jams,mode]=process.argv.slice(2);
  if(mode==='bends')bends(audio,jams);
  else{
    const tracks=mode==='unseen'?require('./tab_samples').unseenTracks:undefined;
    const {solo,comp}=evaluate(audio,jams,mode==='dev'?['03']:['04','05'],tracks,mode==='noise');
    assert.ok(solo.onsetF1>.70&&solo.offsetF1>.45);
    assert.ok(comp.onsetF1>.35&&comp.offsetF1>.18);
    if(mode!=='dev'){
      // Phase 10 accompaniment counts for standard, additional and noisy takes.
      const [emitted,matched,overlapping,ends]={
        standard:[1841,1456,1360,873],unseen:[1648,1338,1263,721],noise:[1789,1445,1349,858]
      }[mode||'standard'];
      assert.ok(comp.overlapMatched>overlapping,'recover additional overlapping pitches');
      assert.ok(comp.onsetF1>2*matched/(comp.reference+emitted),'improve accompaniment onset F1');
      assert.ok(comp.offsetF1>=2*ends/(comp.reference+emitted),'preserve accompaniment offset F1');
      // Phase 9 counts on the two player 04 and 05 benchmarks.
      const baseline={
        standard:[[solo,945,834,737,571,32],[comp,2799,1783,1340,775,1248]],
        unseen:[[solo,949,860,746,595,42],[comp,2511,1584,1208,649,1138]],
        noise:[[solo,945,828,733,570,32],[comp,2799,1716,1333,764,1240]]
      }[mode||'standard'];
      for(const [s,expected,predicted,onsets,offsets,overlapMatched] of baseline){
        assert.equal(s.reference,expected);
        assert.ok(s.overlapMatched>=overlapMatched,'preserve simultaneous pitches');
        assert.ok(s.onsetF1>2*onsets/(expected+predicted),'improve pitch and onset F1');
        assert.ok(s.offsetF1>=2*offsets/(expected+predicted),'preserve onset and offset F1');
      }
    }
  }
}
module.exports={evaluate};
