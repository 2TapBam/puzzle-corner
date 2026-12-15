// Flow levels: boards with exactly one way to join every pair and fill every square.
// A board is a graph: grid cells, plus warp links between matching cells on opposite edges.
const core=require('./core');

function graph(R,C,warps){
  const N=R*C, nb=Array.from({length:N},()=>[]), edges=[];
  const link=(a,b)=>{ nb[a].push([b,edges.length]); nb[b].push([a,edges.length]); edges.push([a,b]); };
  for(let r=0;r<R;r++) for(let c=0;c<C;c++){
    const v=r*C+c;
    if(c+1<C) link(v,v+1);
    if(r+1<R) link(v,v+C);
  }
  for(const w of warps) w.row ? link(w.i*C, w.i*C+C-1) : link(w.i, (R-1)*C+w.i);
  return {R,C,N,nb,edges};
}

/* ---------- the solver: every cell has degree 2 (a dot 1), joined cells share a colour, no loops ----------
   State: e[edge] -1 unknown / 0 off / 1 on; comp[] union-find over joined cells with a colour per root.
   level 0 is "basic forced moves" only (degree counts and colour clashes); level 1 adds reachability. */
function solver(G,dots,level){
  const {N,nb,edges}=G, need=new Int8Array(N).fill(2), dotCol=new Int8Array(N).fill(-1);
  dots.forEach(([a,b],c)=>{ need[a]=need[b]=1; dotCol[a]=dotCol[b]=c; });
  let nodes=0, found=[], limit=2, budget=Infinity;

  function find(p,v){ while(p[v]!==v){ p[v]=p[p[v]]; v=p[v]; } return v; }

  // apply forced deductions until nothing changes; false on a contradiction
  function propagate(S,queue){
    const {e,par,col}=S;
    const set=(id,val)=>{
      e[id]=val;
      if(val===1){
        const [a,b]=edges[id], ra=find(par,a), rb=find(par,b);
        if(ra===rb) return false;
        if(col[ra]>=0 && col[rb]>=0 && col[ra]!==col[rb]) return false;
        par[rb]=ra; if(col[ra]<0) col[ra]=col[rb];
      }
      queue.push(edges[id][0],edges[id][1]);
      return true;
    };
    while(queue.length){
      const v=queue.pop();
      let on=0, unk=0;
      for(const [,id] of nb[v]){ if(e[id]===1) on++; else if(e[id]<0) unk++; }
      if(on>need[v] || on+unk<need[v]) return false;
      if(unk && (on===need[v] || on+unk===need[v])){
        const val=on===need[v] ? 0 : 1;
        for(const [,id] of nb[v]) if(e[id]<0 && !set(id,val)) return false;
        continue;
      }
      // an open edge to a cell already in the same path (a loop) or of another colour is off
      const rv=find(par,v);
      for(const [u,id] of nb[v]){
        if(e[id]>=0) continue;
        const ru=find(par,u);
        if(ru===rv || (col[ru]>=0 && col[rv]>=0 && col[ru]!==col[rv])){ e[id]=0; queue.push(u,v); }
      }
    }
    return true;
  }

  // every unfinished path must still be able to reach its twin through cells that have room
  function reachable(S){
    const {e,par,col}=S, room=v=>{ let on=0; for(const [,id] of nb[v]) if(e[id]===1) on++; return on<need[v]; };
    for(let c=0;c<dots.length;c++){
      const [a,b]=dots[c];
      if(find(par,a)===find(par,b)) continue;
      const rb=find(par,b), seen=new Uint8Array(N), st=[];
      for(let v=0;v<N;v++) if(find(par,v)===find(par,a) && room(v)){ seen[v]=1; st.push(v); }
      let ok=false;
      while(st.length && !ok){
        const v=st.pop();
        for(const [u,id] of nb[v]){
          if(e[id]===0 || seen[u]) continue;
          const ru=find(par,u);
          if(ru===rb){ ok=true; break; }
          if(col[ru]>=0 && col[ru]!==c) continue;
          if(!room(u) && e[id]!==1) continue;
          seen[u]=1; st.push(u);
        }
      }
      if(!ok) return false;
    }
    return true;
  }

  function search(S){
    if(found.length>=limit || nodes>budget) return;
    // most constrained open cell; branch on one of its unknown edges
    let best=-1, bestUnk=99;
    for(let v=0;v<N;v++){
      let on=0, unk=0;
      for(const [,id] of nb[v]){ if(S.e[id]===1) on++; else if(S.e[id]<0) unk++; }
      if(!unk || on===need[v]) continue;
      if(unk<bestUnk){ bestUnk=unk; best=v; if(unk===2) break; }
    }
    if(best<0){ found.push(Array.from(S.e)); return; }
    nodes++;
    const id=nb[best].find(([,i])=>S.e[i]<0)[1];
    for(const val of [1,0]){
      const T={e:S.e.slice(), par:S.par.slice(), col:S.col.slice()};
      T.e[id]=val;
      let ok=true;
      if(val===1){
        const [a,b]=edges[id], ra=find(T.par,a), rb=find(T.par,b);
        if(ra===rb || (T.col[ra]>=0 && T.col[rb]>=0 && T.col[ra]!==T.col[rb])) ok=false;
        else { T.par[rb]=ra; if(T.col[ra]<0) T.col[ra]=T.col[rb]; }
      }
      if(ok) ok=propagate(T,[edges[id][0],edges[id][1]]);
      if(ok && level>0) ok=reachable(T);
      if(ok) search(T);
      if(found.length>=limit || nodes>budget) return;
    }
  }

  return {
    run(lim,bud){
      limit=lim; budget=bud; found=[]; nodes=0;
      const S={e:new Int8Array(edges.length).fill(-1), par:Int32Array.from({length:N},(_,i)=>i), col:Int8Array.from(dotCol)};
      const q=[]; for(let v=0;v<N;v++) q.push(v);
      if(propagate(S,q) && (level===0 || reachable(S))) search(S);
      return {solutions:found, nodes, capped:nodes>budget};
    }
  };
}

