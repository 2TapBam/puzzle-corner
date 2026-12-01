// Slide Out levels: exact solver numbers (relocations, chain depth, traps), and a search that edits
// boards until those numbers hit the target for the level.
//   node tools/slide.js one <level> [seconds]           search one level, print its numbers
//   node tools/slide.js sample [seconds] [out] [from]   20 levels per band, 4 at a time, JSON lines
// the numbers themselves (relocations, chain depth, traps) come from slide-fast.js
const {SlideCore:C, seeded}=require('./core');
const F=require('./slide-fast');

// every orientation of every shape, in a fixed order; the page builds the same list to decode levels
const ORIENTS=[];
for(const name in C.ORIENTS) C.ORIENTS[name].forEach(o=>ORIENTS.push({name, cells:o.cells, w:o.w, h:o.h}));
const ORIENT_ID=new Map(ORIENTS.map((o,i)=>[o.name+':'+o.cells.join(';'),i]));
const oid=(name,cells)=>ORIENT_ID.get(name+':'+cells.join(';'));

/* ---------- boards ----------
   spec = {W,H,gates:[{side,start,len,color}], blocks:[{o,color,axis,ice,x,y}]}   o = index into ORIENTS */
function toL(spec){
  const L={W:spec.W,H:spec.H,gates:spec.gates.map(g=>({...g}))};
  L.blocks=spec.blocks.map(b=>{ const o=ORIENTS[b.o]; return {cells:o.cells,w:o.w,h:o.h,color:b.color,axis:b.axis,ice:b.ice||0}; });
  L.start=spec.blocks.map(b=>b.y*spec.W+b.x);
  return L;
}
const clone=spec=>({W:spec.W,H:spec.H,gates:spec.gates.map(g=>({...g})),blocks:spec.blocks.map(b=>({...b}))});
function occOf(spec,skip){
  const occ=new Int16Array(spec.W*spec.H);
  spec.blocks.forEach((b,i)=>{ if(i===skip) return; for(const [cx,cy] of ORIENTS[b.o].cells) occ[(b.y+cy)*spec.W+b.x+cx]=i+1; });
  return occ;
}
function freeAt(spec,occ,o,x,y){
  const s=ORIENTS[o];
  if(x<0||y<0||x+s.w>spec.W||y+s.h>spec.H) return false;
  for(const [cx,cy] of s.cells) if(occ[(y+cy)*spec.W+x+cx]) return false;
  return true;
}
const filled=spec=>spec.blocks.reduce((n,b)=>n+ORIENTS[b.o].cells.length,0)/(spec.W*spec.H);
const freeCount=spec=>spec.blocks.filter(b=>!b.axis).length;

// colours a block could take at (x,y): a gate it can slide toward that is wide enough for it
function colorsFor(spec,o,axis,x,y){
  const s=ORIENTS[o], out=new Set();
  for(const g of spec.gates){
    const vertWall=g.side==='L'||g.side==='R';
    if(axis===1 && !vertWall) continue;
    if(axis===2 && vertWall) continue;
    if(axis){
      if(vertWall ? (y<g.start||y+s.h>g.start+g.len) : (x<g.start||x+s.w>g.start+g.len)) continue;
    } else if((vertWall?s.h:s.w)>g.len) continue;
    out.add(g.color);
  }
  return [...out];
}

/* ---------- targets ---------- */
const BANDS=[
  {from:1,   to:10,   chain:[1,2], relocs:[0,2],  traps:0, fill:[.55,.72], free:3, size:[[5,5],[5,6]], colors:3},
  {from:11,  to:60,   chain:[2,3], relocs:[2,4],  traps:0, fill:[.7,.82],  free:2, size:[[6,6]],       colors:5},
  {from:61,  to:200,  chain:[3,4], relocs:[4,7],  traps:1, fill:[.8,.88],  free:1, size:[[6,7],[7,7]], colors:6},
  {from:201, to:500,  chain:[4,5], relocs:[6,10], traps:2, fill:[.8,.88],  free:1, size:[[7,7],[7,8]], colors:7},
  {from:501, to:1000, chain:[5,7], relocs:[9,15], traps:3, fill:[.8,.88],  free:0, size:[[7,8],[8,8],[8,9]], colors:8},
];
const bandOf=l=>BANDS.find(b=>l>=b.from&&l<=b.to);
// within a band the aim climbs from the low end of each range to the high end
function targetFor(l){
  const B=bandOf(l), t=(l-B.from)/Math.max(1,B.to-B.from);
  const size=B.size[Math.min(B.size.length-1,Math.floor(t*B.size.length))];
  return {...B, band:BANDS.indexOf(B), aimR:B.relocs[0]+(B.relocs[1]-B.relocs[0])*t, W:size[0], H:size[1]};
}

