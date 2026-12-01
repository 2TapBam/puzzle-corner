// A faster solver for the level search, with exactly SlideCore's rules (`node tools/slide-fast.js
// selftest` compares the two): one-axis blocks scan their line instead of flood-filling, and every block's exit
// rays are worked out once per board instead of on every step.
const {SlideCore:C}=require('./core');
const SIDE=C.SIDE;

function compile(L){
  const W=L.W, H=L.H, N=L.blocks.length, size=W*H;
  const lin=[], valid=[], exits=[], axis=[], ice=[];
  L.blocks.forEach((b,i)=>{
    lin.push(Int16Array.from(b.cells.map(([x,y])=>y*W+x)));
    axis.push(b.axis||0); ice.push(b.ice||0);
    const v=new Uint8Array(size), ex=new Array(size).fill(null);
    for(let y=0;y+b.h<=H;y++) for(let x=0;x+b.w<=W;x++){
      const p=y*W+x; v[p]=1;
      for(const g of L.gates){
        const s=SIDE[g.side];
        if(g.color!==b.color || (b.axis && b.axis!==s.axis)) continue;
        if(s.axis===2 ? (x<g.start||x+b.w>g.start+g.len) : (y<g.start||y+b.h>g.start+g.len)) continue;
        if(g.side==='T'&&y!==0 || g.side==='B'&&y+b.h!==H || g.side==='L'&&x!==0 || g.side==='R'&&x+b.w!==W) continue;
        const ray=new Set();
        for(const [cx,cy] of b.cells){ let X=x+cx+s.dx, Y=y+cy+s.dy; while(X>=0&&Y>=0&&X<W&&Y<H){ ray.add(Y*W+X); X+=s.dx; Y+=s.dy; } }
        (ex[p]||(ex[p]=[])).push(Int16Array.from(ray));
      }
    }
    valid.push(v); exits.push(ex);
  });
  return {W,H,N,lin,valid,exits,axis,ice};
}

function occOf(K,pos){
  const occ=new Int16Array(K.W*K.H);
  for(let i=0;i<K.N;i++){ const p=pos[i]; if(p<0) continue; const l=K.lin[i]; for(let c=0;c<l.length;c++) occ[p+l[c]]=i+1; }
  return occ;
}
function stamp(K,occ,i,p,v){ const l=K.lin[i]; for(let c=0;c<l.length;c++) occ[p+l[c]]=v; }
function fits(K,occ,i,p){
  if(!K.valid[i][p]) return false;
  const l=K.lin[i], me=i+1;
  for(let c=0;c<l.length;c++){ const o=occ[p+l[c]]; if(o && o!==me) return false; }
  return true;
}
function exitOpen(K,occ,i,p){
  const alts=K.exits[i][p]; if(!alts) return false;
  const me=i+1;
  outer: for(const ray of alts){ for(let c=0;c<ray.length;c++){ const o=occ[ray[c]]; if(o && o!==me) continue outer; } return true; }
  return false;
}
// positions block i can reach in one drag, and whether one of them opens onto its gate
function reach(K,occ,pos,i,stopAtExit){
  const start=pos[i], W=K.W, a=K.axis[i], list=[start];
  let exit=-1;
  if(exitOpen(K,occ,i,start)){ exit=start; if(stopAtExit) return {list,exit}; }
  if(a){
    const step=a===1?1:W;
    for(const dir of [-step,step]){
      for(let p=start+dir;;p+=dir){
        if(p<0||p>=W*K.H) break;
        if(a===1 && ((p%W)!==((p-dir)%W)+dir)) break;     // wrapped to another row
        if(!fits(K,occ,i,p)) break;
        list.push(p);
        if(exit<0 && exitOpen(K,occ,i,p)){ exit=p; if(stopAtExit) return {list,exit}; }
      }
    }
    return {list,exit};
  }
  const seen=new Set([start]);
  for(let h=0;h<list.length;h++){
    const p=list[h], x=p%W;
    for(const q of [x>0?p-1:-1, x<W-1?p+1:-1, p-W, p+W]){
      if(q<0||q>=W*K.H||seen.has(q)||!fits(K,occ,i,q)) continue;
      seen.add(q); list.push(q);
      if(exit<0 && exitOpen(K,occ,i,q)){ exit=q; if(stopAtExit) return {list,exit}; }
    }
  }
  return {list,exit};
}
const exitsIn=pos=>{ let n=0; for(const p of pos) if(p<0) n++; return n; };
const key=pos=>String.fromCharCode.apply(null,Array.from(pos,p=>p+1));

