/* ================= guitar path: from one string to six =================
   The guitar lessons as one path, easiest first. Lesson 1 starts with how to hold the guitar, then the open strings.
   Then real songs on one string, two strings, three, all six, then chords. Each unit brings one more string into play.
   Lessons unlock in order (one star opens the next), but nothing is walled off: a locked lesson asks "Jump ahead?". */
const GP_STR=['E','A','D','G','B','e'];  // app string index 0 = 6th string (low E) .. 5 = 1st string (high e)
/* a library melody pinned to given strings: base = the MIDI note of Sa */
const gpMel=(id,from,title,by,base,strings,o={})=>({id,from,title,by,base,strings,...o});
const GPATH=[
  {id:'start',n:1,title:'Get started',sub:'Hold your guitar, then your first sounds',strings:[0,1,2,3,4,5],open:true,
    lessons:[{ref:'g-open',guide:'hold',title:'Hold your guitar',by:'Posture and hands, then the six open strings'}]},
  {id:'one',n:2,title:'One string',sub:'Real songs on just the thinnest string',strings:[5],
    lessons:[{ref:'g-first',strings:[5],title:'First notes',by:'E, F and G on the e string'},
      gpMel('gp-sa1',null,'Sa Re Ga Ma Pa','Sargam on the e string · frets 0 to 7',64,[5],{notes:'S R G m P:2 _ P m G R S:2',bpm:72}),
      gpMel('gp-hotcross','hotcross','Hot Cross Buns','Your first song · frets 0, 2 and 4',64,[5]),
      gpMel('gp-mary','mary','Mary Had a Little Lamb','Frets 0, 2, 4 and 7',64,[5]),
      gpMel('gp-ode1','ode','Ode to Joy','Beethoven, on one string',64,[5])]},
  {id:'two',n:3,title:'Two strings',sub:'Add the B string and more songs open up',strings:[4,5],
    lessons:[gpMel('gp-b','','Meet the B string','C and D on the B string, then on to e',60,[4,5],{notes:'S R G m P:2 _ P m G R S:2',bpm:72}),
      gpMel('gp-twinkle','twinkle','Twinkle Twinkle Little Star','On the B and e strings',60,[4,5]),
      gpMel('gp-jingle','jingle','Jingle Bells','On the B and e strings',60,[4,5]),
      gpMel('gp-saints','saints','When the Saints Go Marching In','On the B and e strings',60,[4,5])]},
  {id:'three',n:4,title:'Three strings',sub:'Add the G string for lower notes',strings:[3,4,5],
    lessons:[gpMel('gp-g','','Meet the G string','G and A on the G string, B and C above',60,[3,4,5],{notes:'.P .D .N S:2 _ S .N .D .P:2',bpm:72}),
      gpMel('gp-bday','bday','Happy Birthday','On the G, B and e strings',60,[3,4,5]),
      gpMel('gp-frere','frere','Frère Jacques','On the G, B and e strings',60,[3,4,5]),
      gpMel('gp-grace','grace','Amazing Grace','On the G, B and e strings',60,[3,4,5])]},
  {id:'six',n:5,title:'All six strings',sub:'Scales across the whole neck',strings:[0,1,2,3,4,5],
    lessons:['g-chromatic','g-cmaj','g-gmaj','g-empenta','g-ampenta','g-spider'].map(ref=>({ref}))},
  {id:'chords',n:6,title:'First chords',sub:'Strum full chords',strings:[0,1,2,3,4,5],chords:true,
    lessons:['c-emg','c-strum','c-gcd','c-ade','c-amcg','c-blues'].map(ref=>({ref}))}];