/* ---------- search ---------- */
const SHAPES=[['I2',6],['I3',4],['I1',1],['O4',1],['L3',1],['I4',1]];
function pick(items,weights,rnd){ let t=0; for(const w of weights) t+=w; let r=rnd()*t; for(let i=0;i<items.length;i++){ r-=weights[i]; if(r<=0) return items[i]; } return items[items.length-1]; }
function randomShape(rnd,W,H){
  for(;;){
    const name=pick(SHAPES.map(s=>s[0]),SHAPES.map(s=>s[1]),rnd), os=C.ORIENTS[name], o=os[(rnd()*os.length)|0];
    if(o.w<=W-2 || o.h<=H-2 || name!=='I4') return oid(name,o.cells);
  }
}
// few, long gates: most blocks get exactly one way out, which is what lets a board jam up
function makeGates(W,H,colors,rnd){
  for(let t=0;t<200;t++){
    const gates=[];
    for(const side of ['T','R','B','L']){
      const len=(side==='T'||side==='B')?W:H, cuts=1+((rnd()*2)|0);
      let p=0;
      for(let k=0;k<cuts && p<len;k++){
        const seg = k===cuts-1 ? len-p : Math.max(2,Math.min(len-p-2, 2+((rnd()*(len-3))|0)));
        if(rnd()<0.85) gates.push({side,start:p,len:seg,color:-1});
        p+=seg;
      }
    }
    if(gates.length<Math.min(colors,4)) continue;
    const pal=[...Array(8).keys()]; for(let i=7;i>0;i--){ const j=(rnd()*(i+1))|0; [pal[i],pal[j]]=[pal[j],pal[i]]; }
    gates.forEach((g,i)=>{ g.color=pal[i%colors]; });
    if(gates.some(a=>gates.some(b=>a!==b&&a.side===b.side&&a.color===b.color&&a.start+a.len===b.start))) continue;
    const order={T:0,R:1,B:2,L:3};
    gates.sort((a,b)=>order[a.side]-order[b.side]||a.start-b.start);
    return gates;
  }
  return null;
}
function newBlock(spec,T,rnd,occ,keepShape){
  for(let t=0;t<40;t++){
    const o=keepShape!=null && rnd()<0.6 ? keepShape : randomShape(rnd,spec.W,spec.H), s=ORIENTS[o];
    const x=(rnd()*(spec.W-s.w+1))|0, y=(rnd()*(spec.H-s.h+1))|0;
    if(!freeAt(spec,occ,o,x,y)) continue;
    let axis = s.w>s.h ? 1 : s.h>s.w ? 2 : (rnd()<.5?1:2);   // bars mostly slide along their length, like cars
    if(rnd()<0.25) axis=3-axis;
    if(freeCount(spec)<T.free && rnd()<0.3) axis=0;
    const cols=colorsFor(spec,o,axis,x,y); if(!cols.length) continue;
    return {o,color:cols[(rnd()*cols.length)|0],axis,ice:0,x,y};
  }
  return null;
}
function recolor(s,b,rnd){
  const cols=colorsFor(s,b.o,b.axis,b.x,b.y); if(!cols.length) return false;
  if(!cols.includes(b.color)) b.color=cols[(rnd()*cols.length)|0];
  return true;
}
function mutate(spec,T,rnd){
  const s=clone(spec), n=s.blocks.length, r=rnd();
  if(r<0.35 && n){                                   // slide a block somewhere along its own line
    const i=(rnd()*n)|0, b=s.blocks[i], occ=occOf(s,i), o=ORIENTS[b.o], opts=[];
    for(let y=0;y<=s.H-o.h;y++) for(let x=0;x<=s.W-o.w;x++){
      if(x===b.x&&y===b.y) continue;
      if(b.axis===1&&y!==b.y || b.axis===2&&x!==b.x) continue;
      if(freeAt(s,occ,b.o,x,y)) opts.push([x,y]);
    }
    if(!opts.length) return null;
    [b.x,b.y]=opts[(rnd()*opts.length)|0];
  } else if(r<0.55 && n){                            // swap a block for a different one somewhere else
    const i=(rnd()*n)|0, b=newBlock(s,T,rnd,occOf(s,i),s.blocks[i].o); if(!b) return null;
    s.blocks[i]=b;
  } else if(r<0.72){                                 // add one
    const b=newBlock(s,T,rnd,occOf(s),null); if(!b) return null;
    s.blocks.push(b);
  } else if(r<0.82 && n>3){                          // take one away
    s.blocks.splice((rnd()*n)|0,1);
  } else if(r<0.9 && n){                             // turn which way it slides
    const b=s.blocks[(rnd()*n)|0], opts=[1,2]; if(b.axis && freeCount(s)<T.free) opts.push(0);
    b.axis=opts[(rnd()*opts.length)|0];
    if(!recolor(s,b,rnd)) return null;
  } else if(r<0.95 && n){                            // send it to another of its gates
    const b=s.blocks[(rnd()*n)|0], cols=colorsFor(s,b.o,b.axis,b.x,b.y);
    if(cols.length<2) return null;
    b.color=cols[(rnd()*cols.length)|0];
  } else {                                           // recolour a gate and anything that used it
    s.gates[(rnd()*s.gates.length)|0].color=(rnd()*8)|0;
    for(const b of s.blocks) if(!recolor(s,b,rnd)) return null;
  }
  if(freeCount(s)>T.free) return null;
  return s;
}

