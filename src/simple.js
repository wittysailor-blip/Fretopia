/* ================= one simple home =================
   Landing → (first time only) "What do you play?" → Home.
   Home is one page with one box. Type to search lessons and songs; paste a YouTube link to chart that song;
   or add a file (chord sheet, text tab or MIDI). Below the box: what to play next, the lessons in order,
   songs, the things you made, and challenges. No goal step, no tabs, no filters.                          */
const SIC={clip:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
  yt:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="3.5"/><path d="M10.5 9.5v5l4-2.5z" fill="currentColor"/></svg>',
  trophy:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7"/></svg>',
  chev:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg>',
  down:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>'};
const FILE_ACCEPT='.txt,.tab,.crd,.cho,.chopro,.chordpro,.pro,.mid,.midi,audio/midi,audio/x-midi,text/plain,.gp,.gp3,.gp4,.gp5,.gpx,.gp7';

/* ---------- first run: straight to the instrument, no goal question ---------- */
Flow.begin=function(){$('#begin').classList.add('lit');this.go(S.inst&&S.onboarded?'home':'picker');};
Flow.renderPicker=function(){const el=$('#picker');this.F.q='';this.F.cat='All';
  el.innerHTML=`<div class="top"><button class="ib" data-back aria-label="Back">${FIC.back}</button><span class="sp"></span></div>
    <div class="hscroll"><header class="h-head"><h1>What do you play?</h1><p class="lede">You can switch any time.</p></header><div class="ilist" id="ilist"></div></div>`;
  el.querySelector('[data-back]').onclick=()=>this.go(S.onboarded&&S.inst?'home':'landing');
  $('#ilist').onclick=e=>{const b=e.target.closest('[data-inst]');if(b)this.choose(b.dataset.inst);};this.fillPicker();};
Flow.tags=key=>S.onboarded&&S.inst===key?[['Playing now','mute']]:[];

/* ---------- home ---------- */
const HS={q:'',more:{}};
function renderHome(){const key=S.inst||'guitar',fam=famOf(key),inst=I[key],cat=catalog(fam);HOME={fam,cat,list:cat};
  const hs=$('#hStars');hs.innerHTML=riyazChip();$('#hRiyaz').onclick=openRiyaz;const st=Game.streak();if(renderHome.shown!=null&&st>renderHome.shown)requestAnimationFrame(()=>refreshChip(true));renderHome.shown=st;
  const guitar=fam==='guitar',ph=guitar?'Song name or YouTube link':'Search songs and lessons';
  $('#hscroll').innerHTML=`<header class="h-head"><button class="instsw" id="instSw" aria-label="Change instrument"><h1>${inst.name}</h1>${SIC.down}</button><p><span class="hi">${inst.hi}</span> · ${SA_NAME[key]}</p></header>
    <div class="omni"><label class="search">${ICS}<input id="oq" type="search" inputmode="search" autocomplete="off" enterkeyhint="go" placeholder="${ph}" value="${esc(HS.q)}"></label>
      <button class="addf" id="oAdd" aria-label="Add a chord sheet, tab or MIDI file" title="Add a chord sheet, tab or MIDI file">${SIC.clip}</button><input type="file" id="oFile" accept="${FILE_ACCEPT}" hidden></div>
    <div id="oRes"></div>`;
  $('#instSw').onclick=()=>Flow.go('picker');
  $('#oq').addEventListener('input',e=>{HS.q=e.target.value;fillHome();});
  $('#oq').addEventListener('keydown',e=>{if(e.key==='Enter'){const v=parseYT(HS.q);if(v&&guitar)openCreate(HS.q);}});
  $('#oAdd').onclick=()=>$('#oFile').click();$('#oFile').onchange=e=>{const f=e.target.files[0];e.target.value='';importAny(f);};
  fillHome();}

function fillHome(){const fam=HOME.fam,cat=HOME.cat,box=$('#oRes');if(!box)return;const q=HS.q.trim(),ql=q.toLowerCase(),guitar=fam==='guitar';
  const lessons=cat.filter(s=>(LEARN_C[fam]||[]).includes(s.coll)&&s.coll!=='all'),tunes=cat.filter(s=>SONG_C.includes(s.coll)&&s.coll!=='mine'),mine=cat.filter(s=>s.coll==='mine');
  const recs=guitar?allRecs().sort((a,b)=>noVideo(a)-noVideo(b)):[];
  const recRow=r=>{const n=arrsFor(r.id).length;return `<button class="row rrow" data-rec="${esc(r.id)}">${thumb(r)}<span class="t"><b>${esc(r.song)}</b><small>${esc(r.artist)}${recDur(r)?' · '+fmtT(recDur(r)):''}</small></span><span class="r">${n?n+' part'+(n>1?'s':''):'New'}</span></button>`;};
  const more=(id,list,row,n)=>{const all=HS.more[id]||list.length<=n+2,shown=all?list:list.slice(0,n);return shown.map(row).join('')+(all?'':`<button class="row morer" data-more="${id}"><span class="t"><b>Show all ${list.length}</b></span><span class="r">${SIC.down}</span></button>`);};
  /* typing: a YouTube link, or a search across everything */
  if(q){const vid=parseYT(q);
    if(vid&&guitar){box.innerHTML=`<button class="ytcard" data-yt><img alt="" src="https://i.ytimg.com/vi/${vid}/mqdefault.jpg"><span class="t"><b>Chart this song</b><small>Mark the part you want, then add chords or tab. It plays along with the video.</small></span><span class="go">${SIC.chev}</span></button>`;HOME.list=[];return;}
    if(vid){box.innerHTML=`<p class="empty">Charting YouTube songs is on guitar for now.</p>`;return;}
    const m=s=>(s.title+' '+(s.sub||'')+' '+(s.by||'')+' '+(COLL_NAME[s.coll]||'')).toLowerCase().includes(ql);
    const L=[...lessons,...(guitar&&typeof GPath!=='undefined'?GPath.songs().filter(s=>s.coll==='path'):[]),...tunes,...mine].filter(m),R=recs.filter(r=>(r.song+' '+r.artist).toLowerCase().includes(ql));HOME.list=L;
    box.innerHTML=(R.length?`<h3 class="sh">Real songs</h3><div class="list">${R.map(recRow).join('')}</div>`:'')+(L.length?`<h3 class="sh">${R.length?'Lessons and tunes':'Results'}</h3><div class="list">${L.map(songRow).join('')}</div>`:'')+
      (!R.length&&!L.length?`<div class="emptybox"><b>Nothing called “${esc(q)}” yet</b><p>${guitar?'Paste the song’s YouTube link here to chart it, or add a chord sheet or tab file with the + button.':'Add it as a MIDI file or a text tab with the + button.'}</p></div>`:'');return;}
  /* nothing typed: next lesson, lessons in order, songs, yours, challenges */
  const gp=guitar&&typeof GPath!=='undefined',gpIds=gp?GPath.ids():null;
  const next=gp?GPath.next():lessons.find(s=>s.coll==='drill'&&!starsOf(s))||lessons.find(s=>!starsOf(s))||lessons.find(s=>starsOf(s)<3)||lessons[0];HOME.next=next;
  const nextAttr=s=>gp?`data-gp="${esc(s.id)}"`:`data-song="${s.id}"`;
  const last=guitar&&PS.last&&arrOf(PS.last.arr),lr=last&&recOf(last.rec);
  const drafts=guitar?Object.values(PS.drafts).filter(d=>recOf(d.rec)).sort((x,y)=>y.at-x.at):[],pub=guitar?Object.values(PS.arrs).filter(a=>recOf(a.rec)):[],saved=guitar?Object.keys(PS.saved).filter(id=>arrOf(id)):[];
  const done=lessons.filter(s=>starsOf(s)).length;
  let h='';
  if(lr)h+=`<button class="next" data-resume><span class="eyebrow">Pick up where you left off</span><b>${esc(lr.song)} · ${esc(last.section)}</b><span class="meta">${esc(last.part)} · ${esc(last.level)}</span><span class="go">${IC.play}</span></button>`;
  else if(next)h+=`<button class="next" ${nextAttr(next)}><span class="eyebrow">${gp&&next.gp?`Unit ${GPath.unitOf(next.gp.unit).n} · Up next`:'Up next'}</span><b>${next.title}</b><span class="meta">${next.sub}${gp&&next.gp&&next.gp.guide&&!S.gpHeld?'':' · '+fmtDur(songSecs(next))}</span><span class="go">${IC.play}</span></button>`;
  if(lr&&next)h+=`<div class="list qrows"><button class="row" ${nextAttr(next)}><span class="t"><b>Next lesson: ${next.title}</b><small>${next.sub}</small></span><span class="r">${IC.play}</span></button></div>`;
  if(gp){const L=GPath.songs(),got=L.filter(s=>starsOf(s)).length,rest=lessons.filter(s=>!gpIds.has(s.id));
    h+=`<h3 class="sh">Your path<span class="shn">${got} of ${L.length} done</span></h3>${GPath.html()}`;
    h+=`<div class="list qrows"><button class="row" data-hold><span class="t"><b>How to hold your guitar</b><small>Posture, hands and the six strings</small></span><span class="r">${SIC.chev}</span></button></div>`;
    HOME.rest=rest;}
  else h+=`<h3 class="sh">Lessons<span class="shn">${done} of ${lessons.length} done</span></h3><div class="list path">${more('l',lessons,s=>songRow(s),5)}</div>`;
  if(guitar&&recs.length)h+=`<h3 class="sh">Real songs</h3><div class="list">${more('r',recs,recRow,5)}</div>`;
  if(tunes.length)h+=`<h3 class="sh">${guitar?'Tunes':'Songs'}</h3><div class="list">${more('t',tunes,songRow,4)}</div>`;
  if(gp&&HOME.rest&&HOME.rest.length)h+=`<h3 class="sh">More lessons</h3><div class="list">${more('l',HOME.rest,s=>songRow(s),3)}</div>`;
  const yours=[...drafts.map(d=>`<button class="row rrow" data-draft="${d.id}">${thumb(recOf(d.rec))}<span class="t"><b>${esc(recOf(d.rec).song)} · ${esc(d.section)}</b><small>Draft · edited ${ago(d.at)}</small></span><span class="r">${SIC.chev}</span></button>`),
    ...pub.map(a=>`<button class="row rrow" data-mine="${a.id}">${thumb(recOf(a.rec))}<span class="t"><b>${esc(recOf(a.rec).song)} · ${esc(a.section)}</b><small>${esc(a.part)} · ${esc(a.level)}</small></span><span class="r">${SIC.chev}</span></button>`),
    ...mine.map(songRow)];
  if(saved.length)yours.unshift(`<button class="row" data-go="practice"><span class="t"><b>Saved parts</b><small>${saved.length} part${saved.length>1?'s':''} you kept after playing</small></span><span class="r">${SIC.chev}</span></button>`);
  if(yours.length)h+=`<h3 class="sh">Yours</h3><div class="list">${yours.join('')}</div>`;
  if(guitar)h+=`<div class="list qrows"><button class="row" data-cc><span class="t"><b>What chord is this?</b><small>Strum and see what Fretopia hears</small></span><span class="r">${SIC.chev}</span></button></div>`;
  h+=`<div class="list qrows"><button class="row" data-chal><span class="t"><b>Challenge a friend</b><small>Timed runs and duels on this phone</small></span><span class="r">${SIC.trophy}</span></button></div>`;
  if(NATIVE)h+=micCheckRow();
  box.innerHTML=h;HOME.list=[...lessons,...tunes,...mine];}

$('#hscroll').addEventListener('click',e=>{const t=e.target;
  const mr=t.closest('[data-more]');if(mr){HS.more[mr.dataset.more]=true;fillHome();return;}
  const gpb=t.closest('[data-gp]');if(gpb&&typeof GPath!=='undefined')return GPath.tap(gpb.dataset.gp);
  if(t.closest('[data-hold]')&&typeof GPath!=='undefined')return openHoldGuide(GPath.songs()[0]);
  if(t.closest('[data-yt]'))return openCreate(HS.q);
  const r=t.closest('[data-rec]');if(r)return openRecording(r.dataset.rec);
  if(t.closest('[data-resume]')){const a=PS.last&&arrOf(PS.last.arr);if(a)playArr(a);return;}
  const d=t.closest('[data-draft]');if(d)return openEditor(d.dataset.draft);
  const m=t.closest('[data-mine]');if(m){const a=arrOf(m.dataset.mine);if(a)openRecording(a.rec,a.id);return;}
  if(t.closest('[data-go="practice"]'))return openPractice();
  if(t.closest('[data-chal]'))return openChallenges();
  if(t.closest('[data-cc]'))return openChordCheck();
  if(t.closest('[data-miccheck]'))return openMicCheck();});
function openChallenges(){const fam=HOME.fam;pushScreen(el=>{el.innerHTML=topBar()+`<div class="hscroll"><header class="h-head"><h1>Challenges</h1><p>Score as many points as you can. Pass the phone for a duel.</p></header><div id="chbox"></div></div>`;wireBack(el);renderChallenges($('#chbox',el),fam);});}

/* ---------- one file button: chord sheets, text tabs, MIDI ---------- */
async function importAny(f){if(!f)return;const name=f.name||'',ext=(name.split('.').pop()||'').toLowerCase();
  if(ext==='mid'||ext==='midi')return importMidi(f);
  if(/^gp\d?x?$/.test(ext))return toast('Guitar Pro files aren’t supported yet. Export the tab as text and add that.');
  let text='';try{text=await f.text();}catch(e){return toast('Couldn’t read that file');}
  const title=(/\{(?:title|t):\s*([^}]+)\}/i.exec(text)||[])[1]||name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').trim()||'My song';
  const tab=parseTextTab(text);
  if(tab&&tab.length>=4){const r=melToLib(tab);const mine=userSongs();mine.push({id:'u'+Date.now().toString(36),title:title.trim(),by:'Your tab',coll:'mine',lvl:2,bpm:r.bpm,notes:r.notes});localStorage.setItem('fretopia.mysongs',JSON.stringify(mine));
    buildLibrary();HS.q='';renderHome();toast(`Added “${title.trim()}” · ${tab.length} notes`);return;}
  const ch=parseChordSheet(text);
  if(ch&&ch.length>=2){if(famOf(S.inst||'guitar')!=='guitar')return toast('Chord sheets play on guitar. Switch to guitar to use it.');
    const L=userChords();L.push({id:'uc'+Date.now().toString(36),title:title.trim(),by:'Your chord sheet',lvl:2,bpm:80,chords:ch.map(c=>c+':4').join(' ')});localStorage.setItem('fretopia.mychords',JSON.stringify(L));
    HS.q='';renderHome();toast(`Added “${title.trim()}” · ${ch.length} chords. Lyrics are left out.`);return;}
  toast('No chords or tab found in that file');}
