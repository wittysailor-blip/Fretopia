/* ================= how to hold a chord =================
   Every chord diagram shows which finger goes where (1 index, 2 middle, 3 ring, 4 little), which strings ring
   open (o) and which not to play (x), and a bar for barre chords. Tap any chord name in the player or on a song
   to see it large with plain steps and hear it. Strings in diagrams run low E (left) to high e (right), as on
   every chord chart; frets go down the page.                                                                */
const CHORD_FINGERS={E:[0,2,3,1,0,0],Em:[0,2,3,0,0,0],A:[-1,0,1,2,3,0],Am:[-1,0,2,3,1,0],D:[-1,-1,0,1,3,2],Dm:[-1,-1,0,2,3,1],G:[2,1,0,0,0,3],C:[-1,3,2,0,1,0],
  Fmaj7:[-1,-1,3,2,1,0],F:[1,3,4,2,1,1],E7:[0,2,0,1,0,0],A7:[-1,0,2,0,3,0],D7:[-1,-1,0,2,1,3],G7:[3,2,0,0,0,1],C7:[-1,3,2,4,1,0],B7:[-1,2,1,3,0,4],
  Am7:[-1,0,2,0,1,0],Em7:[0,2,0,0,0,0],Dsus4:[-1,-1,0,1,3,4],Asus2:[-1,0,1,2,0,0],Bm:[-1,1,3,4,2,1],Bm7:[-1,2,0,3,0,4],'F#m':[1,3,4,1,1,1],Cadd9:[-1,2,1,0,3,0],Gsus4:[2,3,0,0,1,4]};
/* barre: [fret, from string, to string] (0 = low E) */
const CHORD_BARRE={F:[1,0,5],Bm:[2,1,5],'F#m':[2,0,5]};
const STR_NAME=['low E','A','D','G','B','high e'],FINGER_NAME=['','index','middle','ring','little'];
const ordn=n=>n+(n===1?'st':n===2?'nd':n===3?'rd':'th');
function chordBase(sh){const fr=sh.filter(f=>f>0);return fr.length&&Math.max(...fr)>4?Math.min(...fr):1;}

/* canvas diagram used inside the player (replaces the plain one) */
function drawDiagram(g,cx,top,w,h,name,main){const sh=CHORD_SHAPES[name];if(!sh)return;const fg=CHORD_FINGERS[name],bar=CHORD_BARRE[name],x0=cx-w/2,lab=main?22:16,y0=top+lab+20,gw=w,gh=h-lab-14,sx=gw/5,fy=gh/4,base=chordBase(sh);
  const ink=main?INKC:'#A1A1A6';g.fillStyle=ink;g.font=`600 ${main?17:13}px ${FONT}`;g.textAlign='center';g.textBaseline='alphabetic';g.fillText(name,cx,top+lab-4);
  g.strokeStyle=main?'rgba(17,17,19,.55)':'rgba(17,17,19,.28)';g.lineWidth=1;for(let i=0;i<6;i++){g.beginPath();g.moveTo(x0+i*sx,y0);g.lineTo(x0+i*sx,y0+gh);g.stroke();}
  for(let f=0;f<=4;f++){g.lineWidth=f===0&&base===1?3:1;g.beginPath();g.moveTo(x0,y0+f*fy);g.lineTo(x0+gw,y0+f*fy);g.stroke();}
  if(base>1){g.fillStyle=ink;g.font=`500 10px ${FONT}`;g.textAlign='right';g.textBaseline='middle';g.fillText(base+'fr',x0-4,y0+fy*.5);}
  const r=Math.min(sx,fy)*(main?.4:.34);
  if(bar){const y=y0+(bar[0]-base+.5)*fy;g.fillStyle=ink;rr(g,x0+bar[1]*sx-r,y-r,(bar[2]-bar[1])*sx+2*r,2*r,r);g.fill();}
  sh.forEach((f,i)=>{const x=x0+i*sx;g.fillStyle=ink;g.strokeStyle=ink;g.lineWidth=1.2;
    if(f<0){const q=sx*.16;g.beginPath();g.moveTo(x-q,y0-12-q);g.lineTo(x+q,y0-12+q);g.moveTo(x+q,y0-12-q);g.lineTo(x-q,y0-12+q);g.stroke();}
    else if(f===0){g.beginPath();g.arc(x,y0-12,sx*.15,0,6.283);g.stroke();}
    else{const y=y0+(f-base+.5)*fy;g.beginPath();g.arc(x,y,r,0,6.283);g.fill();
      if(main&&fg&&fg[i]>0&&r>=4){g.fillStyle='#fff';g.font=`700 ${Math.max(8,Math.round(r*1.35))}px ${FONT}`;g.textAlign='center';g.textBaseline='middle';g.fillText(String(fg[i]),x,y+.5);}}});}

