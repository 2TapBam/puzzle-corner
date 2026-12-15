// Hexa Escape's board and arrow generator, as it ran in the page before levels were built offline.
// Only the level parameters moved here; the generator itself is unchanged.
const {EscapeCore:E, seeded}=require('./core');
const {DIRS,k}=E;
const ringOf=(q,r)=>DIRS.map(({dq,dr})=>[q+dq,r+dr]);

function boardSizeFor(l){ return Math.min(14 + Math.floor((l-1)/2.2), 60); }
function wallsFor(l){ return l<10 ? 0 : Math.min(1+((l-10)/16|0), 4); }
function brkFor(l){ return l<18 ? 0 : Math.min(1+((l-18)/16|0), 3); }
function lockedFor(l){ return l<20 ? 0 : Math.min(1+((l-20)/16|0), 3); }
function pivotsFor(l){ return l<16 ? 0 : (l<70 ? 1 : (l<180 ? 2 : 3)); }
function holesFor(l){ return l<14 ? 0 : Math.min(1+((l-14)/18|0), 3); }
function maxRad(n){ return n<=19 ? 2 : (n<=37 ? 3 : (n<=54 ? 4 : (n<=75 ? 5 : 6))); }

function makeBoard(bn, opts, seedKey){
  let ground=new Set(), cells=[];
  const rnd=seeded(seedKey);

  function growSingleBlob(n, rnd, R, seed){
    const set=new Set([k(seed[0],seed[1])]), list=[[seed[0],seed[1]]];
    let guard=0;
    while(list.length<n && guard++ < n*200){
      const [bq,br]=list[(rnd()*list.length)|0];
      const {dq,dr}=DIRS[(rnd()*6)|0];
      const q=bq+dq, r=br+dr;
      if(Math.abs(q-seed[0])>R||Math.abs(r-seed[1])>R||Math.abs((q-seed[0])+(r-seed[1]))>R) continue;
      const key=k(q,r); if(set.has(key)) continue;
      set.add(key); list.push([q,r]);
    }
    return {set,list};
  }
  function growBoard(n, rnd){
    if(n>=22 && rnd()<0.5){
      const half=Math.round(n*0.5), rest=n-half;
      const dist=Math.max(2, Math.round(maxRad(Math.max(half,rest))*0.75));
      const A=growSingleBlob(half, rnd, maxRad(half), [-dist,0]);
      const B=growSingleBlob(rest, rnd, maxRad(rest), [dist,0]);
      const set=new Set([...A.set,...B.set]), list=[...A.list,...B.list];
      for(let q=-dist; q<=dist; q++){ const key=k(q,0); if(!set.has(key)){ set.add(key); list.push([q,0]); } }
      return {set,list};
    }
    return growSingleBlob(n, rnd, maxRad(n), [0,0]);
  }
  function carveHoles(set, list, n, rnd){
    const holes=new Set(); let tries=0;
    while(holes.size<n && tries++ < 400){
      const [q,r]=list[(rnd()*list.length)|0], key=k(q,r);
      if(holes.has(key)) continue;
      if(!ringOf(q,r).every(([a,b])=>set.has(k(a,b)))) continue;
      holes.add(key);
    }
    for(const hk of holes) set.delete(hk);
    return holes;
  }
  function pathClear(occ,q,r,d){
    const {dq,dr}=DIRS[d];
    let x=q+dq, y=r+dr;
    while(ground.has(k(x,y))){ if(occ.has(k(x,y))) return false; x+=dq; y+=dr; }
    return true;
  }
  function generate(n, nWalls, nBrk, nLocked, nPivots, rnd){
    const occ=new Set(), out=new Map();
    let decoyCount=0;
    const emptyCells=()=>cells.filter(([q,r])=>ground.has(k(q,r)) && !occ.has(k(q,r)));
    let cq=0, cr=0; for(const [q,r] of cells){ cq+=q; cr+=r; } cq/=cells.length; cr/=cells.length;
    const centerDist=(q,r)=>Math.abs(q-cq)+Math.abs(r-cr)+Math.abs((q-cq)+(r-cr));
    function pickInteriorFirst(opts){
      if(opts.length<=1) return opts[0];
      let best=opts[0], bestD=centerDist(opts[0][0],opts[0][1]);
      const sampleN=Math.min(opts.length,5);
      for(let s=1;s<sampleN;s++){
        const c=opts[(rnd()*opts.length)|0];
        const d=centerDist(c[0],c[1]);
        if(d<bestD){ best=c; bestD=d; }
      }
      return best;
    }
    for(let i=0;i<nPivots;i++){
      const opts=emptyCells().filter(([q,r])=>ringOf(q,r).every(([a,b])=>ground.has(k(a,b)))
        && ringOf(q,r).every(([a,b])=>{ const o=out.get(k(a,b)); return !o || o.type!=='pivot'; }));
      if(!opts.length) break;
      const [q,r]=opts[(rnd()*opts.length)|0];
      const numArms = rnd()<0.75 ? 2 : 4;
      const dirIdx=[0,1,2,3,4,5];
      for(let s=dirIdx.length-1;s>0;s--){ const j=(rnd()*(s+1))|0; [dirIdx[s],dirIdx[j]]=[dirIdx[j],dirIdx[s]]; }
      const arms=dirIdx.slice(0,numArms).sort((a,b)=>a-b);
      out.set(k(q,r),{type:'pivot',q,r,arms}); occ.add(k(q,r));
    }
    for(let i=0;i<nWalls;i++){
      const opts=emptyCells(); if(!opts.length) break;
      const [q,r]=opts[(rnd()*opts.length)|0];
      out.set(k(q,r),{type:'wall',q,r}); occ.add(k(q,r));
    }
    for(let i=0;i<nBrk;i++){
      const opts=emptyCells(); if(!opts.length) break;
      const [q,r]=opts[(rnd()*opts.length)|0];
      out.set(k(q,r),{type:'brk',q,r}); occ.add(k(q,r));
    }
    const order=[];
    let guard=0, placed=0;
    function plantChain(q,r,d,depth,force){
      if(depth<=0 || placed>=n) return;
      if(!force && rnd()>=0.93) return;
      const {dq,dr}=DIRS[d];
      let x=q+dq, y=r+dr;
      while(ground.has(k(x,y))){
        const rk=k(x,y);
        if(occ.has(rk)) return;
        const dirs2=[0,1,2,3,4,5];
        for(let s=dirs2.length-1;s>0;s--){ const j=(rnd()*(s+1))|0; [dirs2[s],dirs2[j]]=[dirs2[j],dirs2[s]]; }
        for(const d2 of dirs2){
          if(pathClear(occ,x,y,d2)){
            out.set(rk,{type:'normal',q:x,r:y,d:d2,c:(rnd()*8)|0});
            occ.add(rk); order.push(rk); placed++;
            plantChain(x,y,d2,depth-1,false);
            return;
          }
        }
        return;
      }
    }
    while(placed<n && guard++ < n*600){
      const opts=emptyCells(); if(!opts.length) break;
      const [q,r]=pickInteriorFirst(opts);
      const d=(rnd()*6)|0;
      if(!pathClear(occ,q,r,d)) continue;
      const key=k(q,r);
      out.set(key,{type:'normal',q,r,d,c:(rnd()*8)|0});
      occ.add(key); order.push(key); placed++;
      plantChain(q,r,d,26,true);
    }
    const orderIndex=new Map(order.map((key,i)=>[key,i]));
    for(let i=0;i<order.length;i++){
      const t=out.get(order[i]);
      let hitsSomething=false;
      { const {dq,dr}=DIRS[t.d]; let x=t.q+dq,y=t.r+dr;
        while(ground.has(k(x,y))){ if(occ.has(k(x,y))){ hitsSomething=true; break; } x+=dq; y+=dr; } }
      if(hitsSomething) continue;
      const altDirs=[];
      for(let d=0; d<6; d++){
        if(d===t.d) continue;
        const {dq,dr}=DIRS[d]; let x=t.q+dq, y=t.r+dr, safe=true, sawBlocker=false;
        while(ground.has(k(x,y))){
          const o=out.get(k(x,y));
          if(o){
            if(o.type!=='normal'){ safe=false; break; }
            const hitIdx=orderIndex.get(k(o.q,o.r));
            if(hitIdx===undefined || hitIdx<=i){ safe=false; break; }
            sawBlocker=true;
          }
          x+=dq; y+=dr;
        }
        if(safe && sawBlocker) altDirs.push(d);
      }
      if(altDirs.length) t.d = altDirs[(rnd()*altDirs.length)|0];
    }
    const N=order.length; let toLock=nLocked;
    for(let i=0;i<N && toLock>0;i++){
      const headroom=N-1-i;
      if(headroom<1) continue;
      if(rnd()<0.35){
        const t=out.get(order[i]);
        t.type='locked'; t.cnt=1+((rnd()*Math.min(3,headroom))|0);
        toLock--;
      }
    }
    for(const piv of out.values()){
      if(piv.type!=='pivot') continue;
      const slots=piv.arms.map(d=>({d,q:piv.q+DIRS[d].dq,r:piv.r+DIRS[d].dr}));
      const tryOrder=[...slots.keys()];
      for(let s=tryOrder.length-1;s>0;s--){ const j=(rnd()*(s+1))|0; [tryOrder[s],tryOrder[j]]=[tryOrder[j],tryOrder[s]]; }
      let done=false;
      for(const i of tryOrder){
        const P0=slots[i], keyP0=k(P0.q,P0.r);
        if(occ.has(keyP0)) continue;
        if(slots.some((s,si)=>si!==i && occ.has(k(s.q,s.r)))) continue;
        const P1=slots[(i+1)%slots.length];
        const turnSteps=Math.round((((DIRS[P1.d].deg-DIRS[P0.d].deg)+360)%360)/60);
        const dirsTry=[0,1,2,3,4,5];
        for(let s=dirsTry.length-1;s>0;s--){ const j=(rnd()*(s+1))|0; [dirsTry[s],dirsTry[j]]=[dirsTry[j],dirsTry[s]]; }
        for(const d0 of dirsTry){
          if(pathClear(occ,P0.q,P0.r,d0)) continue;
          const d1=(d0+turnSteps)%6;
          if(!pathClear(occ,P1.q,P1.r,d1)) continue;
          out.set(keyP0,{type:'normal',q:P0.q,r:P0.r,d:d0,c:(rnd()*8)|0});
          occ.add(keyP0); order.push(keyP0); decoyCount++;
          done=true; break;
        }
        if(done) break;
      }
    }
    return {tiles:out, decoyCount};
  }

  const g=growBoard(bn,rnd);
  const holes=carveHoles(g.set, g.list, opts.holes, rnd);
  ground=g.set; cells=g.list;
  const reserve=Math.max(2, Math.round(cells.length*0.05));
  const obstacleBudget=opts.walls+opts.brk+opts.pivots;
  const n=Math.max(4, Math.min(Math.round(cells.length*0.82), cells.length-obstacleBudget-reserve));
  const result=generate(n, opts.walls, opts.brk, opts.locked, opts.pivots, rnd);
  return {ground, holeSet:holes, cells, tiles:result.tiles, tray:[], slots:E.SLOTS, decoys:result.decoyCount};
}

const paramsFor=l=>({walls:wallsFor(l), brk:brkFor(l), locked:lockedFor(l), pivots:pivotsFor(l), holes:holesFor(l)});
module.exports={makeBoard, paramsFor, boardSizeFor};
