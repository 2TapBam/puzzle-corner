// Loads the game's own code out of index.html, so the level tools and the page share one set of rules.
const fs=require('fs'), path=require('path');

const HTML=path.join(__dirname,'..','index.html');
const src=fs.readFileSync(HTML,'utf8');

function between(s,a,b){
  const i=s.indexOf(a), j=s.indexOf(b,i);
  if(i<0||j<0) throw new Error('index.html is missing '+a+' … '+b);
  return s.slice(i,j);
}

const rng=new Function(between(src,'function hash32','/* ---------- haptics')+'\nreturn {hash32,seeded};')();
const SlideCore=new Function(between(src,'/* SLIDE-CORE-BEGIN */','/* SLIDE-CORE-END */')+'\nreturn SlideCore;')();

module.exports={ HTML, src, between, SlideCore, hash32:rng.hash32, seeded:rng.seeded };
