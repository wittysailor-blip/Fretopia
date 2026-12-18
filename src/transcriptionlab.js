/* One local take. Pause closes ringing notes and excludes paused time.
   Keep bounded, timestamped pitch contours instead of storing audio. */
function openTranscription(){
  pushScreen(el=>{
    if(el.built)return;
    el.built=true;
    labShell(el,'Guitar transcription','Play a melody or let notes ring together. The lines follow pitch as you bend a string.',
      `<div class="lab-card">
        <div class="tr-status"><b id="trNow">Starting microphone...</b><span id="trTime">0.00 s</span></div>
        <canvas class="lab-cv" id="trRoll" aria-label="Pitch over the last six seconds"></canvas>
        <div class="lab-key"><span style="--c:#1F9D55">Ringing</span><span style="--c:#2F6FDE">Ended</span><span style="--c:#E8572A">Pitch bend</span></div>
        <div class="tr-actions"><button class="btn" id="trPause" disabled>Pause</button>
          <button class="btn" id="trSave" disabled>Save JSON</button><button class="btn" id="trClear" disabled>Clear</button></div>
      </div>
      <h3 class="sh">Recent notes<span class="shn" id="trCount"></span></h3>
      <div id="trEvents" class="list"></div>
      <p class="fine lab-fine">Start and end times are in seconds. Bend shows the largest pitch change of at least 50 cents. A slide can look like a bend. The last 200 notes stay here until you clear them or leave. Pause to finish ringing notes before saving. Save exports ended notes only.</p>`);
    const get=id=>el.querySelector('#'+id);
    const pause=get('trPause'),save=get('trSave'),clear=get('trClear');
    const name=m=>LAB_PC[m%12]+(Math.floor(m/12)-1);
    const ended=[],previous=Ear.tap,ownMic=!Mic.active;
    let tracker,paused=false,closed=false,rate,lastDraw=-1;
    function reset(offset=0){
      rate=Ear.sr;
      if(!offset)ended.length=0;
      tracker=guitarTranscriber(rate,n=>{
        ended.push(n);
        if(ended.length>200)ended.shift();
      },offset);
      lastDraw=-1;
    }
    function tap(data,time,gap){
      if(previous)previous(data,time,gap);
      if(!tracker||paused)return;
      if(rate!==Ear.sr){
        tracker.flush();
        reset(tracker.time);
      }
      if(gap)tracker.flush();
      tracker.push(data);
    }
    function draw(){
      if(!tracker)return;
      const t=tracker.time;
      if(t-lastDraw<.075)return;
      lastDraw=t;
      const live=tracker.notes,all=ended.concat(live).sort((a,b)=>b.start-a.start);
      get('trNow').textContent=paused?'Paused':live.map(n=>name(n.midi)).join(' ')||'Listening...';
      get('trTime').textContent=t.toFixed(2)+' s';
      get('trCount').textContent=ended.length+' ended';
      save.disabled=!ended.length;
      clear.disabled=!t;
      drawTranscript(get('trRoll'),all,t,live);
      get('trEvents').innerHTML=all.slice(0,12).map(n=>{
        const bend=Math.abs(n.bend)>=50?(n.bend>0?'+':'')+n.bend+' cents':'';
        const end=live.includes(n)?'ringing':n.end.toFixed(2)+' s';
        return `<div class="row"><span class="t"><b>${name(n.midi)}</b><small>${n.start.toFixed(2)} s to ${end}</small></span><span class="tr-bend">${bend}</span></div>`;
      }).join('')||'<p class="empty">Play a note to start.</p>';
    }
    pause.onclick=()=>{
      if(!paused)tracker.flush();
      paused=!paused;
      pause.textContent=paused?'Resume':'Pause';
      lastDraw=-1;draw();
    };
    clear.onclick=()=>{reset();draw();};
    save.onclick=()=>{
      const notes=ended.slice().sort((a,b)=>a.start-b.start);
      const data={timeUnit:'seconds',pitchUnit:'MIDI',bendUnit:'cents',pointFields:['time','pitch'],notes};
      const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
      const file='fretopia-notes.json';
      if(NATIVE){NATIVE.sendFile(blob,file,'share');return;}
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);a.download=file;
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    };
    el.cleanup=()=>{
      closed=true;el.tick=null;
      if(Ear.tap===tap)Ear.tap=previous;
      if(ownMic&&!$('#player'))Mic.stop();
    };
    Mic.start().then(ok=>{
      if(closed){if(ok&&ownMic&&!$('#player')&&!Ear.tap)Mic.stop();return;}
      if(!ok){get('trNow').textContent=micWhy();return;}
      reset();Ear.tap=tap;pause.disabled=false;el.tick=draw;draw();
    });
  });
}

function drawTranscript(canvas,notes,t,live){
  const f=fitCanvas(canvas);
  if(!f)return;
  const {g,W,H}=f,visible=notes.filter(n=>n.end>=t-6);
  let lo=48,hi=72;
  if(visible.length){
    lo=Math.min(...visible.map(n=>n.midi))-4;
    hi=Math.max(...visible.map(n=>n.midi))+4;
    if(hi-lo<16){lo-=4;hi+=4;}
  }
  const x=time=>W-6+(time-t)*(W-42)/6,y=pitch=>10+(hi-pitch)*(H-20)/(hi-lo);
  g.clearRect(0,0,W,H);
  g.font='11px system-ui';g.textBaseline='middle';
  for(let m=lo;m<=hi;m++){
    if(![0,4,9].includes(m%12))continue;
    g.fillStyle='#77777C';g.fillText(LAB_PC[m%12]+(Math.floor(m/12)-1),1,y(m));
    g.fillStyle='#ECECEA';g.fillRect(34,y(m),W-34,1);
  }
  g.save();g.beginPath();g.rect(34,0,W-34,H);g.clip();
  g.lineCap='round';g.lineWidth=3;
  for(const n of visible){
    g.strokeStyle=Math.abs(n.bend)>=50?LAB_C.voice:live.includes(n)?LAB_C.note:LAB_C.strum;
    g.beginPath();g.moveTo(x(n.start),y(n.points[0][1]));
    for(const [time,pitch] of n.points)g.lineTo(x(time),y(pitch));
    g.stroke();
  }
  g.restore();
}
