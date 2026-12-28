/* Binary strum detector for the Lab. Reuse the attack fit and the same
   35–450 ms views as chord naming. No target, chord template or mic gain
   enters the model. See tools/train_strum.py for the fitted coefficients. */
function strumFeatures(rd,fit){
  if(rd.length<4||!Number.isFinite(fit?.quality)||fit.error)return null;
  const n=rd[0].peaks?.length;
  if(!n)return null;
  const mean=new Float64Array(n);
  let maxRms=0,sumRms=0,change=0,concentration=0,agreement=0,octaves=0,previous=null,previousMass=0;
  for(const v of rd){
    const p=v.peaks;
    if(p?.length!==n||v.act?.length!==n||!Number.isFinite(v.rms)||v.rms<0)return null;
    maxRms=Math.max(maxRms,v.rms);
    sumRms+=v.rms;
    let mass=0,squares=0,delta=0,overlap=0,pairs=0;
    for(let i=0;i<n;i++){
      const a=p[i];
      mean[i]+=a/rd.length;
      mass+=a;
      squares+=a*a;
      overlap+=a*v.act[i];
      if(i>=12)pairs+=a*p[i-12];
      if(previous)delta+=Math.abs(a-previous[i]);
    }
    if(mass>0){
      concentration+=squares/(mass*mass);
      agreement+=overlap/mass;
      octaves+=pairs/squares;
      if(previous)change+=delta/(mass+previousMass);
    }
    previous=p;
    previousMass=mass;
  }
  if(!maxRms)return null;
  // Concentration over the whole attack distinguishes persistent peaks
  // from a changing set of accidental peaks in filtered noise.
  // Only an observed fundamental may explain away other peaks.
  let total=0,dominant=0;
  for(let i=0;i<n;i++){
    total+=mean[i]**2;
    if(mean[i]<.08)continue;
    let stack=mean[i]**2;
    for(const h of CC_PARTIALS)stack+=(mean[i+h]||0)**2;
    dominant=Math.max(dominant,stack);
  }
  if(!(total>0))return null;
  const count=rd.length;
  return {
    fit:fit.quality,
    concentration:concentration/count,
    agreement:agreement/count,
    octaves:octaves/count,
    movement:change/(count-1),
    independent:Math.log(.001+Math.max(0,1-dominant/total)),
    sustain:sumRms/(count*maxRms),
    tail:rd[count-1].rms/maxRms
  };
}

const STRUM_MODEL={"bias": 4.1432804, "fit": 4.1359739, "concentration": -25.9613348, "agreement": 9.4637039, "octaves": 7.5975369, "movement": -22.6072306, "independent": 1.7244027, "sustain": -4.6180326, "tail": 0.4015969};
const STRUM_THRESHOLD=0.6535960;
function strumScore(features){
  if(!features)return 0;
  let z=STRUM_MODEL.bias;
  for(const key in features)z+=STRUM_MODEL[key]*features[key];
  return Number.isFinite(z)?1/(1+Math.exp(-z)):0;
}
