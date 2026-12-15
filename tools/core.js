// Loads the game's own code out of index.html, so the level tools and the page share one set of rules.
const fs=require('fs'), path=require('path');

const HTML=path.join(__dirname,'..','index.html');
const src=fs.readFileSync(HTML,'utf8');

function between(s,a,b){
  const i=s.indexOf(a), j=s.indexOf(b,i);
  if(i<0||j<0) throw new Error('index.html is missing '+a+' … '+b);
  return s.slice(i,j);
}
const load=(a,b,names)=>new Function(between(src,a,b)+'\nreturn {'+names+'};')();

const rng=load('function hash32','/* LEVELS-SHARED-BEGIN','hash32,seeded');
const shared=load('/* LEVELS-SHARED-BEGIN */','/* LEVELS-SHARED-END */','PACK,unpack,hardLevel,INTROS');
const SlideCore=load('/* SLIDE-CORE-BEGIN */','/* SLIDE-CORE-END */','SlideCore').SlideCore;
const opt=(a,b,n)=>src.includes(a) ? load(a,b,n)[n] : null;
const EscapeCore=opt('/* ESCAPE-CORE-BEGIN */','/* ESCAPE-CORE-END */','EscapeCore');
const BallCore=opt('/* BALL-CORE-BEGIN */','/* BALL-CORE-END */','BallCore');
const FlowCore=opt('/* FLOW-CORE-BEGIN */','/* FLOW-CORE-END */','FlowCore');

// the writing side of the page's unpack(): values go in as (value, radix) pairs, in the order they're read
function packer(){
  const vals=[];
  return {
    put(v,r){
      if(!Number.isInteger(v) || v<0 || v>=r) throw new Error('pack: '+v+' out of 0..'+(r-1));
      vals.push([v,r]); return this;
    },
    toString(){
      let n=0n;
      for(let i=vals.length-1;i>=0;i--) n=n*BigInt(vals[i][1])+BigInt(vals[i][0]);
      let s='';
      do{ s+=shared.PACK[Number(n%91n)]; n/=91n; }while(n>0n);
      return s;
    }
  };
}

// replace one game's LEVELS block in index.html
function writeLevels(game,body){
  const cur=fs.readFileSync(HTML,'utf8'), a='/* LEVELS-BEGIN '+game+' */', b='/* LEVELS-END '+game+' */';
  const i=cur.indexOf(a), j=cur.indexOf(b);
  if(i<0||j<0) throw new Error('index.html is missing the '+game+' LEVELS block');
  fs.writeFileSync(HTML, cur.slice(0,i+a.length)+'\n'+body+'\n'+cur.slice(j));
}

module.exports={ HTML, src, between, SlideCore, EscapeCore, BallCore, FlowCore,
  hash32:rng.hash32, seeded:rng.seeded, ...shared, packer, writeLevels };