const dist=(v,[lo,hi])=>v<lo?lo-v:(v>hi?v-hi:0);
function cheap(spec,T){
  const L=toL(spec), K=F.compile(L), sol=F.solve(K,L.start,T.budget);
  if(!sol) return null;
  return {R:sol.relocs, par:sol.moves.length, core:F.stuckCore(K,L.start), fill:filled(spec), free:freeCount(spec), n:spec.blocks.length};
}
function score(e,T){
  if(!e) return -1e9;
  return -Math.abs(e.R-T.aimR)*4 - dist(e.R,T.relocs)*10 + Math.min(e.core,12)*0.3
         - dist(e.fill,T.fill)*80 - Math.max(0,e.free-T.free)*25;
}
function full(spec,e,T){
  const L=toL(spec), K=F.compile(L), ch=F.chains(K,L.start,T.chainCap);
  const known=ch.filter(v=>v!==Infinity);
  e.chain=known.length===ch.length ? Math.max(...ch) : Infinity;
  e.chainKnown=known.length ? Math.max(...known) : 0;
  e.unknown=ch.length-known.length;
  e.deep=ch.filter(v=>v>=T.chain[0]).length;
  Object.assign(e,F.traps(K,L.start,e.R,4e6));
  return e;
}
// an undetermined chain (search cap hit) counts as well over the band
const chainMiss=(e,T)=>e.chain===Infinity ? 25 : dist(e.chain,T.chain)*10;
const fits=(e,T)=>!dist(e.R,T.relocs) && !dist(e.fill,T.fill) && e.free<=T.free;
const meets=(e,T)=>fits(e,T) && !dist(e.chain,T.chain) && e.traps>=T.traps;

