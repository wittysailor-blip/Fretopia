/* ================= guitar path: from one string to six =================
   The guitar lessons as one path, easiest first. Lesson 1 starts with how to hold the guitar, then the open strings.
   Then real songs on one string, two strings, three, all six, then chords. Each unit brings one more string into play.
   Lessons unlock in order (one star opens the next), but nothing is walled off: a locked lesson asks "Jump ahead?". */
const GP_STR=['E','A','D','G','B','e'];  // app string index 0 = 6th string (low E) .. 5 = 1st string (high e)
/* a library melody pinned to given strings: base = the MIDI note of Sa */
const gpMel=(id,from,title,by,base,strings,o={})=>({id,from,title,by,base,strings,...o});
const GPATH=[
  {id:'start',n:1,title:'Get started',sub:'Meet your guitar, tune one string, play it',strings:[0],open:true,
    lessons:[{id:'gp-hold',guide:'hold',title:'Hold your guitar',by:'Meet the guitar, then how to sit and hold it'},
      {id:'gp-tune6',tune:[0],title:'Tune your 6th string',by:'The thickest string, low E'},
      {id:'gp-open6',intro:'open6',title:'Play the open 6th string',by:'One string, no fingers: your first notes',midi:'E2:2 E2:2 E2:2 E2:2 E2 E2 E2:2 E2 E2 E2:2 E2:4',bpm:76,strings:[0]}]},
  {id:'one',n:2,title:'One string',sub:'Real songs on just the thinnest string',strings:[5],
    lessons:[{id:'gp-tune1',tune:[5],title:'Tune the e string',by:'String 1, the thinnest'},
      {ref:'g-first',strings:[5],title:'First notes',by:'E, F and G on the e string'},
      gpMel('gp-sa1',null,'Sa Re Ga Ma Pa','Sargam on the e string · frets 0 to 7',64,[5],{notes:'S R G m P:2 _ P m G R S:2',bpm:72}),
      gpMel('gp-hotcross','hotcross','Hot Cross Buns','Your first song · frets 0, 2 and 4',64,[5]),
      gpMel('gp-mary','mary','Mary Had a Little Lamb','Frets 0, 2, 4 and 7',64,[5]),
      gpMel('gp-ode1','ode','Ode to Joy','Beethoven, on one string',64,[5]),
      {part:'tumi-whole-1',title:'Tumi Suwa Jetiya',by:'Zubeen Garg · play along with a real recording'},
      {part:'trip-whole-1',title:'The Trip',by:'Still Corners · one string, real recording'}]},
  {id:'two',n:3,title:'Two strings',sub:'Add the B string and more songs open up',strings:[4,5],
    lessons:[{id:'gp-tune2',tune:[4],title:'Tune the B string',by:'String 2'},
      gpMel('gp-b','','Meet the B string','C and D on the B string, then on to e',60,[4,5],{notes:'S R G m P:2 _ P m G R S:2',bpm:72}),
      gpMel('gp-twinkle','twinkle','Twinkle Twinkle Little Star','On the B and e strings',60,[4,5]),
      gpMel('gp-jingle','jingle','Jingle Bells','On the B and e strings',60,[4,5]),
      gpMel('gp-saints','saints','When the Saints Go Marching In','On the B and e strings',60,[4,5]),
      {part:'clb-chorus-2',title:'Choo Lo · chorus',by:'The Local Train · B and e strings with the backing track'},
      {part:'something-whole-2',title:'Something',by:'The Beatles · two strings under the lead guitar'}]},
  {id:'three',n:4,title:'Three strings',sub:'Add the G string for lower notes',strings:[3,4,5],
    lessons:[{id:'gp-tune3',tune:[3],title:'Tune the G string',by:'String 3'},
      gpMel('gp-g','','Meet the G string','G and A on the G string, B and C above',60,[3,4,5],{notes:'.P .D .N S:2 _ S .N .D .P:2',bpm:72}),
      gpMel('gp-bday','bday','Happy Birthday','On the G, B and e strings',60,[3,4,5]),
      gpMel('gp-frere','frere','Frère Jacques','On the G, B and e strings',60,[3,4,5]),
      gpMel('gp-grace','grace','Amazing Grace','On the G, B and e strings',60,[3,4,5])]},
  {id:'six',n:5,title:'All six strings',sub:'Tune the whole guitar, then scales across the neck',strings:[0,1,2,3,4,5],
    lessons:[{id:'gp-tuneall',tune:[0,1,2,3,4,5],title:'Tune all six strings',by:'Low E to high e'},
      {ref:'g-open',title:'Open strings',by:'All six, low to high and back'},
      ...['g-chromatic','g-cmaj','g-gmaj','g-empenta','g-ampenta','g-spider'].map(ref=>({ref}))]},
  {id:'chords',n:6,title:'First chords',sub:'Strum full chords',strings:[0,1,2,3,4,5],chords:true,
    lessons:[...['c-emg','c-strum','c-gcd','c-ade','c-amcg','c-blues'].map(ref=>({ref})),
      {part:'tumi-whole-c',title:'Tumi Suwa Jetiya · chords',by:'D, G and A with the recording'},
      {part:'trip-whole-c',title:'The Trip · chords',by:'Em, Bm7, D and A, one strum a bar'},
      {part:'clb-chorus-c',title:'Choo Lo · chords',by:'Capo 2: Bm7, A and G'}]}];

