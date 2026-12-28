// Older Android WebView check: the built app must parse and run on Chrome 83 (Android 11's
// factory WebView). Every script in index.html and sw.js is parsed as ES2020, and calls to
// built-in methods added after Chrome 83 are reported.
//
// Run: npm i --no-save acorn@8 acorn-walk@8 && node tests/webview_compat_test.js   (build first)
const fs=require('fs'),path=require('path');
let acorn,walk;
try{acorn=require('acorn');walk=require('acorn-walk');}
catch(e){console.error('acorn is missing: npm i --no-save acorn@8 acorn-walk@8');process.exit(2);}
const ROOT=path.join(__dirname,'..');
// Methods and globals newer than Chrome 83, with the version that added them.
const METHODS={at:92,replaceAll:85,findLast:97,findLastIndex:97,hasOwn:93,toSorted:110,toReversed:110,toSpliced:110,with:110,groupBy:117};
const GLOBALS={structuredClone:98,WeakRef:84,FinalizationRegistry:84,AggregateError:85};
// Names that a local object in this app could also use with no harm: ignore when the receiver is not a builtin.
const SAFE_RECEIVER=/^(GuitarClock|Map|Set|Ear|Player|Hear|Mic|Parts|Practice|S)$/;
function scripts(html){const out=[];const re=/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;let m;
  while((m=re.exec(html)))if(m[1].trim())out.push(m[1]);return out;}
const files=[['index.html',scripts(fs.readFileSync(path.join(ROOT,'index.html'),'utf8'))],['sw.js',[fs.readFileSync(path.join(ROOT,'sw.js'),'utf8')]]];
let bad=0;
for(const [name,list] of files)list.forEach((code,i)=>{
  let ast;
  try{ast=acorn.parse(code,{ecmaVersion:2020,sourceType:'script',allowHashBang:true});}
  catch(e){bad++;const line=code.split('\n')[e.loc.line-1]||'';
    console.log(`FAIL ${name} script ${i+1}: not ES2020 at line ${e.loc.line}: ${e.message}\n     ${line.slice(Math.max(0,e.loc.column-60),e.loc.column+60)}`);return;}
  walk.simple(ast,{
    CallExpression(n){const c=n.callee;if(c.type!=='MemberExpression'||c.computed)return;const k=c.property.name;
      if(!Object.prototype.hasOwnProperty.call(METHODS,k))return;if(c.object.type==='Identifier'&&SAFE_RECEIVER.test(c.object.name))return;
      if(k==='with'&&n.arguments.length!==2)return;
      bad++;console.log(`FAIL ${name} script ${i+1}: .${k}() needs Chrome ${METHODS[k]} (offset ${n.start}): ${code.slice(n.start,n.start+80)}`);},
    Identifier(n){if(Object.prototype.hasOwnProperty.call(GLOBALS,n.name)){bad++;console.log(`FAIL ${name} script ${i+1}: ${n.name} needs Chrome ${GLOBALS[n.name]}`);}}
  });
});
console.log(bad?`\n${bad} problem(s): the app would not load on Android 11's built-in WebView`:'PASS  all scripts parse as ES2020 and use only built-ins available in Chrome 83');
process.exit(bad?1:0);
