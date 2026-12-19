// Full performances, no reference attack times given to the tracker.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {readWav}=require('./real_chords_eval');
const {api,recordings,reserve,novel}=require('./transcription_samples');

const {trainTracks,unseenTracks}=require('./tab_samples');

// Mix seeded white noise at 15 dB SNR over each complete performance.
function addNoise(x,seed){
  let sum=0;
  for(const v of x)sum+=v*v;
  const gain=Math.sqrt(3*sum/x.length)*10**(-15/20);
  return x.map(v=>v+gain*(2*(seed=seed*16807%2147483647)/2147483647-1));
}

function evaluate(audio,annotations,players,tracks,noisy=false,kinds,review,quietDir,bySong){
  const stats={};
  for(const {name,kind,x,sr,notes,contours} of recordings(audio,annotations,players,tracks,kinds)){
    const s=stats[kind]??={files:0,seconds:0,reference:0,predicted:0,onsets:0,offsets:0,
      overlap:0,overlapMatched:0,onsetError:0,offsetError:0,points:0,within50:0,moving:0,movingWithin50:0};
    const before=bySong?{...s}:null;
    // The pickup channel labels are used only for scoring. The tracker
    // gets the same microphone signal in both quiet and ordinary tests.
    const quiet=new Set();
    if(quietDir&&kind==='comp'){
      const labels=JSON.parse(fs.readFileSync(path.join(quietDir,name+'.json'),'utf8'));
      for(const [start,string] of labels)quiet.add(start+'-'+string);
      s.quiet=(s.quiet||0)+quiet.size;
      s.quietMatched??=0;
    }
    const events=[],tracker=api.guitarTranscriber(sr,n=>events.push(n),0,review);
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
      const soft=quiet.delete(n.start+'-'+n.string);
      if(soft)assert.ok(overlap,'quiet label must overlap a different pitch');
      const found=events.filter(e=>!e.used&&Math.abs(e.start-n.start)<=.05&&Math.abs(e.midi-n.midi)<=.5)
        .sort((a,b)=>Math.abs(a.start-n.start)-Math.abs(b.start-n.start))[0];
      if(!found)continue;
      found.used=true;
      if(overlap)s.overlapMatched++;
      if(soft)s.quietMatched++;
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
    assert.equal(quiet.size,0,'unmatched quiet reference labels');
    if(bySong){
      const song=name.slice(3,-5); // PP_<song>_comp
      const totals=bySong.get(song)??{files:0,quiet:0,quietMatched:0,predicted:0,onsets:0};
      for(const k of Object.keys(totals))totals[k]+=s[k]-(before[k]??0);
      bySong.set(song,totals);
    }
  }
  for(const [kind,s] of Object.entries(stats)){
    if(s.quiet)s.quietRecall=s.quietMatched/s.quiet;
    s.precision=s.onsets/s.predicted;
    s.overlapRecall=s.overlapMatched/s.overlap;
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
// Frozen Phase 13 counts (6611535). The same reference labels and
// one-to-one matching apply to all models and to the noisy replay.
function checkPhase13(comp,mode='standard'){
  const [reference,onsets,predicted,overlap,quiet,matched]={
    standard:[2799,1596,1884,1495,1088,516],
    unseen:[2511,1479,1722,1405,945,476],
    reserve:[2539,1274,1497,1227],
    novel:[3149,1577,1876,1528,1153,459],
    noise:[2799,1559,1795,1462,1088,494],
    additional:[3207,1535,1919,1492,986,383]
  }[mode];
  assert.equal(comp.files,12);
  assert.equal(comp.reference,reference);
  assert.ok(comp.precision>=onsets/predicted,'preserve polyphonic precision');
  assert.ok(comp.onsetF1>=2*onsets/(reference+predicted),'preserve accompaniment F1');
  assert.ok(comp.overlapMatched>=overlap,'preserve overlap recall');
  if(quiet!==undefined&&comp.quiet!==undefined){
    assert.equal(comp.quiet,quiet);
    assert.ok(comp.quietMatched>matched,'recover more quiet notes');
  }
}

// Pool the same three players within each composition. Give every
// song equal weight in the macro averages, regardless of note count.
function compareSongs(bySong){
  const baseline=require('./phase18_songs.json');
  assert.equal(bySong.size,Object.keys(baseline).length);
  const rows=[];
  for(const [song,s] of bySong){
    const [quiet,matched,predicted,onsets]=baseline[song];
    assert.equal(s.files,3);
    assert.equal(s.quiet,quiet);
    rows.push({song,quietGain:s.quietMatched-matched,
      before:matched/quiet,after:s.quietMatched/quiet,
      precisionBefore:onsets/predicted,precisionAfter:s.onsets/s.predicted});
  }
  console.table(rows);
  function report(label,group){
    const mean=k=>group.reduce((sum,r)=>sum+r[k],0)/group.length;
    const summary={songs:group.length,up:group.filter(r=>r.quietGain>0).length,
      down:group.filter(r=>r.quietGain<0).length,
      precisionUp:group.filter(r=>r.precisionAfter>r.precisionBefore).length,
      before:mean('before'),after:mean('after'),
      precisionBefore:mean('precisionBefore'),precisionAfter:mean('precisionAfter')};
    console.log(label,summary);
    return summary;
  }
  const overall=report('All songs',rows);
  const held=rows.filter(r=>unseenTracks.includes(r.song));
  assert.equal(held.length,6);
  const unseen=report('Songs outside fitting',held);
  assert.ok(unseen.after>unseen.before,'raise mean quiet recall on unseen songs');
  assert.ok(unseen.precisionAfter>unseen.precisionBefore,'raise mean precision on unseen songs');
  assert.ok(overall.after>overall.before,'increase average quiet recall per song');
  assert.ok(overall.up>overall.down,'more songs gain quiet notes than lose them');
  assert.ok(overall.precisionAfter>=overall.precisionBefore,'preserve average precision per song');
}

// Compare all three guitarists on exactly the same songs. Weights
// were fitted on players 00-02. Baselines are from Phase 18 (08a7223).
function comparePlayers(audio,jams,quietDir){
  const tracks=trainTracks.concat(unseenTracks,novel,reserve);
  assert.equal(new Set(tracks).size,30);
  const baseline=[
    ['03',6722,2039,730,3697,4173],
    ['04',7669,2201,692,3781,4432],
    ['05',6536,2845,1716,4116,4722]
  ];
  const results=[],bySong=new Map();
  for(const [player,reference,quiet,matched,onsets,predicted] of baseline){
    console.log('Player',player);
    const {comp}=evaluate(audio,jams,[player],tracks,false,['comp'],undefined,quietDir,bySong);
    assert.equal(comp.files,30);
    assert.equal(comp.reference,reference);
    assert.equal(comp.quiet,quiet);
    results.push({player,quietGain:comp.quietMatched-matched,
      recallChange:comp.quietRecall-matched/quiet,precisionChange:comp.precision-onsets/predicted});
  }
  console.table(results);
  const pooled={quiet:0,quietMatched:0,predicted:0,onsets:0};
  for(const song of unseenTracks){
    const s=bySong.get(song);
    for(const k of Object.keys(pooled))pooled[k]+=s[k];
  }
  console.log('Pooled unseen songs',pooled);
  compareSongs(bySong);
  assert.equal(pooled.quiet,1444);
  assert.ok(pooled.quietMatched>694,'recover more quiet notes on unseen songs');
  assert.ok(pooled.onsets/pooled.predicted>2385/2674,'increase pooled precision on unseen songs');
  for(const result of results){
    assert.ok(result.quietGain>0,'recover quiet notes for player '+result.player);
    assert.ok(result.precisionChange>=0,'preserve precision for player '+result.player);
  }
}

if(require.main===module){
  const [audio,jams,mode]=process.argv.slice(2);
  const flag=process.argv.indexOf('--quiet');
  const quietDir=flag<0?undefined:process.argv[flag+1];
  if(flag>=0)assert.ok(quietDir,'provide the directory containing quiet labels');
  if(mode==='bends')bends(audio,jams);
  else{
    if(mode==='players'){
      assert.ok(quietDir,'the player comparison requires --quiet DIR');
      comparePlayers(audio,jams,quietDir);
      return;
    }
    if(mode==='validation'||mode==='validation-reserve'){
      const list=mode==='validation'?unseenTracks.concat(novel):reserve;
      const {comp}=evaluate(audio,jams,['03'],list,false,['comp'],undefined,quietDir);
      assert.equal(comp.files,list.length);
      return;
    }
    const additional=trainTracks.slice(require('./pitch_samples').pitchTracks.length);
    if(mode==='novel'||mode==='additional'){
      const list=mode==='novel'?novel:additional;
      const {comp}=evaluate(audio,jams,['04','05'],list,false,['comp'],undefined,quietDir);
      checkPhase13(comp,mode);
      return;
    }
    const tracks=mode==='reserve'?reserve:mode==='unseen'?unseenTracks:undefined;
    const players=mode==='dev'?['03']:['04','05'];
    const run=(kinds,review)=>evaluate(audio,jams,players,tracks,mode==='noise',kinds,review,quietDir).comp;
    if(mode==='reserve'||process.argv.includes('--compare')){
      console.log('Unverified proposals');
      const baseline=run(['comp'],()=>0);
      console.log('Verification only');
      const filtered=run(['comp'],(...args)=>api.reviewNote(...args)===null?null:0);
      console.log('Verification and onset timing');
      const corrected=run(['comp']);
      assert.equal(corrected.predicted,filtered.predicted);
      assert.ok(corrected.precision>baseline.precision);
      assert.ok(corrected.overlapMatched>=filtered.overlapMatched);
      if(mode!=='dev')checkPhase13(corrected,mode);
      assert.ok(corrected.onsetMs<baseline.onsetMs);
      return;
    }
    const {solo,comp}=evaluate(audio,jams,players,tracks,mode==='noise',undefined,undefined,quietDir);
    assert.ok(solo.onsetF1>.70&&solo.offsetF1>.45);
    assert.ok(comp.onsetF1>.35&&comp.offsetF1>.18);
    if(mode!=='dev'){
      checkPhase13(comp,mode);
      // Frozen Phase 11 counts on the same players and takes.
      const baseline={
        standard:[[solo,945,837,746,583,34],[comp,2799,2025,1551,953,1455]],
        unseen:[[solo,949,874,756,603,43],[comp,2511,1779,1407,753,1333]],
        noise:[[solo,945,824,739,575,33],[comp,2799,1967,1533,933,1437]]
      }[mode||'standard'];
      for(const [s,expected,predicted,onsets,offsets,overlapMatched] of baseline){
        assert.equal(s.reference,expected);
        assert.ok(s.precision>onsets/predicted,'improve note precision');
        assert.ok(s.overlapMatched>=overlapMatched,'preserve overlapping note recall');
        assert.ok(s.onsetF1>2*onsets/(expected+predicted),'improve pitch and onset F1');
        assert.ok(s.offsetF1>=2*offsets/(expected+predicted),'preserve onset and offset F1');
      }
    }
  }
}
module.exports={evaluate};