// take every exit that's free right now, over and over; returns exits taken
function closure(K,pos,moves){
  const occ=occOf(K,pos); let ex=exitsIn(pos), changed=true;
  while(changed){
    changed=false;
    for(let i=0;i<K.N;i++){
      if(pos[i]<0 || ex<K.ice[i]) continue;
      const r=reach(K,occ,pos,i,true);
      if(r.exit>=0){ if(moves) moves.push({i,exit:true,at:r.exit}); stamp(K,occ,i,pos[i],0); pos[i]=-1; ex++; changed=true; }
    }
  }
  return ex;
}
const stuckCore=(K,pos)=>{ const p=Int16Array.from(pos); closure(K,p,null); return K.N-exitsIn(p); };

// fewest relocations to clear the board (exits are free and taken greedily, which is never worse)
function solve(K,pos0,budget){
  let work=0;
  const pos=Int16Array.from(pos0), first=[];
  closure(K,pos,first);
  if(pos.every(v=>v<0)) return {relocs:0, moves:first};
  const seen=new Set([key(pos)]), queue=[{pos,parent:null,moves:first}];
  for(let h=0;h<queue.length;h++){
    const node=queue[h], occ=occOf(K,node.pos), ex=exitsIn(node.pos);
    for(let i=0;i<K.N;i++){
      const cur=node.pos[i];
      if(cur<0 || ex<K.ice[i]) continue;
      const r=reach(K,occ,node.pos,i,false); work+=r.list.length;
      for(const p of r.list){
        if(p===cur) continue;
        if(work>budget) return null;
        const np=Int16Array.from(node.pos); np[i]=p;
        const k=key(np); if(seen.has(k)) continue;
        seen.add(k);
        const mv=[{i,to:p}];
        closure(K,np,mv); work+=8;
        const k2=key(np);
        if(k2!==k){ if(seen.has(k2)) continue; seen.add(k2); }
        const child={pos:np,parent:node,moves:mv};
        if(np.every(v=>v<0)){
          const chain=[]; for(let c=child;c;c=c.parent) chain.push(c.moves);
          const moves=[].concat(...chain.reverse());
          return {relocs:moves.filter(m=>!m.exit).length, moves};
        }
        queue.push(child);
      }
    }
  }
  return null;
}