const GPath={
  _songs:null,
  /* every path lesson as a playable song, in path order (u = its unit) */
  songs(){if(this._songs)return this._songs;if(!LIBRARY)buildLibrary();const cat=catalog('guitar'),out=[];
    for(const u of GPATH)for(const L of u.lessons){let s;
      if(L.ref){const c=cat.find(x=>x.id===L.ref);if(!c)continue;s={...c,title:L.title||c.title,sub:L.by||c.sub,by:L.by||c.by};if(L.strings)s.strings=L.strings;}
      else{const src=L.from?LIBRARY.find(x=>x.id===L.from):null;if(L.from&&!src)continue;
        s={id:L.id,title:L.title,by:L.by,sub:L.by,coll:'path',lvl:1,bpm:L.bpm||(src&&src.bpm)||80,kind:'tab',lib:true,base:L.base,strings:L.strings,notes:L.notes||src.notes};}
      s.gp={unit:u.id,guide:L.guide||null};out.push(s);}
    return this._songs=out;},
  ids(){return new Set(this.songs().map(s=>s.id));},
  unitOf(id){return GPATH.find(u=>u.id===id);},
  /* lesson i opens once lesson i-1 has a star */
  open(i){const L=this.songs();return i<=0||starsOf(L[i-1])>0;},
  next(){const L=this.songs();return L.find(s=>!starsOf(s))||L.find(s=>starsOf(s)<3)||L[0];},
  unitDone(uid){return this.songs().filter(s=>s.gp.unit===uid).every(s=>starsOf(s)>0);},
  /* strings in play once you have reached a unit: the meter fills one more string per unit */
  meter(strings,done){return `<svg class="gp-meter" viewBox="0 0 44 34" aria-hidden="true">${[5,4,3,2,1,0].map((s,k)=>{const on=strings.includes(s),y=3+k*5.6;
    return `<line x1="2" y1="${y}" x2="42" y2="${y}" stroke="${on?(done?'var(--accent)':'var(--ink)'):'var(--line)'}" stroke-width="${(on?1.2:1)+(s<3?.5:0)+(on&&s<3?.3:0)}" stroke-linecap="round"/>`;}).join('')}</svg>`;},
  html(){const L=this.songs();let i=0,h='',cur=this.next();
    for(const u of GPATH){const items=L.filter(s=>s.gp.unit===u.id);if(!items.length)continue;
      const got=items.reduce((a,s)=>a+starsOf(s),0),done=items.every(s=>starsOf(s)>0),started=this.open(i);
      const label=u.chords?'Chords':u.open?'Open strings':u.strings.length===6?'All strings':u.strings.length===1?'1 string':u.strings.length+' strings';
      h+=`<section class="gp-unit${done?' done':''}${started?'':' later'}"><header class="gp-uh"><div><p class="eyebrow">Unit ${u.n} · ${label}</p><h3>${u.title}</h3><p class="gp-sub">${u.sub}</p></div>
        <div class="gp-ur">${this.meter(u.strings,done)}<small>${done?'Done':got+' of '+items.length*3+' ★'}</small></div></header><ol class="gp-nodes">`;
      items.forEach((s,k)=>{const st=starsOf(s),op=this.open(i),isCur=s===cur,state=st?'done':isCur?'cur':op?'open':'lock',x=[0,1,2,1][k%4];
        h+=`<li class="gp-node ${state}" style="--x:${x}"><button data-gp="${esc(s.id)}" aria-label="${esc(s.title)}${state==='lock'?' (locked)':''}"><span class="gp-dot">${
          state==='done'?`<span class="gp-st">${'★'.repeat(st)}${'<i>★</i>'.repeat(3-st)}</span>`:state==='lock'?GP_IC.lock:s.gp.guide?GP_IC.hand:IC.play}</span>
          <span class="gp-t"><b>${esc(s.title)}</b><small>${esc(s.sub)}</small>${isCur?`<em>${st?'Go for 3 stars':i===0?'Start here':'Up next'}</em>`:''}</span></button></li>`;i++;});
      h+=`</ol></section>`;}
    return `<div class="gp">${h}</div>`;},
  tap(id){const L=this.songs(),i=L.findIndex(s=>s.id===id);if(i<0)return;const s=L[i];
    const go=()=>{if(s.gp.guide&&!S.gpHeld)return openHoldGuide(s);Player.open(s,L);};
    if(this.open(i))return go();
    sheet(`<span class="grab"></span><div class="gp-jump"><p class="eyebrow">Jump ahead?</p><h2>${esc(s.title)}</h2><p>The lessons before it build up to this one. You can play it now and come back any time.</p></div>
      <div class="btns"><button class="btn" id="gpNo">Not now</button><button class="btn pri" id="gpGo">Play it</button></div>`);
    $('#gpNo').onclick=closeSheet;$('#gpGo').onclick=()=>{closeSheet();go();};},
  /* after a run: did that finish a unit? Then say which strings it brings in */
  celebrate(song,prev,stars){if(!song||!song.gp||prev>0||stars<1)return;const u=this.unitOf(song.gp.unit);if(!u||!this.unitDone(u.id))return;
    const ix=GPATH.indexOf(u),nu=GPATH[ix+1],sh=$('#sheet .sheet');if(!sh)return;
    const add=nu?nu.strings.filter(s=>!u.strings.includes(s)):[];
    const msg=!nu?'You’ve finished the path. Every song in the library is yours now.':u.open?'Next: real songs on just the e string.':nu.chords?'Next up: your first chords.':
      nu.strings.length===6?'Next: all six strings.':`You’ve unlocked the ${add.map(STR_NAME_GP).join(' and ')} string. More songs open up.`;
    const b=document.createElement('div');b.className='gp-win';b.innerHTML=`${this.meter(nu?nu.strings:u.strings,true)}<div><p class="eyebrow">Unit ${u.n} complete</p><b>${esc(u.title)} · done</b><small>${msg}</small></div>`;
    sh.querySelector('.res-l')?.prepend(b);setTimeout(()=>{try{confetti(sh,1.3);}catch(e){}buzz&&buzz([10,40,10]);},700);}};