// the paths of a solved edge set, from each colour's first dot
function pathsOf(G,dots,e){
  return dots.map(([a,b])=>{
    const p=[a]; let prev=-1, v=a;
    while(v!==b){ const nx=G.nb[v].find(([u,id])=>e[id]===1 && u!==prev); prev=v; v=nx[0]; p.push(v); }
    return p;
  });
}


/* ---------- boards ---------- */
// cut the board into pipes that never touch themselves: start from single cells and join pipe ends
// at random until there are `n` pipes. A pipe that touches itself would leave a shortcut, so a second answer.
function partition(G,n,minLen,maxLen,rnd,warps=[]){
  const {N,nb}=G, own=new Int32Array(N), paths=[];
  for(let v=0;v<N;v++){ own[v]=v; paths[v]=[v]; }
  let count=N;
  for(const [a,b] of warpPairs(G,warps)){
    if(paths[a]?.length!==1 || paths[b]?.length!==1) return null;
    paths[b]=null; paths[a]=[a,b]; own[b]=a; count--;
  }
  const touches=(P,Q,e,f)=>{
    const inP=new Set(P);
    for(const y of Q) for(const [x] of nb[y]) if(inP.has(x) && !(x===e && y===f)) return true;
    return false;
  };
  while(count>n){
    const opts=[];
    for(let v=0;v<N;v++){
      const P=paths[own[v]];
      if(P[0]!==v && P[P.length-1]!==v) continue;
      for(const [u] of nb[v]){
        if(own[u]===own[v] || u<v) continue;
        const Q=paths[own[u]];
        if(Q[0]!==u && Q[Q.length-1]!==u) continue;
        if(P.length+Q.length>maxLen) continue;
        opts.push([v,u]);
      }
    }
    if(!opts.length) return null;
    // prefer joining short pieces, so no tiny pipe is left over at the end
    opts.sort((a,b)=>paths[own[a[0]]].length+paths[own[a[1]]].length-paths[own[b[0]]].length-paths[own[b[1]]].length);
    let done=false;
    for(let t=0;t<12 && !done;t++){
      const [v,u]=opts[(Math.pow(rnd(),2.5)*opts.length)|0];
      let P=paths[own[v]], Q=paths[own[u]];
      if(P[P.length-1]!==v) P=P.slice().reverse();
      if(Q[0]!==u) Q=Q.slice().reverse();
      if(touches(P,Q,v,u)) continue;
      const M=P.concat(Q), id=own[v], old=own[u];
      paths[old]=null; paths[id]=M; for(const x of M) own[x]=id;
      count--; done=true;
    }
    if(!done){
      // check every option before giving up
      const ok=opts.filter(([v,u])=>{ let P=paths[own[v]], Q=paths[own[u]]; if(P[P.length-1]!==v) P=P.slice().reverse(); if(Q[0]!==u) Q=Q.slice().reverse(); return !touches(P,Q,v,u); });
      if(!ok.length) return null;
      const [v,u]=ok[(rnd()*ok.length)|0];
      let P=paths[own[v]], Q=paths[own[u]];
      if(P[P.length-1]!==v) P=P.slice().reverse();
      if(Q[0]!==u) Q=Q.slice().reverse();
      const M=P.concat(Q), id=own[v], old=own[u];
      paths[old]=null; paths[id]=M; for(const x of M) own[x]=id;
      count--;
    }
  }
  const out=paths.filter(Boolean);
  return out.every(p=>p.length>=minLen) ? out : null;
}