/* a crisp SVG diagram for sheets and lists */
function chordSVG(name,W=150,shape=null){
  const sh=shape||CHORD_SHAPES[name];if(!sh)return'';
  const fg=shape?[]:CHORD_FINGERS[name]||[],bar=!shape&&CHORD_BARRE[name],base=chordBase(sh);
  const pad=Math.max(shape&&base>1?(base>=10?31:25):12,W*.15),top=30,sx=(W-2*pad)/5,fy=sx*1.15,H=top+fy*4+26,r=sx*.36,x=i=>pad+i*sx,y=f=>top+(f-base+.5)*fy;let o='';
  for(let i=0;i<6;i++)o+=`<line x1="${x(i)}" y1="${top}" x2="${x(i)}" y2="${top+fy*4}" stroke="#111113" stroke-opacity=".5" stroke-width="${1+(5-i)*.18}"/>`;
  for(let f=0;f<=4;f++)o+=`<line x1="${pad}" y1="${top+f*fy}" x2="${W-pad}" y2="${top+f*fy}" stroke="#111113" stroke-opacity="${f===0&&base===1?1:.35}" stroke-width="${f===0&&base===1?4:1}"/>`;
  if(base>1)o+=`<text x="${pad-(shape?9:6)}" y="${top+fy*.5+4}" text-anchor="end" font-size="11" fill="#5F5F64">${base}fr</text>`;
  if(bar)o+=`<rect x="${x(bar[1])-r}" y="${y(bar[0])-r}" width="${(bar[2]-bar[1])*sx+2*r}" height="${2*r}" rx="${r}" fill="#111113"/>`;
  sh.forEach((f,i)=>{if(f<0)o+=`<path d="M${x(i)-5} ${top-17}l10 10m0-10l-10 10" stroke="#111113" stroke-width="1.6"/>`;else if(f===0)o+=`<circle cx="${x(i)}" cy="${top-12}" r="5" fill="none" stroke="#111113" stroke-width="1.5"/>`;
    else o+=`<circle cx="${x(i)}" cy="${y(f)}" r="${r}" fill="#111113"/>`+(fg[i]>0?`<text x="${x(i)}" y="${y(f)+r*.42}" text-anchor="middle" font-size="${Math.round(r*1.15)}" font-weight="700" fill="#fff">${fg[i]}</text>`:'');});
  ['E','A','D','G','B','e'].forEach((s,i)=>o+=`<text x="${x(i)}" y="${H-6}" text-anchor="middle" font-size="11" fill="#8E8E93">${s}</text>`);
  return `<svg class="chsvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(name)} chord diagram${shape?', low to high '+shape.map(f=>f<0?'mute':f).join(', '):''}">${o}</svg>`;}

