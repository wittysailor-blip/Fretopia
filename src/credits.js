/* ================= credits and licences =================
   Everything the app ships that someone else made, with the licence it comes under. Reachable from Home and the Lab
   on every screen size (the desktop intro panel, which also names some of these, is hidden on phones).
   Keep this in step with README.md's Credits section when an asset or library is added. */
const CREDITS_LIST=[
  {h:'Sounds',items:[
    {b:'Guitar notes',s:'Recordings from the University of Iowa Electronic Music Studios, edited by Nicholas Brosowsky (tonejs-instruments).',lic:'CC BY 3.0',url:'https://creativecommons.org/licenses/by/3.0/',src:'https://github.com/nbrosowsky/tonejs-instruments'},
    {b:'Backing tracks',s:'When the Saints Go Marching In, Greensleeves and Auld Lang Syne are traditional tunes. Fretopia arranged them and played them with FluidSynth and the FluidR3 GM soundfont by Frank Wen.',lic:'Tunes: public domain · FluidR3 GM soundfont: MIT licence'},
    {b:'Lesson voice',s:'Spoken with the Kokoro-82M text-to-speech model.',lic:'Apache License 2.0',url:'https://www.apache.org/licenses/LICENSE-2.0'}]},
  {h:'Songs',items:[
    {b:'Our cover recordings',s:'Tumi Suwa Jetiya (Zubeen Garg), Something (George Harrison, The Beatles) and The Trip (Still Corners), played and recorded at home by the Fretopia team. The songs belong to their writers and publishers.'},
    {b:'Songs from YouTube',s:'Videos play in YouTube’s own player and stay with their owners. Fretopia adds chord charts only, never lyrics.'},
    {b:'Song library',s:'Rhymes, folk, festive and classical melodies are public domain. MIDI files you import stay on your device.'}]},
  {h:'Type and pictures',items:[
    {b:'Inter',s:'© The Inter Project Authors.',lic:'SIL Open Font License 1.1',file:'fonts/OFL-Inter.txt'},
    {b:'Illustrations, guitar renders and lesson photos',s:'Made by Fretopia.'}]},
  {h:'Software',items:[
    {b:'Android app',s:'AndroidX and the Kotlin standard library, © Google and JetBrains.',lic:'Apache License 2.0',url:'https://www.apache.org/licenses/LICENSE-2.0',android:true}]}];

function openCredits(){pushScreen(el=>{
  const item=x=>`<div class="row cr-row"><span class="t"><b>${esc(x.b)}</b><small>${esc(x.s)}</small>${x.lic||x.src?`<span class="cr-lic">${x.lic?(x.url?`<a class="lnk" href="${x.url}" target="_blank" rel="noopener">${esc(x.lic)}</a>`:x.file?`<button class="lnk" data-crfile="${x.file}">${esc(x.lic)}</button>`:esc(x.lic)):''}${x.src?` · <a class="lnk" href="${x.src}" target="_blank" rel="noopener">Source</a>`:''}</span>`:''}</span></div>`;
  el.innerHTML=topBar()+`<div class="hscroll"><header class="h-head"><h1>Credits & licences</h1><p>The people and projects behind the sounds, songs and type in Fretopia. Thank you.</p></header>
    ${CREDITS_LIST.map(g=>{const L=g.items.filter(x=>!x.android||NATIVE);return L.length?`<h3 class="sh">${esc(g.h)}</h3><div class="list">${L.map(item).join('')}</div>`:'';}).join('')}
    <p class="fine">Fretopia ${esc(typeof APP_V!=='undefined'?String(APP_V):'')}</p></div>`;
  wireBack(el);
  el.querySelector('.hscroll').onclick=async e=>{const b=e.target.closest('[data-crfile]');if(!b)return;
    let t='';try{t=await(await fetch(b.dataset.crfile)).text();}catch(_){t='The licence text ships with the app as '+b.dataset.crfile+'.';}
    sheet(`<h2>${esc(b.textContent)}</h2><pre class="cr-pre">${esc(t)}</pre><div class="btns"><button class="btn pri" data-close>Done</button></div>`);
    $('#sheet').onclick=ev=>{if(ev.target.id==='sheet'||ev.target.closest('[data-close]'))closeSheet();};};});}