// effort with basic forced moves only: guesses needed to find the answer (0: forced moves alone do it)
function effort(G,dots,cap=20000){
  const r=solver(G,dots,0).run(1,cap);
  return r.capped ? cap : r.nodes;
}
function unique(G,dots){
  const r=solver(G,dots,1).run(2,200000);
  return {ok:!r.capped && r.solutions.length===1, sols:r.solutions.length, nodes:r.nodes, capped:r.capped};
}


/* ---------- levels ---------- */
// 9x9 cells would be about 32px on a 360px-wide phone, too small to draw on, so the last band stays 8x8 with more pipes
const BANDS=[
  {from:1,   to:10,   size:5, n:[4,5],      lo:0, hi:2,  target:'5×5, effort 0–2'},
  {from:11,  to:40,   size:6, n:[5,6,7],    lo:1, hi:5,  target:'6×6, effort 1–5'},
  {from:41,  to:120,  size:7, n:[7,8,9],    lo:2, hi:8,  target:'7×7, effort 2–8'},
  {from:121, to:300,  size:8, n:[9,10],     lo:4, hi:12, target:'8×8, effort 4–12'},
  {from:301, to:1000, size:8, n:[10,11,12], lo:8, hi:20, target:'8×8, effort 8–20'},
];
const bandOf=l=>BANDS.find(b=>l>=b.from&&l<=b.to);
const easyLevel=l=>l>=12 && core.hardLevel(l-1);
const INTRO={60:{size:7, n:[7], lo:0, hi:1, warps:1}};
function planFor(l){
  if(INTRO[l]) return {...INTRO[l], aim:0};
  const B=bandOf(l), t=(l-B.from)/Math.max(1,B.to-B.from), w=B.hi-B.lo;
  const warps=l>60 && l%3===0 ? (l>300 && l%2===0 ? 2 : 1) : 0;
  if(core.hardLevel(l)) return {size:B.size, n:B.n, lo:Math.round(B.lo+w*.6), hi:B.hi, aim:B.hi, warps};
  if(easyLevel(l)) return {size:B.size, n:B.n, lo:B.lo, hi:Math.round(B.lo+w*.3), aim:B.lo, warps};
  return {size:B.size, n:B.n, lo:B.lo, hi:B.hi, aim:Math.round(B.lo+w*(.2+.5*t)), warps};
}