/* plain steps: which finger, which fret, which string; what not to play; where to strum from */
function chordSteps(name){const sh=CHORD_SHAPES[name],fg=CHORD_FINGERS[name]||[],bar=CHORD_BARRE[name];if(!sh)return[];const out=[];
  if(bar)out.push(`Lay your index finger flat across the ${ordn(bar[0])} fret, from the ${STR_NAME[bar[1]]} string to the high e string.`);
  const byFinger={};sh.forEach((f,i)=>{if(f>0&&fg[i]>0&&!(bar&&fg[i]===1&&f===bar[0]))(byFinger[fg[i]]=byFinger[fg[i]]||[]).push([i,f]);});
  Object.keys(byFinger).sort().forEach(k=>{const L=byFinger[k];out.push(`${FINGER_NAME[k][0].toUpperCase()+FINGER_NAME[k].slice(1)} finger (${k}): ${L.map(([i,f])=>`${ordn(f)} fret of the ${STR_NAME[i]} string`).join(', and ')}.`);});
  sh.forEach((f,i)=>{if(f>0&&!fg[i])out.push(`${ordn(f)} fret of the ${STR_NAME[i]} string.`);});
  const open=sh.map((f,i)=>f===0?STR_NAME[i]:null).filter(Boolean),mute=sh.map((f,i)=>f<0?STR_NAME[i]:null).filter(Boolean);
  if(open.length)out.push(`Let ${open.join(', ')} ring open.`);
  const first=sh.findIndex(f=>f>=0);out.push(mute.length?`Don’t play ${mute.join(' or ')}: start your strum on the ${STR_NAME[first]} string.`:'Strum all six strings.');
  out.push('Press just behind the fret with your fingertips, so the strings next to them still ring.');return out;}

function playChordSound(name){ac();const sh=CHORD_SHAPES[name];if(!sh)return;sh.map((f,i)=>f<0?null:OPEN[i]+f).filter(x=>x!=null).forEach((m,i)=>guitarNote(m,.32,i*.045,1.6));}

/* the big card: diagram, steps, hear it, and the other chords of the song */
function openChordSheet(name,list){if(!CHORD_SHAPES[name])return;const L=list&&list.length?list:[name];let i=Math.max(0,L.indexOf(name));
  const show=()=>{const nm=L[i];sheet(`<span class="grab"></span><p class="eyebrow">How to play</p><div class="chcard"><div class="chhead"><h2>${esc(nm)}</h2><button class="btn ic" id="chHear">${IC.ear}<span>Hear it</span></button></div>
      <div class="chbody">${chordSVG(nm,190)}<ol class="chsteps">${chordSteps(nm).map(s=>`<li>${esc(s)}</li>`).join('')}</ol></div>
      <p class="fine" style="text-align:left">Numbers are fingers: 1 index, 2 middle, 3 ring, 4 little. o rings open, x is not played. Strings run thickest (low E) on the left to thinnest (high e) on the right.</p></div>
      ${L.length>1?`<div class="chnav">${L.map((c,k)=>`<button class="opt" data-k="${k}" aria-pressed="${k===i}">${esc(c)}</button>`).join('')}</div>`:''}
      <div class="btns"><button class="btn pri" id="chDone">Got it</button></div>`);
    $('#chHear').onclick=()=>playChordSound(nm);$('#chDone').onclick=closeSheet;
    $('#sheet').onclick=e=>{const b=e.target.closest('[data-k]');if(b){i=+b.dataset.k;show();}else if(e.target.id==='sheet')closeSheet();};};
  show();}

/* the chords of a song, as small tappable diagrams */
function chordStrip(names,label='Chords in this song',compact){const L=[...new Set(names)].filter(n=>CHORD_SHAPES[n]);if(!L.length)return'';
  if(compact)return `<div class="chstrip compact" data-chords="${esc(L.join('|'))}"><small>${label}</small>${L.map(n=>`<button class="chmini" data-chord="${esc(n)}" aria-label="How to play ${esc(n)}"><b>${esc(n)}</b></button>`).join('')}</div>`;
  return `<div class="chstrip" data-chords="${esc(L.join('|'))}"><small>${label} · tap to learn</small><div>${L.map(n=>`<button class="chmini" data-chord="${esc(n)}">${chordSVG(n,84)}<b>${esc(n)}</b></button>`).join('')}</div></div>`;}
document.addEventListener('click',e=>{const b=e.target.closest('.chmini[data-chord]');if(!b)return;const strip=b.closest('[data-chords]');const L=strip?strip.dataset.chords.split('|'):[b.dataset.chord];
  if(typeof Player!=='undefined'&&Player.running&&$('#player'))Player.pause();openChordSheet(b.dataset.chord,L);});
