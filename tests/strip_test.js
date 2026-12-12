/* The shipped page has its comments stripped (tools/strip.py). This checks the code itself is untouched:
   the page's scripts are tokenised with acorn before and after stripping, and the token streams must match.
   It also checks no developer references ship. Needs acorn: npm i acorn (NODE_PATH or a local node_modules).
   Run: node tests/strip_test.js */
const {execFileSync}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
let acorn;try{acorn=require('acorn');}catch(e){console.log('SKIP acorn not installed (npm i acorn)');process.exit(0);}
const ROOT=path.join(__dirname,'..'),tmp=path.join(os.tmpdir(),'fretopia-full.html');
execFileSync('python3',[path.join(ROOT,'build.py'),'--keep-comments','--out',tmp]);
const full=fs.readFileSync(tmp,'utf8'),shipped=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
let fails=0;const check=(ok,msg)=>{console.log((ok?'PASS ':'FAIL ')+msg);if(!ok)fails++;};
const scripts=h=>[...h.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const tokens=src=>{const out=[];for(const t of acorn.tokenizer(src,{ecmaVersion:'latest',sourceType:'script',allowHashBang:true}))
  out.push(t.type.label+':'+(t.value===undefined?'':typeof t.value==='object'?String(t.value&&t.value.value!==undefined?t.value.value:t.value):t.value));return out;};
const A=scripts(full),B=scripts(shipped);
check(A.length===B.length&&A.length>0,`same number of scripts (${A.length})`);
for(let k=0;k<Math.min(A.length,B.length);k++){const a=tokens(A[k]),b=tokens(B[k]);let i=0;while(i<a.length&&a[i]===b[i])i++;
  check(a.length===b.length&&i===a.length,`script ${k}: ${a.length} tokens identical`+(i<a.length?` (first difference at token ${i}: ${a[i]} vs ${b[i]})`:''));
  /* automatic semicolon insertion depends on line breaks: every place the original had a break between two tokens, the stripped one must too */
  const nl=src=>{const L=[];let prev=null;for(const t of acorn.tokenizer(src,{ecmaVersion:'latest'})){if(prev)L.push(/\n/.test(src.slice(prev.end,t.start))?1:0);prev=t;}return L;};
  const x=nl(A[k]),y=nl(B[k]);check(x.every((v,i)=>!v||y[i]),`script ${k}: every line break between tokens is kept`);}
check(!/\/\*[\s\S]*?\*\//.test(shipped.replace(/`[^`]*`/g,'').replace(/<script[\s\S]*?<\/script>/g,'')),'no CSS or HTML-level block comments left');
const dev=['Yousician','PlayChord','Duolingo','Strava','Melodics','_SPEC.md','.md`','reverse engineer'].filter(w=>shipped.includes(w));
check(!dev.length,`no developer references ship (${dev.join(', ')||'none'})`);
check(shipped.length<full.length*.95,`smaller (${full.length} -> ${shipped.length} bytes)`);
console.log(fails?`\n${fails} failed`:'\nall passed');process.exit(fails?1:0);