const GPath={
  _nodes:null,
  /* every step of the path in order: cards (guide), tuning (tune) or a lesson to play (song) */
  nodes(){if(this._nodes)return this._nodes;if(!LIBRARY)buildLibrary();const cat=catalog('guitar'),out=[];
    for(const u of GPATH)for(const L of u.lessons){
      if(L.guide||L.tune){out.push({id:L.id,kind:L.guide?'guide':'tune',unit:u.id,title:L.title,sub:L.by,L});continue;}
      if(L.part){if(arrOf(L.part))out.push({id:'gpp-'+L.part,kind:'part',unit:u.id,title:L.title,sub:L.by,arr:L.part,L});continue;}
      let s;
      if(L.ref){const c=cat.find(x=>x.id===L.ref);if(!c)continue;s={...c,title:L.title||c.title,sub:L.by||c.sub,by:L.by||c.by};if(L.strings)s.strings=L.strings;}
      else if(L.midi)s={id:L.id,title:L.title,by:L.by,sub:L.by,coll:'path',lvl:1,bpm:L.bpm||76,kind:'tab',notes:L.midi,strings:L.strings};
      else{const src=L.from?LIBRARY.find(x=>x.id===L.from):null;if(L.from&&!src)continue;
        s={id:L.id,title:L.title,by:L.by,sub:L.by,coll:'path',lvl:1,bpm:L.bpm||(src&&src.bpm)||80,kind:'tab',lib:true,base:L.base,strings:L.strings,notes:L.notes||src.notes};}
      s.gp={unit:u.id,intro:L.intro||null};out.push({id:s.id,kind:'play',unit:u.id,title:s.title,sub:s.sub,song:s,L});}
    return this._nodes=out;},
  songs(){return this.nodes().filter(n=>n.song).map(n=>n.song);},
  ids(){return new Set(this.songs().map(s=>s.id));},
  unitOf(id){return GPATH.find(u=>u.id===id);},
  stars(n){if(n.kind==='part'){const L=PS.attempts[n.arr]||[],best=Math.max(-1,...L.map(t=>t.pct==null?-1:t.pct));
      return best>=90?3:best>=70?2:best>=45?1:L.some(t=>t.done)?1:0;}
    return n.song?starsOf(n.song):(S.gpDone&&S.gpDone[n.id])?3:0;},
  complete(id){S.gpDone=S.gpDone||{};if(S.gpDone[id])return;S.gpDone[id]=Date.now();saveS();},
  /* step i opens once step i-1 is done (a star, or finished cards/tuning) */
  open(i){const N=this.nodes();return i<=0||this.stars(N[i-1])>0;},
  next(){const N=this.nodes();return N.find(n=>!this.stars(n))||N.find(n=>n.song&&this.stars(n)<3)||N[0];},
  unitDone(uid){return this.nodes().filter(n=>n.unit===uid).every(n=>this.stars(n)>0);},
  meter(strings,done){return `<svg class="gp-meter" viewBox="0 0 44 34" aria-hidden="true">${[5,4,3,2,1,0].map((s,k)=>{const on=strings.includes(s),y=3+k*5.6;
    return `<line x1="2" y1="${y}" x2="42" y2="${y}" stroke="${on?(done?'var(--accent)':'var(--ink)'):'var(--line)'}" stroke-width="${(on?1.2:1)+(s<3?.5:0)+(on&&s<3?.3:0)}" stroke-linecap="round"/>`;}).join('')}</svg>`;},
  icon(n){return n.kind==='guide'?GP_IC.hand:n.kind==='tune'?GP_IC.tune:IC.play;},
  html(){const N=this.nodes();let i=0,h='',cur=this.next();
    for(const u of GPATH){const items=N.filter(n=>n.unit===u.id);if(!items.length)continue;
      const plays=items.filter(n=>n.song||n.kind==='part'),got=plays.reduce((a,n)=>a+this.stars(n),0),done=items.every(n=>this.stars(n)>0),started=this.open(i);
      const label=u.chords?'Chords':u.open?'Start here':u.strings.length===6?'All strings':u.strings.length===1?'1 string':u.strings.length+' strings';
      h+=`<section class="gp-unit${done?' done':''}${started?'':' later'}"><header class="gp-uh"><div><p class="eyebrow">Unit ${u.n} · ${label}</p><h3>${u.title}</h3><p class="gp-sub">${u.sub}</p></div>
        <div class="gp-ur">${this.meter(u.strings,done)}<small>${done?'Done':plays.length?got+' of '+plays.length*3+' ★':''}</small></div></header><ol class="gp-nodes">`;
      items.forEach((n,k)=>{const st=this.stars(n),op=this.open(i),isCur=n===cur,state=st?'done':isCur?'cur':op?'open':'lock',x=[0,1,2,1][k%4];
        h+=`<li class="gp-node ${state}${n.song||n.kind==='part'?'':' gp-step'}" style="--x:${x}"><button data-gp="${esc(n.id)}" aria-label="${esc(n.title)}${state==='lock'?' (locked)':''}"><span class="gp-dot">${
          state==='done'?(n.song||n.kind==='part'?`<span class="gp-st">${'★'.repeat(st)}${'<i>★</i>'.repeat(3-st)}</span>`:GP_IC.check):state==='lock'?GP_IC.lock:this.icon(n)}</span>
          <span class="gp-t"><b>${esc(n.title)}</b><small>${esc(n.sub)}</small>${isCur?`<em>${st?'Go for 3 stars':i===0?'Start here':'Up next'}</em>`:''}</span></button></li>`;i++;});
      h+=`</ol></section>`;}
    return `<div class="gp">${h}</div>`;},
  /* run a step; then(next) continues the flow straight into the step after it */
  run(n,flow){const N=this.nodes(),nx=N[N.indexOf(n)+1];
    const nxLabel=nx?nx.title:null;
    if(n.kind==='guide')return openCards(HOLD_STEPS,{eyebrow:'Lesson 1',final:nxLabel?'Next: '+nxLabel:'Done',onDone:()=>{this.complete(n.id);refreshHome();if(nx)this.run(nx,true);}});
    if(n.kind==='part'){const a=arrOf(n.arr);if(a)playArr(a);return;}
    if(n.kind==='tune')return openTuner(n.L.tune,{title:n.title,next:nx&&nx.title,onDone:()=>{this.complete(n.id);refreshHome();if(nx)this.run(nx,true);}});
    const s=n.song;if(s.gp.intro&&INTRO[s.gp.intro]&&!(S.gpDone&&S.gpDone['intro:'+s.id]))return openCards(INTRO[s.gp.intro],{eyebrow:n.title,final:'Play it',onDone:()=>{this.complete('intro:'+s.id);Player.open(s,this.songs());}});
    Player.open(s,this.songs());},
  tap(id){const N=this.nodes(),i=N.findIndex(n=>n.id===id);if(i<0)return;const n=N[i];
    if(this.open(i))return this.run(n,true);
    sheet(`<span class="grab"></span><div class="gp-jump"><p class="eyebrow">Jump ahead?</p><h2>${esc(n.title)}</h2><p>The steps before it build up to this one. You can do it now and come back any time.</p></div>
      <div class="btns"><button class="btn" id="gpNo">Not now</button><button class="btn pri" id="gpGo">${n.song||n.kind==='part'?'Play it':'Open it'}</button></div>`);
    $('#gpNo').onclick=closeSheet;$('#gpGo').onclick=()=>{closeSheet();this.run(n,true);};},
  /* after a run on the path: celebrate a finished unit, and point Next at the next step even when it isn't a song */
  results(song,prev,stars){if(!song||!song.gp)return;const N=this.nodes(),k=N.findIndex(n=>n.song&&n.song.id===song.id),nx=N[k+1],sh=$('#sheet .sheet');if(!sh)return;
    const nb=$('#shNext');if(nx&&!nx.song&&nb){nb.textContent='Next: '+nx.title;nb.onclick=()=>{closeSheet();Player.close();setTimeout(()=>this.run(nx,true),350);};}
    const u=this.unitOf(song.gp.unit);if(prev>0||stars<1||!u||!this.unitDone(u.id))return;
    const nu=GPATH[GPATH.indexOf(u)+1],add=nu?nu.strings.filter(s=>!u.strings.includes(s)):[];
    const msg=!nu?'You’ve finished the path. Every song in the library is yours now.':nu.chords?'Next up: your first chords.':nu.strings.length===6?'Next: tune all six strings and play across the neck.':
      u.open?`Next: real songs on just the ${GP_STR[nu.strings[0]]} string.`:`You’ve unlocked the ${add.map(s=>GP_STR[s]).join(' and ')} string. More songs open up.`;
    const b=document.createElement('div');b.className='gp-win';b.innerHTML=`${this.meter(nu?nu.strings:u.strings,true)}<div><p class="eyebrow">Unit ${u.n} complete</p><b>${esc(u.title)} · done</b><small>${msg}</small></div>`;
    sh.querySelector('.res-l')?.prepend(b);setTimeout(()=>{try{confetti(sh,1.3);}catch(e){}try{buzz([10,40,10]);}catch(e){}},700);}};