function build(level,opts={}){
  const rnd=seeded(opts.seed||('slide-level:'+level));
  const T=targetFor(level);
  T.budget=opts.budget||6e5; T.chainCap=opts.chainCap||4000;
  const t0=Date.now(), deadline=t0+(opts.seconds||60)*1000;
  let best=null, bestS=-1e18, restarts=0, checked=0;
  while(Date.now()<deadline){
    restarts++;
    let spec={W:T.W,H:T.H,gates:makeGates(T.W,T.H,T.colors,rnd),blocks:[]};
    if(!spec.gates) continue;
    for(let t=0;t<500 && filled(spec)<T.fill[0];t++){
      const b=newBlock(spec,T,rnd,occOf(spec),null); if(!b) continue;
      const s2=clone(spec); s2.blocks.push(b);
      if(cheap(s2,T)) spec=s2;
    }
    let cur=cheap(spec,T); if(!cur) continue;
    let curS=score(cur,T), stall=0, temp=2;
    const tried=new Set();
    while(Date.now()<deadline && stall<(opts.stall||700)){
      const cand=mutate(spec,T,rnd); if(!cand){ stall++; continue; }
      const e=cheap(cand,T); if(!e){ stall++; continue; }
      const sc=score(e,T);
      if(sc>=curS || rnd()<Math.exp((sc-curS)/temp)){ stall = sc>curS ? 0 : stall+1; spec=cand; cur=e; curS=sc; } else stall++;
      temp=Math.max(0.15,temp*0.995);
      // in range on the cheap numbers: measure chain depth and traps too
      if(fits(cur,T) && Math.abs(cur.R-T.aimR)<=1.5){
        const sig=JSON.stringify(spec.blocks); if(tried.has(sig)) continue; tried.add(sig);
        full(spec,cur,T); checked++;
        const fsc=curS-chainMiss(cur,T)-Math.max(0,T.traps-cur.traps)*5;
        if(fsc>bestS){ bestS=fsc; best={spec:clone(spec), e:{...cur}}; }
        if(meets(cur,T)) return {level, ok:true, secs:(Date.now()-t0)/1000, restarts, checked, T:show(T), ...best};
      }
    }
    if(!best || curS-20>bestS){ const e=full(spec,{...cur},T); const fsc=curS-chainMiss(e,T)-Math.max(0,T.traps-e.traps)*5-20; if(fsc>bestS){ bestS=fsc; best={spec:clone(spec), e}; } }
  }
  return {level, ok:!!best && meets(best.e,T), secs:(Date.now()-t0)/1000, restarts, checked, T:show(T), ...best};
}
const show=T=>({relocs:T.relocs, chain:T.chain, traps:T.traps, fill:T.fill, free:T.free, W:T.W, H:T.H, aimR:+T.aimR.toFixed(1)});

module.exports={ORIENTS, oid, toL, clone, BANDS, bandOf, targetFor, build, filled, colorsFor};

if(require.main===module){
  const [cmd,...args]=process.argv.slice(2);
  if(cmd==='one'){
    const r=build(+args[0],{seconds:+(args[1]||60)});
    console.log(JSON.stringify({level:r.level, ok:r.ok, secs:+r.secs.toFixed(1), restarts:r.restarts, checked:r.checked, e:r.e, T:r.T, spec:r.spec}));
  }
  // 20 levels per band (all of 2-10 for the first), 4 at a time; one JSON line per level
  if(cmd==='sample'){
    const secs=+(args[0]||60), out=args[1]||'slide-sample.jsonl', {spawn}=require('child_process'), fs=require('fs');
    const levels=[];
    for(const B of BANDS){
      if(args[2] && B.from<+args[2]) continue;
      const from=Math.max(2,B.from), n=Math.min(20,B.to-from+1);
      for(let k=0;k<n;k++) levels.push(Math.round(from+(B.to-from)*k/Math.max(1,n-1)));
    }
    fs.writeFileSync(out,'');
    let next=0, running=0;
    const go=()=>{
      while(running<4 && next<levels.length){
        const l=levels[next++]; running++;
        const p=spawn(process.execPath,[__filename,'one',String(l),String(secs)]);
        let buf=''; p.stdout.on('data',d=>buf+=d);
        p.on('close',()=>{ fs.appendFileSync(out,buf); running--; process.stderr.write('.'); go(); });
      }
    };
    go();
  }
}