/* chord names only: lyrics and other words are dropped */
const CHORD_TOKEN=/^\(?([A-G])([#b♯♭]?)(maj7|maj|min7|min|m7|m|7|sus2|sus4|dim|aug|add9|6|9)?(?:\/[A-G][#b♯♭]?)?\)?$/;
function normChord(tok){const m=CHORD_TOKEN.exec(tok);if(!m)return null;const acc=m[2]==='♯'?'#':m[2]==='♭'?'b':m[2];let ty=m[3]||'';ty={maj:'',min:'m',min7:'m7',aug:'',add9:'',6:'',9:'7'}[ty]??ty;return m[1]+acc+ty;}
function parseChordSheet(text){const out=[];
  for(const line of text.split(/\r?\n/)){if(/^\s*\{/.test(line)&&!/\[/.test(line))continue;
    const inl=[...line.matchAll(/\[([^\]]+)\]/g)].map(x=>normChord(x[1].trim())).filter(Boolean);if(inl.length){out.push(...inl);continue;}
    const toks=line.trim().split(/\s+/).filter(Boolean);if(!toks.length)continue;const c=toks.map(normChord);if(c.filter(Boolean).length>=Math.max(1,toks.length*.75))out.push(...c.filter(Boolean));}
  return out.slice(0,400);}
/* six-line text tab (high e on top) → melody notes: the highest fret sounding in each column */
function parseTextTab(text){const OPEN_HI=[64,59,55,50,45,40],lines=text.split(/\r?\n/),isStr=l=>/^\s*[eEbBgGdDaA]?\s*[|:]?[-0-9|hpbrsx\/\\~().^*]{6,}\s*$/.test(l)&&(l.match(/-/g)||[]).length>=4;
  const ev=[];let base=0;
  for(let i=0;i<=lines.length-6;i++){if(!lines.slice(i,i+6).every(isStr))continue;const blk=lines.slice(i,i+6).map(l=>l.replace(/^\s*[eEbBgGdDaA]?\s*[|:]?/,''));const w=Math.max(...blk.map(l=>l.length)),cols={};
    blk.forEach((l,s)=>{for(let c=0;c<l.length;c++){if(!/\d/.test(l[c])||(c>0&&/\d/.test(l[c-1])))continue;let j=c;while(j<l.length&&/\d/.test(l[j]))j++;const fr=+l.slice(c,j);if(fr>24)continue;const m=OPEN_HI[s]+fr;cols[c]=Math.max(cols[c]||0,m);}});
    Object.keys(cols).map(Number).sort((a,b)=>a-b).forEach(c=>ev.push({col:base+c,midi:cols[c]}));base+=w+2;i+=5;}
  if(ev.length<2)return null;const gaps=[];for(let k=1;k<ev.length;k++)gaps.push(ev[k].col-ev[k-1].col);const unit=gaps.slice().sort((a,b)=>a-b)[gaps.length>>1]||2;
  return ev.map((e,k)=>{const s=(e.col-ev[0].col)/unit*.5,nx=k+1<ev.length?(ev[k+1].col-ev[0].col)/unit*.5:s+1;return{midi:e.midi,s:Math.round(s*4)/4,e:Math.round(Math.min(nx,s+2)*4)/4};});}
/* melody (midi, start, end in beats) → the library's sargam-relative notation, like a MIDI import */
function melToLib(mel){const prof=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],hist=new Array(12).fill(0);mel.forEach(n=>hist[n.midi%12]+=n.e-n.s||.25);
  let key=0,ks=-1;for(let k=0;k<12;k++){let s=0;for(let i=0;i<12;i++)s+=hist[(k+i)%12]*prof[i];if(s>ks){ks=s;key=k;}}
  const mid=mel.reduce((a,n)=>a+n.midi,0)/mel.length,tonic=key+12*Math.round((mid-6-key)/12),toks=[];let t=mel[0].s;
  mel.forEach((n,i)=>{if(n.s>t+.01)toks.push('_:'+(n.s-t));const nx=mel[i+1]?mel[i+1].s:n.e,dur=Math.max(.25,Math.min(nx,Math.max(n.e,n.s+.25))-n.s);
    let semi=n.midi-tonic;const o=Math.floor(semi/12),pc=semi-12*o;toks.push((o<0?'.'.repeat(-o):'')+LET[pc]+(o>0?"'".repeat(o):'')+(dur!==1?':'+dur:''));t=n.s+dur;});
  return{bpm:90,notes:toks.slice(0,600).join(' ')};}
function userChords(){try{return JSON.parse(localStorage.getItem('fretopia.mychords')||'[]');}catch(e){return[];}}