function make(job){
  const daily=job.daily!=null, l=daily ? 61+(job.daily*37)%140 : job.level;
  const P=planFor(l), rnd=core.seeded(daily ? 'daily-flow:'+job.daily : 'flow:'+l), S=P.size, N=S*S;
  const t0=Date.now();
  let best=null, inside=0;
  for(let t=0; (t<400 || !best || !best.ok) && Date.now()-t0<20000 && inside<10; t++){
    const warps=[];
    while(warps.length<P.warps){
      const w={row:rnd()<.5, i:(rnd()*S)|0};
      if(!warps.some(x=>x.row===w.row && x.i===w.i)) warps.push(w);
    }
    const G=graph(S,S,warps), n=P.n[(rnd()*P.n.length)|0];
    const parts=partition(G,n,3,Math.ceil(2.4*N/n),rnd,warps);
    if(!parts) continue;
    const dots=parts.map(p=>[p[0],p[p.length-1]]);
    const u=unique(G,dots);
    if(!u.ok) continue;
    const e=effort(G,dots), ok=e>=P.lo && e<=P.hi, d=Math.abs(e-P.aim);
    if(ok) inside++;
    if(!best || (ok && !best.ok) || (ok===best.ok && d<best.d)) best={parts, warps, e, ok, d, G};
  }
  if(!best) throw new Error('no board for '+JSON.stringify(job));
  return finish(S,best);
}

// every warp starts out as a joined pair, so the answer goes through it
function warpPairs(G,warps){
  return warps.map(w=>w.row ? [w.i*G.C, w.i*G.C+G.C-1] : [w.i, (G.R-1)*G.C+w.i]);
}

function finish(S,{parts,warps,e}){
  const FC=core.FlowCore, nb=FC.links(S,S,warps), p=core.packer(), N=S*S, used=new Uint8Array(N);
  p.put(S-4,7).put(S-4,7).put(warps.length,5);
  for(const w of warps) p.put(w.row?1:0,2).put(w.i,S);
  p.put(Math.min(e,255),256).put(parts.length-2,15);
  for(const path of parts){
    p.put(path[0],N).put(path.length-1,N); used[path[0]]=1;
    for(let i=1;i<path.length;i++){
      const opts=nb[path[i-1]].filter(u=>!used[u]), k=opts.indexOf(path[i]);
      if(k<0) throw new Error('pipe step not on the page board');
      p.put(k,opts.length); used[path[i]]=1;
    }
  }
  const rec=p.toString(), d=FC.decode(core.unpack(rec));
  if(d.sol.map(x=>x.join()).join('|')!==parts.map(x=>x.join()).join('|')) throw new Error('record does not read back');
  const lens=parts.map(x=>x.length);
  return {rec, stats:{effort:e, n:parts.length, size:S, warps:warps.length, minLen:Math.min(...lens), maxLen:Math.max(...lens)}};
}

function meets(st,job){
  if(job.daily!=null) return st.effort>=2 && st.effort<=12;
  const P=planFor(job.level), B=bandOf(job.level);
  return INTRO[job.level] ? st.effort<=1 : st.effort>=B.lo && st.effort<=B.hi && st.size===B.size;
}
function summary(list){
  const v=list.map(s=>s.effort).sort((a,b)=>a-b), forced=list.filter(s=>s.effort===0).length;
  return 'effort '+v[0]+'–'+v[v.length-1]+' (median '+v[v.length>>1]+'), forced-only '+forced+'/'+list.length
    +', pipes '+Math.min(...list.map(s=>s.n))+'–'+Math.max(...list.map(s=>s.n))+', warps on '+list.filter(s=>s.warps).length;
}

module.exports={BANDS, make, meets, summary, INTRO, planFor, graph, solver, pathsOf, partition, effort, unique};