// can block b get out if only `movers` (and b itself) may move?
function canFree(K,start,b,movers,cap){
  const who=[b,...movers], seen=new Set([key(start)]), queue=[Int16Array.from(start)];
  for(let h=0;h<queue.length;h++){
    const pos=queue[h], occ=occOf(K,pos), ex=exitsIn(pos);
    for(const i of who){
      if(pos[i]<0 || ex<K.ice[i]) continue;
      const r=reach(K,occ,pos,i,i===b);
      if(r.exit>=0){ if(i===b) return true; }
      const kids=r.list.filter(p=>p!==pos[i]); if(r.exit>=0) kids.push(-1);
      for(const p of kids){
        const np=Int16Array.from(pos); np[i]=p;
        const k=key(np); if(seen.has(k)) continue;
        seen.add(k); queue.push(np);
      }
    }
    if(seen.size>cap) return null;
  }
  return false;
}
// cells a block covers sliding to either wall along its axis (its neighbours, if it moves freely)
function sweep(K,pos,i){
  const W=K.W, out=new Set(), l=K.lin[i], a=K.axis[i];
  const steps=a===1?[1,-1]:a===2?[W,-W]:[1,-1,W,-W];
  for(const st of steps){
    for(let p=pos[i]+st;;p+=st){
      if(p<0||p>=W*K.H||!K.valid[i][p]) break;
      if(Math.abs(st)===1 && Math.abs((p%W)-((p-st)%W))!==1) break;
      for(let c=0;c<l.length;c++) out.add(p+l[c]);
      if(!a) break;
    }
  }
  return out;
}
// chain[b]: fewest other blocks that have to move (or leave) before b can get out. Grows a set of
// blockers outward from b until b can leave, then drops any that turn out not to be needed.
function chains(K,start,cap){
  const occ=occOf(K,start), out=new Array(K.N).fill(0);
  for(let b=0;b<K.N;b++){
    if(reach(K,occ,start,b,true).exit>=0) continue;
    const order=[], seen=new Set([b]);
    for(let q=[b];q.length;){
      const next=[];
      for(const x of q) for(const c of sweep(K,start,x)){ const j=occ[c]-1; if(j>=0 && !seen.has(j)){ seen.add(j); order.push(j); next.push(j); } }
      q=next;
    }
    let S=[], ok=false;
    for(const j of [null,...order]){
      if(j!==null) S.push(j);
      const f=canFree(K,start,b,S,cap);
      if(f===null) break;
      if(f){ ok=true; break; }
    }
    if(!ok){ out[b]=Infinity; continue; }
    for(const j of S.slice()){ const T=S.filter(x=>x!==j); if(canFree(K,start,b,T,cap)) S=T; }
    out[b]=S.length;
  }
  return out;
}
function movesFrom(K,pos){
  const occ=occOf(K,pos), out=[], ex=exitsIn(pos);
  for(let i=0;i<K.N;i++){
    if(pos[i]<0 || ex<K.ice[i]) continue;
    const r=reach(K,occ,pos,i,false);
    if(r.exit>=0) out.push([i,-1]);
    for(const p of r.list) if(p!==pos[i]) out.push([i,p]);
  }
  return out;
}
function traps(K,start,R,budget){
  let n=0, firsts=0;
  for(const [i,p] of movesFrom(K,start)){
    firsts++;
    if(p<0) continue;
    const np=Int16Array.from(start); np[i]=p;
    const s=solve(K,np,budget||2e7);
    if(!s || s.relocs>=R) n++;
  }
  return {traps:n, firsts};
}

module.exports={compile, solve, closure, stuckCore, chains, canFree, traps, movesFrom, reach, occOf};

// compare with SlideCore.solve on the old generator's boards, from the start and after a move
if(require.main===module && process.argv[2]==='selftest'){
  const core=require('./core');
  const paramsFor=new Function(core.between(core.src,'/* SLIDE-PARAMS-BEGIN */','/* SLIDE-PARAMS-END */')+'\nreturn paramsFor;')();
  let n=0, bad=0;
  for(let l=2;l<=1000;l+=9){
    const rnd=core.seeded('slide:'+l), L=C.makeLevel(paramsFor(l,rnd),rnd), K=compile(L);
    const starts=[L.start, ...movesFrom(K,L.start).filter(m=>m[1]>=0).slice(0,3).map(([i,p])=>{ const q=L.start.slice(); q[i]=p; return q; })];
    for(const pos of starts){
      const a=C.solve(L,pos,0,5e6), b=solve(K,pos,5e7); n++;
      if((a&&a.relocs)!==(b&&b.relocs)){ bad++; console.log('mismatch at level',l,a&&a.relocs,b&&b.relocs); }
    }
  }
  console.log(n+' positions compared, '+bad+' mismatches');
  process.exit(bad?1:0);
}