const STR_NAME_GP=s=>GP_STR[s];
const GP_IC={lock:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  hand:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12.5V6.8a1.4 1.4 0 0 1 2.8 0V11M10.8 10.5V5.4a1.4 1.4 0 0 1 2.8 0v5M13.6 10.5V6.4a1.4 1.4 0 0 1 2.8 0v6.1c0 4-2.4 7-6 7-2.5 0-3.8-1.2-5-3.4l-1.6-3c-.5-.9-.2-2 .7-2.4.8-.4 1.7-.1 2.2.6L8 13"/></svg>'};

/* pinned placement: the lowest fret among the lesson's strings */
function tabOn(m,strings){let b=null;for(const s of strings){const f=m-OPEN[s];if(f>=0&&(!b||f<b.f))b={s,f};}return b||tabPos(m);}

/* ================= lesson 1: hold your guitar =================
   Short staged cards (skippable, can be revisited from the lesson), then straight into playing the open strings. */
const GTRART=(rot,extra='',w=300,h=190,gx=142,gy=100,sc=.105)=>`<svg viewBox="0 0 ${w} ${h}" class="hg-art" aria-hidden="true">${extra}<g transform="translate(${gx},${gy}) rotate(${rot}) scale(${sc}) translate(-800,-1000)"><path d="${GUITAR_D}" fill="var(--ink)" fill-rule="evenodd"/></g></svg>`;
function tabArt(marks){const rows=['e','B','G','D','A','E'];let o='';rows.forEach((r,k)=>{const y=26+k*26,s=k+1;
    o+=`<text x="26" y="${y+4}" text-anchor="end" font-size="12" fill="var(--ink-3)">${s}</text><text x="44" y="${y+4}" text-anchor="middle" font-size="13" font-weight="600" fill="var(--ink)">${r}</text>
      <line x1="58" y1="${y}" x2="288" y2="${y}" stroke="var(--ink)" stroke-opacity="${.35+k*.09}" stroke-width="${.8+k*.42}"/>`;});
  if(marks)marks.forEach(([k,x])=>{const y=26+k*26;o+=`<circle cx="${x}" cy="${y}" r="9.5" fill="var(--bg)" stroke="var(--ink)" stroke-width="1.4"/><text x="${x}" y="${y+4.2}" text-anchor="middle" font-size="12" font-weight="700" fill="var(--ink)">0</text>`;});
  return `<svg viewBox="0 0 300 180" class="hg-art" aria-hidden="true">${o}</svg>`;}
const HOLD_STEPS=[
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
  {t:'Your first sounds',art:tabArt([[5,92],[4,128],[3,164],[2,200],[1,236],[0,272]]),
    p:['Pluck each string open, one at a time, from the 6th string to the 1st and back.','No fingers on the frets yet. Let each one ring.'],last:true}];
function openHoldGuide(song){let i=0;
  pushScreen(el=>{const st=HOLD_STEPS[i];
    el.innerHTML=topBar(`<button class="tbtn" data-skip>${st.last?'':'Skip'}</button>`)+`<div class="hscroll hg"><div class="hg-dots" aria-hidden="true">${HOLD_STEPS.map((_,k)=>`<i class="${k<=i?'on':''}"></i>`).join('')}</div>
      <p class="eyebrow">Lesson 1 · ${i+1} of ${HOLD_STEPS.length}</p><h1>${st.t}</h1><div class="hg-fig">${st.art}</div><ul class="hg-list">${st.p.map(x=>`<li>${x}</li>`).join('')}</ul></div>
      <div class="hg-btns">${i?'<button class="btn" data-prev>Back</button>':''}<button class="btn pri" data-nx>${st.last?'Play the open strings':'Next'}</button></div>`;
    wireBack(el);const go=k=>{i=k;el.render();el.querySelector('.hscroll').scrollTop=0;};
    const sk=el.querySelector('[data-skip]');if(sk)sk.onclick=()=>go(HOLD_STEPS.length-1);
    const pv=el.querySelector('[data-prev]');if(pv)pv.onclick=()=>go(i-1);
    el.querySelector('[data-nx]').onclick=()=>{if(!st.last)return go(i+1);S.gpHeld=true;saveS();popScreen();Player.open(song,GPath.songs());};});}