function refreshHome(){try{if($('#oRes')&&!HS.q)fillHome();}catch(e){}}
const GP_IC={lock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  hand:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12.5V6.8a1.4 1.4 0 0 1 2.8 0V11M10.8 10.5V5.4a1.4 1.4 0 0 1 2.8 0v5M13.6 10.5V6.4a1.4 1.4 0 0 1 2.8 0v6.1c0 4-2.4 7-6 7-2.5 0-3.8-1.2-5-3.4l-1.6-3c-.5-.9-.2-2 .7-2.4.8-.4 1.7-.1 2.2.6L8 13"/></svg>',
  tune:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l3.5-5.5"/><circle cx="12" cy="16" r="1.2" fill="currentColor"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 12.5 4 4 8-9"/></svg>'};

/* pinned placement: the lowest fret among the lesson's strings */
function tabOn(m,strings){let b=null;for(const s of strings){const f=m-OPEN[s];if(f>=0&&(!b||f<b.f))b={s,f};}return b||tabPos(m);}

/* ================= lesson 1: hold your guitar =================
   Short staged cards (skippable, can be revisited from the lesson), then straight into playing the open strings. */
const GTRART=(rot,extra='',w=300,h=190,gx=142,gy=100,sc=.105,over='')=>`<svg viewBox="0 0 ${w} ${h}" class="hg-art" aria-hidden="true">${extra}<g transform="translate(${gx},${gy}) rotate(${rot}) scale(${sc}) translate(-800,-1000)"><path d="${GUITAR_D}" fill="var(--ink)" fill-rule="evenodd"/></g>${over}</svg>`;
function tabArt(marks){const rows=['e','B','G','D','A','E'];let o='';rows.forEach((r,k)=>{const y=26+k*26,s=k+1;
    o+=`<text x="26" y="${y+4}" text-anchor="end" font-size="12" fill="var(--ink-3)">${s}</text><text x="44" y="${y+4}" text-anchor="middle" font-size="13" font-weight="600" fill="var(--ink)">${r}</text>
      <line x1="58" y1="${y}" x2="288" y2="${y}" stroke="var(--ink)" stroke-opacity="${.35+k*.09}" stroke-width="${.8+k*.42}"/>`;});
  if(marks)marks.forEach(([k,x])=>{const y=26+k*26;o+=`<circle cx="${x}" cy="${y}" r="9.5" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.4"/><text x="${x}" y="${y+4.2}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">0</text>`;});
  return `<svg viewBox="0 0 300 180" class="hg-art" aria-hidden="true">${o}</svg>`;}
const HOLD_STEPS=[
  {t:'Meet your guitar',art:GTRART(90,`${[[289,92,289,58,'tuning pegs'],[214,108,214,150,'neck and frets'],[124,88,124,34,'soundhole'],[70,116,58,166,'body']].map(([x1,y1,x2,y2,l])=>`<path d="M${x1} ${y1}L${x2} ${y2}" stroke="var(--accent)" stroke-width="1.4"/><circle cx="${x1}" cy="${y1}" r="2.6" fill="var(--accent)"/><text x="${x2}" y="${y2<y1?y2-6:y2+14}" text-anchor="middle" font-size="12" fill="var(--ink-2)">${l}</text>`).join('')}`,340,190,170,100,.17),
    p:['The tuning pegs at the headstock tighten or loosen each string.','Press the strings onto the neck, between the frets, to change the note.','Pluck over the soundhole. The hollow body makes the sound loud.']},
  {t:'Sit down to start',art:`<svg viewBox="0 0 300 196" class="hg-art" aria-hidden="true"><g fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <path d="M118 40v88M118 128h70M188 128v46M124 128v46M118 98h70"/></g><path d="M64 175h172" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
      <path d="M210 40v70" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 5" stroke-linecap="round"/><text x="218" y="78" font-size="12" fill="var(--ink-2)">back straight</text><text x="150" y="190" font-size="12" fill="var(--ink-2)" text-anchor="middle">feet flat on the floor</text></svg>`,
    p:['Use a chair without armrests, with your feet flat on the floor.','Keep your back straight; don’t hunch over the guitar.','Sitting is easier than standing while you learn.']},
  {t:'Rest it on your right leg',art:GTRART(76,`<path d="M30 168c60-18 130-18 196-6" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" opacity=".55"/><text x="40" y="186" font-size="12" fill="var(--ink-2)">your right leg</text>`),
    p:['Rest the guitar’s waist on your right leg, with its back against your body.','The thickest string is nearest the ceiling. Keep the soundhole facing forward; don’t tilt it back to see the strings.','Left-handed guitar? Mirror all of this: it sits on your left leg.']},
  {t:'Point the neck slightly up',art:GTRART(70,`<path d="M142 100H292" stroke="var(--ink-3)" stroke-width="1.4" stroke-dasharray="4 5"/><path d="M268 100A126 126 0 0 0 260.4 56.9" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"/><text x="236" y="122" font-size="12" fill="var(--ink-2)">a little up</text>`),
    p:['Angle the neck a little upward, never down toward the floor.','Your leg and body hold the guitar, so your hands are free to play.']},
  {t:'Your fretting hand',art:`<svg viewBox="0 0 300 190" class="hg-art" aria-hidden="true"><rect x="20" y="44" width="270" height="96" rx="6" fill="var(--surface)" stroke="var(--line)"/>
      ${[80,160,236].map(x=>`<line x1="${x}" y1="44" x2="${x}" y2="140" stroke="var(--ink-3)" stroke-width="3"/>`).join('')}
      ${[0,1,2,3,4,5].map(k=>`<line x1="20" y1="${54+k*15.4}" x2="290" y2="${54+k*15.4}" stroke="var(--ink)" stroke-opacity=".55" stroke-width="${.8+k*.32}"/>`).join('')}
      <circle cx="146" cy="69.4" r="9" fill="var(--accent)"/><path d="M146 30v28" stroke="var(--accent)" stroke-width="1.6" marker-end=""/><text x="146" y="24" font-size="12" fill="var(--ink-2)" text-anchor="middle">fingertip, just behind the fret</text>
      <text x="160" y="160" font-size="12" fill="var(--ink-2)" text-anchor="middle">fret</text><path d="M160 150v-8" stroke="var(--ink-3)" stroke-width="1.4"/><text x="20" y="178" font-size="12" fill="var(--ink-2)">thumb rests behind the neck</text><text x="22" y="38" font-size="11" fill="var(--ink-3)">← headstock</text></svg>`,
    p:['Rest your thumb behind the neck, around the middle.','Curve your fingers and press with the tips, just behind the fret wire.','Keep your fretting-hand nails short.']},
  {t:'Your picking hand',art:`<svg viewBox="0 0 300 190" class="hg-art" aria-hidden="true"><path d="M150 40c34 0 52 16 52 38 0 30-34 64-52 78-18-14-52-48-52-78 0-22 18-38 52-38z" fill="var(--surface)" stroke="var(--ink)" stroke-width="2.6"/>
      <path d="M150 156v22" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/><text x="150" y="30" font-size="12" fill="var(--ink-2)" text-anchor="middle">held between thumb and index finger</text><text x="162" y="182" font-size="12" fill="var(--ink-2)">tip touches the string</text></svg>`,
    p:['Hold the pick between your thumb and the side of your index finger. Keep the hand relaxed.','No pick? Pluck with your thumb.','Pluck over the soundhole.']},
  {t:'Your six strings',art:tabArt(),
    p:['Strings are numbered 1 to 6, from the thinnest (1, high e) to the thickest (6, low E).','In tab, the top line is string 1 and the bottom line is string 6. Fretopia shows them the same way.','A number on a line is the fret to press; 0 means play the string open.']},
];
/* lesson 1, step 3: the open 6th string, how to pluck it and how tab writes it */
const INTRO={open6:[
  {t:'Play the open 6th string',art:GTRART(90,`<text x="150" y="36" text-anchor="middle" font-size="12" fill="var(--ink-2)">string 6: the thickest, nearest the ceiling</text><path d="M200 42L200 84" stroke="var(--accent)" stroke-width="1.4"/>`,340,190,170,100,.17,`<path d="M86 91.4L262 91" stroke="var(--accent)" stroke-width="3" stroke-linecap="round"/>`),
    p:['Pluck the thickest string with nothing on the frets. A string played like this is “open”.','Let it ring. That deep note is E.']},
  {t:'How tab writes it',art:tabArt([[5,110],[5,170],[5,230]]),
    p:['String 6 is the bottom line of the tab.','A 0 on it means: play string 6 open.','Pluck when the ball lands on the note. That’s the whole lesson.']}]};

/* staged cards: skippable, with Back; the last button continues the flow */
function openCards(steps,o={}){let i=0;
  pushScreen(el=>{const st=steps[i],last=i===steps.length-1;
    el.innerHTML=topBar(`<button class="tbtn" data-skip>${last?'':'Skip'}</button>`)+`<div class="hscroll hg"><div class="hg-dots" aria-hidden="true">${steps.map((_,k)=>`<i class="${k<=i?'on':''}"></i>`).join('')}</div>
      <p class="eyebrow">${esc(o.eyebrow||'')}${steps.length>1?` · ${i+1} of ${steps.length}`:''}</p><h1>${st.t}</h1><div class="hg-fig">${st.art}</div><ul class="hg-list">${st.p.map(x=>`<li>${x}</li>`).join('')}</ul></div>
      <div class="hg-btns">${i?'<button class="btn" data-prev>Back</button>':''}<button class="btn pri" data-nx>${last?esc(o.final||'Done'):'Next'}</button></div>`;
    wireBack(el);const go=k=>{i=k;el.render();el.querySelector('.hscroll').scrollTop=0;};
    const sk=el.querySelector('[data-skip]');if(sk)sk.onclick=()=>go(steps.length-1);
    const pv=el.querySelector('[data-prev]');if(pv)pv.onclick=()=>go(i-1);
    el.querySelector('[data-nx]').onclick=()=>{if(!last)return go(i+1);popScreen();if(o.onDone)setTimeout(o.onDone,250);};});}
function openHoldGuide(){openCards(HOLD_STEPS,{eyebrow:'How to hold your guitar',final:'Done',onDone:()=>{GPath.complete('gp-hold');refreshHome();}});}

/* ================= tuner: one string at a time =================
   The open string's pitch from the mic (YIN), folded to the nearest octave so a ringing harmonic doesn't mislead.
   In tune = within ±7 cents for 0.8 s of sounding. Tighten the peg to raise the note, loosen to lower it. */
const TUNE_MIDI=[40,45,50,55,59,64];
function openTuner(strings,o={}){let k=0,okT=0,lastT=0,c=null,raf=0,ours=false,fin=false;const tuned=new Set();
  const hz=m=>440*Math.pow(2,(m-69)/12),cur=()=>strings[k],name=s=>GP_STR[s],num=s=>6-s;
  const el=pushScreen(el=>{const s=cur();
    el.innerHTML=topBar(`<button class="tbtn" data-skip>${fin?'':'Skip'}</button>`)+`<div class="hscroll hg tn">
      <p class="eyebrow">Tuning${strings.length>1?` · ${tuned.size} of ${strings.length} done`:''}</p><h1>${esc(o.title||'Tune your guitar')}</h1>
      ${strings.length>1?`<div class="tn-chips">${strings.map(x=>`<span class="${tuned.has(x)?'ok':x===s&&!fin?'on':''}">${num(x)} · ${name(x)}</span>`).join('')}</div>`:''}
      <div class="tn-box"><div class="tn-note"><b>${fin?'✓':name(s)}</b><small>${fin?'In tune':`string ${num(s)} · play it open`}</small></div>
        <div class="tn-meter" aria-hidden="true"><i class="tn-zone"></i>${[-50,-25,0,25,50].map(v=>`<em style="left:${50+v}%"></em>`).join('')}<span class="tn-needle"></span></div>
        <div class="tn-scale"><span>low</span><span>in tune</span><span>high</span></div>
        <p class="tn-msg" aria-live="polite">${fin?'Lovely.':'Pluck the open string and let it ring.'}</p></div>
      <ul class="hg-list"><li>Too low? Tighten its tuning peg a little to raise the note.</li><li>Too high? Loosen it a little.</li><li>Turn slowly and pluck again. Small turns go a long way.</li></ul></div>
      <div class="hg-btns">${fin?'':'<button class="btn" data-hear>Hear it</button>'}<button class="btn pri" data-nx>${fin?esc(o.next?'Next: '+o.next:'Done'):'Skip this string'}</button></div>`;
    wireBack(el,()=>{stop();popScreen();});
    const sk=el.querySelector('[data-skip]');if(sk)sk.onclick=()=>{fin=true;stop();el.render();};
    const hr=el.querySelector('[data-hear]');if(hr)hr.onclick=()=>{ac();guitarNote(TUNE_MIDI[cur()],.42,0,2.2);};
    el.querySelector('[data-nx]').onclick=()=>{if(fin){popScreen();if(o.onDone)setTimeout(o.onDone,250);return;}advance();};
    el.cleanup=stop;});
  function stop(){cancelAnimationFrame(raf);raf=0;if(ours){Mic.stop();ours=false;}}
  function advance(){k++;okT=0;c=null;if(k>=strings.length){fin=true;stop();chime();try{buzz([8,30,8]);}catch(e){}}el.render();}
  function ui(msg,cents){const n=el.querySelector('.tn-needle'),m=el.querySelector('.tn-msg');if(!n)return;
    if(cents==null){n.style.opacity=.25;}else{n.style.opacity=1;n.style.left=(50+Math.max(-50,Math.min(50,cents)))+'%';n.classList.toggle('ok',Math.abs(cents)<=7);}
    if(m&&msg)m.textContent=msg;}
  function loop(t){raf=requestAnimationFrame(loop);if(fin)return;const r=Mic.read(),dt=lastT?Math.min(.1,(t-lastT)/1000):0;lastT=t;
    if(!r||!r.freq){ui(okT>0?'Keep it ringing…':'Pluck the open '+name(cur())+' string and let it ring.',c);return;}
    let cents=1200*Math.log2(r.freq/hz(TUNE_MIDI[cur()]));cents=((cents+600)%1200+1200)%1200-600;c=c==null?cents:c*.6+cents*.4;
    if(Math.abs(c)<=7){okT+=dt;ui(okT>.5?'Hold it…':'Nearly there',c);if(okT>=.8){tuned.add(cur());chime();try{buzz(8);}catch(e){}ui('In tune!',c);setTimeout(advance,650);okT=-99;}}
    else{okT=Math.max(0,okT);ui(c<0?`Too low by ${Math.round(-c)} cents. Tighten the peg a little.`:`Too high by ${Math.round(c)} cents. Loosen the peg a little.`,c);}}
  (async()=>{if(!Mic.active){const ok=await Mic.start();if(!ok){const m=el.querySelector('.tn-msg');if(m)m.textContent=micWhy()+' You can tune with any tuner, then skip.';return;}ours=true;}raf=requestAnimationFrame(loop);})();}
