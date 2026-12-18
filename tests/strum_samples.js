// Extract exactly the features used in the browser. Audio stays local.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {lab,recordings,analyse,noise,sr}=require('./lab_eval');
const {readWav}=require('./real_chords_eval');
const kinds=['white','filtered','steady','tap','hum','fan','harmonics','chime','buzz','glide'];
function negative(seed,kind){
  if(!['chime','buzz','glide'].includes(kind))return noise(seed,kind);
  const rand=()=>2*(seed=seed*16807%2147483647)/2147483647-1;
  const f=110*2**(rand()+.5),speed=rand()*2,decay=3+rand()*2;
  const tones=[0,rand()>0?4:3,7,12].map(m=>f*2**((m+.18*rand())/12));
  return Float32Array.from({length:sr},(_,i)=>{
    const t=i/sr-.35,w=.003*rand();
    if(t<0)return w;
    if(kind==='chime'){
      let a=0;
      for(const freq of tones)a+=Math.sin(2*Math.PI*freq*t);
      return w+.07*a*Math.exp(-t*decay);
    }
    const phase=2*Math.PI*f*(kind==='glide'?t+.3*speed*t*t:t);
    let a=0;
    for(let h=1;h<=8;h++)a+=Math.sin(phase*h)/h;
    return w+.1*a*(.7+.3*Math.sin(2*Math.PI*t*(6+speed)));
  });
}
function* examples(dir,split,esc){
  assert.ok(['dev','test'].includes(split));
  if(dir)yield* recordings(dir,split);
  for(const kind of kinds){
    for(let i=1;i<=50;i++){
      const seed=i+(split==='dev'?100:1000);
      yield {group:kind,label:null,sample:analyse(negative(seed,kind),Math.round(.35*sr))};
    }
  }
  if(esc){
    assert.equal(split,'test');
    for(const file of fs.readdirSync(esc).filter(f=>f.endsWith('.wav')).sort()){
      const wav=readWav(path.join(esc,file));
      assert.equal(wav.sr,sr);
      let peak=0;for(const v of wav.x)peak=Math.max(peak,Math.abs(v));
      const start=wav.x.findIndex(v=>Math.abs(v)>.25*peak);
      assert.ok(start>=0,file);
      yield {group:'environment',label:null,sample:analyse(wav.x,start)};
    }
  }
}
if(require.main===module){
  const [dir,split,esc]=process.argv.slice(2);
  for(const {group,label,sample} of examples(dir,split,esc)){
    const {rd,before,evidence}=sample;
    const features=lab.strumFeatures(rd,evidence);
    const heard=lab.ccJudge(rd,null,evidence,before).heard;
    console.log(JSON.stringify({group,label,features,heard}));
  }
}
module.exports={examples};
