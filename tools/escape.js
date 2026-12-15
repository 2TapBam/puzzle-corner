// Hexa Escape levels. Boards and arrows come from the old in-page generator (escape-gen.js); colours are
// then chosen so a 7-slot tray can be cleared (a colour-blind clearing order is coloured so the tray never
// fills along it, and a real search confirms it) while a random tapper fills the tray often enough for the
// level's band. Numbers per level: tray-full rate of the random tapper, par, solver nodes.
//   node tools/escape.js selftest     the fast simulator against the page's EscapeCore, on random play
const core=require('./core');
const E=core.EscapeCore, {DIRS,k}=E;
const {makeBoard, paramsFor, boardSizeFor}=require('./escape-gen');

/* ---------- fast simulator: the same rules as EscapeCore, on typed arrays ---------- */
const TYPE={normal:0, locked:1, wall:2, brk:3, pivot:4};
function compile(B){
  const cells=B.cells, N=cells.length, idx=new Map();
  cells.forEach(([q,r],i)=>idx.set(k(q,r),i));
  const nxt=new Int16Array(N*6);
  for(let i=0;i<N;i++){
    const [q,r]=cells[i];
    for(let d=0;d<6;d++){
      const key=k(q+DIRS[d].dq, r+DIRS[d].dr), j=idx.get(key);
      nxt[i*6+d] = (j!==undefined && B.ground.has(key)) ? j : (B.holeSet.has(key) ? -2 : -1);
    }
  }
  const list=[...B.tiles.values()], T=list.length;
  const s={type:new Int8Array(T), pos:new Int16Array(T), dir:new Int8Array(T), col:new Int8Array(T), cnt:new Int8Array(T),
           occ:new Int16Array(N).fill(-1), tray:new Int8Array(8), size:0, req:0, locks:0, moves:0, lost:false};
  const arms=[], armCells=[];
  list.forEach((t,i)=>{
    s.type[i]=TYPE[t.type]; s.pos[i]=idx.get(k(t.q,t.r)); s.dir[i]=t.d||0; s.col[i]=t.c||0; s.cnt[i]=t.cnt||0;
    s.occ[s.pos[i]]=i;
    if(t.type==='normal'||t.type==='locked') s.req++;
    if(t.type==='locked') s.locks++;
    arms[i]=t.arms||null; armCells[i]=t.arms ? t.arms.map(d=>nxt[s.pos[i]*6+d]) : null;
  });
  B.tray.forEach(c=>{ s.tray[c]++; s.size++; });
  return {N, nxt, T, list, cells, idx, arms, armCells, slots:B.slots, s};
}
const clone=s=>({type:s.type.slice(), pos:s.pos.slice(), dir:s.dir.slice(), col:s.col, cnt:s.cnt.slice(), occ:s.occ.slice(),
                 tray:s.tray.slice(), size:s.size, req:s.req, locks:s.locks, moves:s.moves, lost:false});
let HIT=-1;
// -1 off the board (tray), -2 into a hole, -3 can't move, else the cell it slides to (HIT = what stops it)
function ray(K,s,t){
  const d=s.dir[t]; let x=K.nxt[s.pos[t]*6+d], last=-3;
  while(x>=0){ const o=s.occ[x]; if(o>=0){ HIT=o; return last; } last=x; x=K.nxt[x*6+d]; }
  return x;
}
function tick(s){
  if(!s.locks) return;
  for(let t=0;t<s.type.length;t++) if(s.type[t]===1 && --s.cnt[t]<=0){ s.type[t]=0; s.locks--; }
}
function out(K,s,t,dest){
  s.occ[s.pos[t]]=-1; s.pos[t]=-1; s.req--; s.moves++;
  if(dest===-1){
    const c=s.col[t];
    if(++s.tray[c]===3){ s.tray[c]=0; s.size-=2; } else if(++s.size>=K.slots) s.lost=true;
  }
  tick(s);
}
function slide(K,s,t,to,hit){
  s.occ[s.pos[t]]=-1; s.pos[t]=to; s.occ[to]=t; s.moves++;
  if(hit>=0 && s.type[hit]===3){ s.occ[s.pos[hit]]=-1; s.pos[hit]=-1; }
  tick(s);
}
function canTurn(K,s,p){ for(const c of K.armCells[p]) if(c>=0 && s.occ[c]>=0) return true; return false; }
function turn(K,s,p){
  const cells=K.armCells[p], arms=K.arms[p], n=cells.length, got=cells.map(c=>c>=0?s.occ[c]:-1);
  for(const c of cells) if(c>=0) s.occ[c]=-1;
  for(let i=0;i<n;i++){
    const o=got[i]; if(o<0) continue;
    const to=cells[(i+1)%n]; s.pos[o]=to; s.occ[to]=o;
    if(s.type[o]<=1) s.dir[o]=(s.dir[o]+(arms[(i+1)%n]-arms[i]+6))%6;
  }
  s.moves++; tick(s);
}

/* ---------- the random tapper: taps a random hex that can fly off (or drop into a hole); only when there
   is none does it slide a hex or turn a rotator, at random ---------- */
// greedy: a colour-aware player instead, who drops into holes first, then finishes a colour, then adds
// to one already in the tray, and only opens a new colour when it has to
function bot(K,s0,runs,rnd,greedy){
  let full=0, jam=0, win=0;
  const free=[], other=[], dest=[];
  for(let r=0;r<runs;r++){
    const s=clone(s0);
    for(let step=0;step<800;step++){
      free.length=0; other.length=0; dest.length=0;
      for(let t=0;t<K.T;t++){
        if(s.pos[t]<0) continue;
        const ty=s.type[t];
        if(ty===0){ const v=ray(K,s,t); if(v<0 && v>-3){ free.push(t); dest.push(v); } else if(v>=0) other.push(t); }
        else if(ty===4 && canTurn(K,s,t)) other.push(t);
      }
      if(free.length){
        let i=(rnd()*free.length)|0;
        if(greedy){
          let bs=-1, n=0;
          for(let j=0;j<free.length;j++){
            const sc=dest[j]===-2 ? 9 : s.tray[s.col[free[j]]];
            if(sc>bs){ bs=sc; n=1; i=j; } else if(sc===bs && rnd()*++n<1) i=j;
          }
        }
        out(K,s,free[i],dest[i]);
        if(s.lost){ full++; break; }
        if(!s.req){ win++; break; }
      } else if(other.length){
        const t=other[(rnd()*other.length)|0];
        if(s.type[t]===4) turn(K,s,t); else { const v=ray(K,s,t); slide(K,s,t,v,HIT); }
      } else { jam++; break; }
    }
  }
  return {full:full/runs, jam:jam/runs, win:win/runs};
}

/* ---------- solver: depth-first search over every escape and rotator turn (slides too, if asked),
   remembering positions already shown to fail. Drops into holes are taken at once: they cost no slot
   and only free the board. Moves that finish a colour in the tray are tried first. ---------- */
function solve(K,s0,opts){
  const budget=opts.budget||200000, slides=!!opts.slides, blind=!!opts.blind, rnd=opts.rnd;
  const seen=new Set(), path=[];
  let nodes=0;
  const key=s=>String.fromCharCode.apply(null,s.pos)+String.fromCharCode.apply(null,s.dir)+(blind?'':String.fromCharCode.apply(null,s.tray))+(s.locks?String.fromCharCode.apply(null,s.cnt):'');
  function rec(s){
    if(++nodes>budget) throw 'budget';
    const mark=path.length;
    for(let again=true;again;){
      again=false;
      for(let t=0;t<K.T;t++) if(s.pos[t]>=0 && s.type[t]===0 && ray(K,s,t)===-2){ path.push([t,'out']); out(K,s,t,-2); again=true; }
    }
    if(!s.req) return true;
    const kk=key(s);
    if(seen.has(kk)){ path.length=mark; return false; }
    seen.add(kk);
    const ms=[];
    for(let t=0;t<K.T;t++){
      if(s.pos[t]<0) continue;
      if(s.type[t]===0){
        const v=ray(K,s,t);
        if(v===-1) ms.push([t,'out',blind ? rnd() : 2-s.tray[s.col[t]]]);
        else if(v>=0 && slides) ms.push([t,'slide',4,v,HIT]);
      } else if(s.type[t]===4 && canTurn(K,s,t)) ms.push([t,'turn',3]);
    }
    ms.sort((a,b)=>a[2]-b[2]);
    for(const m of ms){
      const s2=clone(s);
      if(m[1]==='out') out(K,s2,m[0],-1); else if(m[1]==='turn') turn(K,s2,m[0]); else slide(K,s2,m[0],m[3],m[4]);
      if(s2.lost && !blind) continue;
      s2.lost=false;
      path.push([m[0],m[1]]);
      if(rec(s2)) return true;
      path.length=path.length-1;
    }
    path.length=mark;
    return false;
  }
  try{ return {ok:rec(clone(s0)), path, nodes}; }
  catch(e){ if(e==='budget') return {ok:null, path:null, nodes}; throw e; }
}

/* ---------- colours ---------- */
// colour the tray-bound hexes of a clearing order so the tray stays at 6 or under along it. tau 0: each
// colour's three come together; tau 1: as many colours open at once as the tray allows
function colourAlong(trayList,C,tau,rnd){
  const m=trayList.length, triples=m/3, rem=new Array(C).fill(0);
  for(let i=0;i<triples;i++) rem[i%C]+=3;
  for(let i=C-1;i>0;i--){ const j=(rnd()*(i+1))|0; [rem[i],rem[j]]=[rem[j],rem[i]]; }
  const tray=new Array(C).fill(0), col=[];
  let load=0;
  const wClose=Math.pow(10,1-2*tau), wOpen=Math.pow(10,2*tau-1);
  for(let i=0;i<m;i++){
    const opts=[], ws=[];
    for(let c=0;c<C;c++){
      if(!rem[c]) continue;
      if(tray[c]===2){ opts.push(c); ws.push(wClose); continue; }
      if(load+1>6) continue;
      if(load+1===6 && !tray.some((v,cc)=>v===2 || (cc===c && v===1))) continue;
      opts.push(c); ws.push(tray[c]===1 ? 1 : wOpen);
    }
    if(!opts.length) return null;
    let t=0; for(const w of ws) t+=w; let x=rnd()*t, c=opts[opts.length-1];
    for(let j=0;j<opts.length;j++){ x-=ws[j]; if(x<=0){ c=opts[j]; break; } }
    col.push(c); rem[c]--;
    if(tray[c]===2){ tray[c]=0; load-=2; } else { tray[c]++; load++; }
  }
  return col;
}
function alongOK(cols,C){
  const tray=new Array(C).fill(0); let load=0;
  for(const c of cols){ if(++tray[c]===3){ tray[c]=0; load-=2; } else if(++load>=7) return false; }
  return true;
}

// one clearing order that ignores colours, and where each hex ends up along it
function blindOrder(K,rnd){
  const r=solve(K,K.s,{blind:true, rnd, budget:60000});
  if(!r.ok) return null;
  const s=clone(K.s), trayList=[], holeList=[];
  for(const [t,kind] of r.path){
    if(kind==='turn'){ turn(K,s,t); continue; }
    const v=ray(K,s,t);
    (v===-2?holeList:trayList).push(t); out(K,s,t,v);
  }
  return {trayList, holeList, len:r.path.length};
}

/* ---------- targets ---------- */
const BANDS=[
  {from:1,   to:10,   lo:0,   hi:.2,  C:[2,3],   g:0,   target:'tray full < 20%'},
  {from:11,  to:60,   lo:.3,  hi:.5,  C:[3,4,5], g:.1,  target:'30–50%'},
  {from:61,  to:200,  lo:.5,  hi:.7,  C:[4,5,6], g:.25, target:'50–70%'},
  {from:201, to:500,  lo:.7,  hi:.85, C:[5,6,7], g:.45, target:'70–85%'},
  {from:501, to:1000, lo:.85, hi:1,   C:[6,7,8], g:.65, target:'85%+'},
];
const bandOf=l=>BANDS.find(b=>l>=b.from&&l<=b.to);
const easyLevel=l=>l>=12 && core.hardLevel(l-1);
// where in the band a level aims: hard ones near the top, the one after a hard one near the bottom
function aimFor(l){
  const B=bandOf(l), t=(l-B.from)/Math.max(1,B.to-B.from), w=B.hi-B.lo;
  if(core.hardLevel(l)) return {B, aim:B.hi-Math.min(.03,w*.15), lo:B.lo+w*.6, hi:B.hi, gAim:Math.min(.85,B.g+.15)};
  if(easyLevel(l)) return {B, aim:B.lo+w*.12, lo:B.lo, hi:B.lo+w*.4, gAim:0};
  if(B.from===1) return {B, aim:.06+.06*t, lo:0, hi:B.hi, gAim:0};
  return {B, aim:B.lo+w*(.3+.4*t), lo:B.lo, hi:B.hi, gAim:B.g};
}

/* ---------- intro levels: small boards with only the new thing on them ---------- */
const INTRO={
  // tap, the tray, three of a colour clear (cannot be lost)
  1:{hand:()=>{
    const cells=[[0,0],[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
    const t=[[0,-1,0,0],[1,-1,1,1],[1,0,2,0],[0,1,3,1],[-1,1,4,0],[-1,0,5,1]];
    return hand(cells,[],t.map(([q,r,d,c])=>({type:'normal',q,r,d,c})),2);
  }},
  2:{size:16, p:{walls:0,brk:0,locked:0,pivots:0,holes:0}, C:[4], aim:.1},
  10:{size:18, p:{walls:2,brk:0,locked:0,pivots:0,holes:0}, C:[3,4], aim:.1},
  // three hexes pointing into the hole: they cost no slot
  14:{hand:()=>{
    const cells=[]; for(let q=-2;q<=2;q++) for(let r=-2;r<=2;r++) if(Math.abs(q+r)<=2) cells.push([q,r]);
    const t=[[0,-1,3,0],[1,0,5,0],[-1,1,1,0],               // into the hole at the centre
             [0,-2,0,1],[2,-2,1,1],[2,0,2,2],[0,2,3,2],[-2,2,4,1],[-2,0,5,2]];
    return hand(cells,[[0,0]],t.map(([q,r,d,c])=>({type:'normal',q,r,d,c})),3);
  }},
  // the hex on the rotator's arm and the one it points at block each other until the rotator turns
  16:{hand:()=>{
    const cells=[]; for(let q=-2;q<=2;q++) for(let r=-2;r<=2;r++) if(Math.abs(q+r)<=2) cells.push([q,r]);
    const t=[[0,-1,1,0],[1,-2,4,0],[2,0,2,0],[-2,0,5,1],[2,-2,1,1],[0,2,3,1],[-1,2,4,2],[-1,-1,0,2],[2,-1,2,2]];
    return hand(cells,[],[{type:'pivot',q:0,r:0,arms:[0,2]},...t.map(([q,r,d,c])=>({type:'normal',q,r,d,c}))],3);
  }},
  // the bottom hex slides up, stops on the ◆ and smashes it, which frees the hex on the left
  18:{hand:()=>{
    const cells=[]; for(let q=-2;q<=2;q++) for(let r=-2;r<=2;r++) if(Math.abs(q+r)<=2) cells.push([q,r]);
    const t=[{type:'brk',q:0,r:-1},
             {type:'normal',q:0,r:2,d:0,c:0},{type:'normal',q:-1,r:-1,d:2,c:0},{type:'normal',q:-2,r:1,d:4,c:0},
             {type:'normal',q:2,r:0,d:2,c:1},{type:'normal',q:-1,r:2,d:3,c:1},{type:'normal',q:2,r:-2,d:1,c:1}];
    return hand(cells,[],t,2,true);
  }},
  20:{size:20, p:{walls:0,brk:0,locked:2,pivots:0,holes:0}, C:[3,4], aim:.1, needLock:true},
};
function hand(cells,holes,tiles,C,slides){
  const B={ground:new Set(), holeSet:new Set(holes.map(([q,r])=>k(q,r))), cells, tiles:new Map(), tray:[], slots:E.SLOTS};
  for(const [q,r] of cells) if(!B.holeSet.has(k(q,r))) B.ground.add(k(q,r));
  for(const t of tiles) B.tiles.set(k(t.q,t.r),t);
  return {B, C, slides:!!slides};
}

/* ---------- one level ---------- */
function make(job){
  const daily=job.daily!=null, l=daily ? 61+(job.daily*37)%140 : job.level;
  const seedBase=daily ? 'daily-escape:'+job.daily : 'escape:'+l;
  const intro=!daily && INTRO[l];
  if(intro && intro.hand){
    const {B,C,slides}=intro.hand(), K=compile(B);
    const sol=solve(K,K.s,{slides, budget:200000}), st=bot(K,K.s,1000,core.seeded(seedBase+':bot'));
    return finish(B,K,C,sol,st,{slides});
  }
  const A=intro ? {aim:intro.aim, lo:0, hi:.2, B:{C:intro.C}} : aimFor(daily ? 61+(job.daily*37)%140 : l);
  if(daily) Object.assign(A,{aim:.6, lo:.5, hi:.7, gAim:.25});
  const rnd=core.seeded(seedBase+':colours');
  const size=intro ? intro.size : boardSizeFor(l), minTiles=Math.round(size*.82*.6);
  let best=null, insides=0;
  for(let v=0;v<60 && !(best && best.inside && (best.g>=(A.gAim||0)-.05 || insides>=10));v++){
    const B=makeBoard(size, intro ? intro.p : paramsFor(l), seedBase+(v?'/'+v:''));
    if(intro && intro.needTurn && !B.decoys) continue;
    if(intro && intro.needLock && ![...B.tiles.values()].some(t=>t.type==='locked')) continue;
    let K=compile(B), ord=null;
    if(K.s.req<minTiles) continue;
    for(let tries=0;tries<6 && !ord;tries++){
      const o=blindOrder(K,rnd); if(!o) continue;
      const extra=[...pickSome(o.trayList,o.trayList.length%3,K,rnd), ...pickSome(o.holeList,o.holeList.length%3,K,rnd)];
      if(extra.length){
        // every colour comes in threes: drop a hex or two (removing one never blocks another)
        for(const t of extra){ const [q,r]=K.cells[K.s.pos[t]]; B.tiles.delete(k(q,r)); }
        K=compile(B); continue;
      }
      if(o.trayList.length>=6) ord=o;
    }
    if(!ord) continue;
    const r=colourSearch(K,ord,A,rnd);
    if(!r) continue;
    applyColours(K,B,ord,r.cols,r.holeCols);
    const f=bot(K,K.s,1000,core.seeded(seedBase+':bot')).full, g=A.gAim ? bot(K,K.s,300,rnd,true).full : 0;
    const inside=f>=A.lo-1e-9 && f<=A.hi+1e-9 && (A.hi<.2+1e-9 ? f<.2 : true), d=Math.abs(f-A.aim)+.5*Math.max(0,(A.gAim||0)-g);
    if(inside) insides++;
    if(!best || (inside && !best.inside) || (inside===best.inside && d<best.d)) best={...r, B, K, ord, inside, d, g};
  }
  if(!best) throw new Error('no board for '+JSON.stringify(job));
  const {B,K,C}=best;
  applyColours(K,B,best.ord,best.cols,best.holeCols);
  const sol=solve(K,K.s,{budget:400000});
  const st=bot(K,K.s,1000,core.seeded(seedBase+':bot'));
  st.greedy=bot(K,K.s,500,core.seeded(seedBase+':greedy'),true).full;
  return finish(B,K,C,sol,st,{blindLen:best.ord.len});
}
// n hexes from list that nothing depends on for its countdown (plain hexes, not on a rotator arm)
function pickSome(list,n,K,rnd){
  const arm=new Set(); K.armCells.forEach(a=>{ if(a) a.forEach(c=>arm.add(c)); });
  const ok=list.filter(t=>K.s.type[t]===0 && !arm.has(K.s.pos[t]));
  for(let i=ok.length-1;i>0;i--){ const j=(rnd()*(i+1))|0; [ok[i],ok[j]]=[ok[j],ok[i]]; }
  return ok.slice(0,n);
}
function applyColours(K,B,ord,cols,holeCols){
  ord.trayList.forEach((t,i)=>{ K.s.col[t]=cols[i]; });
  ord.holeList.forEach((t,i)=>{ K.s.col[t]=holeCols[i]; });
  K.list.forEach((t,i)=>{ if(t.type==='normal'||t.type==='locked') t.c=K.s.col[i]; });
}
// pick colours count and spread, then swap colours along the order, to bring the tapper's tray-full rate to the aim
// pick a colour count and spread, then swap colours along the order: first to bring the random tapper's
// tray-full rate to the aim, then (as a tie-break) so that always grabbing a matching colour stops being
// enough on later levels
function colourSearch(K,ord,A,rnd){
  const holeCols=[]; for(let i=0;i<ord.holeList.length;i+=3){ const c=(rnd()*8)|0; holeCols.push(c,c,c); }
  const set=(cols,C)=>{
    ord.trayList.forEach((t,i)=>{ K.s.col[t]=cols[i]; });
    ord.holeList.forEach((t,i)=>{ K.s.col[t]=holeCols[i]%C; });
  };
  const cost=(cols,C)=>{
    set(cols,C);
    const f=bot(K,K.s,200,rnd).full, g=A.gAim ? bot(K,K.s,120,rnd,true).full : 0;
    // the tapper's window comes first: never trade it away for the matcher
    const out=f<A.lo+.02 || f>A.hi-.02 ? .3 : 0;
    return {f, g, c:Math.abs(f-A.aim)+.5*Math.max(0,(A.gAim||0)-g)+out};
  };
  let best=null;
  for(const C0 of A.B.C){
    const C=Math.min(C0,ord.trayList.length/3);
    for(const tau of [0,.35,.7,1]) for(let rep=0;rep<2;rep++){
      const cols=colourAlong(ord.trayList,C,tau,rnd); if(!cols) continue;
      const e=cost(cols,C);
      if(!best || e.c<best.e.c) best={cols, C, e};
    }
  }
  if(!best) return null;
  let {cols,C,e}=best;
  for(let it=0;it<160 && e.c>.015;it++){
    const i=(rnd()*cols.length)|0, j=(rnd()*cols.length)|0;
    if(cols[i]===cols[j]) continue;
    const c2=cols.slice(); [c2[i],c2[j]]=[c2[j],c2[i]];
    if(!alongOK(c2,C)) continue;
    const e2=cost(c2,C);
    if(e2.c<e.c){ cols=c2; e=e2; }
  }
  return {cols, C, f:e.f, dist:e.c, holeCols:holeCols.map(c=>c%C)};
}

function finish(B,K,C,sol,st,extra){
  if(!sol.ok) throw new Error('solver found no way through ('+sol.nodes+' nodes)');
  const slides=sol.path.some(m=>m[1]==='slide');
  const p=core.packer(), loss=Math.round(st.full*100);
  p.put(C,9).put(loss,101).put(sol.path.length,256);
  let q0=1e9,r0=1e9,q1=-1e9,r1=-1e9;
  for(const [q,r] of B.cells){ q0=Math.min(q0,q); r0=Math.min(r0,r); q1=Math.max(q1,q); r1=Math.max(r1,r); }
  const QW=q1-q0+1, RH=r1-r0+1;
  p.put(QW-1,32).put(RH-1,32);
  const has=new Set(B.cells.map(([q,r])=>k(q-q0,r-r0)));
  for(let r=0;r<RH;r++){
    let q=0;
    while(q<QW){
      let a=q; while(a<QW && !has.has(k(a,r))) a++;
      if(a>=QW){ p.put(0,2); break; }
      p.put(1,2).put(a-q,QW-q); q=a;
      let b=q; while(b<QW && has.has(k(b,r))) b++;
      p.put(b-q-1,QW-q); q=b;
    }
  }
  // the page reads cells in this order; re-key the board the same way
  const order=[]; for(let r=0;r<RH;r++) for(let q=0;q<QW;q++) if(has.has(k(q,r))) order.push([q+q0,r+r0]);
  for(const [q,r] of order){
    const key=k(q,r);
    if(B.holeSet.has(key)){ p.put(0,6+6*C); continue; }
    const t=B.tiles.get(key);
    if(!t) p.put(1,6+6*C);
    else if(t.type==='wall') p.put(2,6+6*C);
    else if(t.type==='brk') p.put(3,6+6*C);
    else if(t.type==='pivot') p.put(4,6+6*C).put(t.arms.reduce((m,d)=>m|1<<d,0),64);
    else if(t.type==='locked') p.put(5,6+6*C).put(t.d,6).put(t.c,C).put(t.cnt-1,3);
    else p.put(6+t.d*C+t.c,6+6*C);
  }
  // the solution, as picks from the page's own move list, checked by playing it on the page's rules
  const b=E.copy(B); b.cells=order;
  const s=clone(K.s);
  p.put(slides?1:0,2).put(sol.path.length,256);
  for(const [t,kind] of sol.path){
    const [q,r]=K.cells[s.pos[t]], key=k(q,r), list=E.moveList(b,slides), i=list.indexOf(key);
    if(i<0) throw new Error('solution move not in the page move list');
    p.put(i,list.length);
    const res=E.play(b,key);
    if(res.landed && res.landed.full) throw new Error('page rules: tray full on the solution');
    if(kind==='out') out(K,s,t,ray(K,s,t)); else if(kind==='turn') turn(K,s,t); else { const v=ray(K,s,t); slide(K,s,t,v,HIT); }
  }
  if(E.required(b)) throw new Error('page rules: solution leaves hexes');
  const rec=p.toString();
  return {rec, stats:{loss, greedy:st.greedy==null?null:Math.round(st.greedy*100), jam:Math.round(st.jam*100), par:sol.path.length, C, tiles:K.s.req, nodes:sol.nodes, ...extra}};
}

function meets(st,job){
  if(job.daily!=null) return st.loss>=50 && st.loss<=70;
  const l=job.level;
  if(INTRO[l]) return st.loss<20;
  const A=aimFor(l);
  return st.loss>=Math.round(A.lo*100) && st.loss<=Math.round(A.hi*100) && (A.B.from>1 || st.loss<20);
}
function summary(list){
  const v=list.map(s=>s.loss).sort((a,b)=>a-b);
  return 'tray full '+v[0]+'–'+v[v.length-1]+'% (median '+v[v.length>>1]+'%), colours '+[...new Set(list.map(s=>s.C))].sort().join('/');
}

module.exports={BANDS, make, meets, summary, compile, bot, solve, ray, out, turn, slide, clone, INTRO};

if(require.main===module && process.argv[2]==='selftest'){
  // random taps on generated boards: the fast simulator and EscapeCore must agree after every move
  let n=0, bad=0;
  for(let l=12;l<=1000;l+=23){
    const B=makeBoard(boardSizeFor(l), paramsFor(l), 'escape:'+l);
    for(const t of B.tiles.values()) if(t.c!=null) t.c%=4;
    const K=compile(B), s=clone(K.s), b=E.copy(B), rnd=core.seeded('st'+l);
    for(let step=0;step<200;step++){
      const list=E.moveList(b,true); if(!list.length) break;
      const key=list[(rnd()*list.length)|0], t=s.occ[K.idx.get(key)];
      const res=E.play(b,key);
      if(s.type[t]===4) turn(K,s,t); else { const v=ray(K,s,t); if(v<0) out(K,s,t,v); else slide(K,s,t,v,HIT); }
      n++;
      const mine=[]; for(let i=0;i<K.T;i++) if(s.pos[i]>=0){ const [q,r]=K.cells[s.pos[i]]; mine.push(k(q,r)+':'+s.type[i]+':'+(s.type[i]<2?s.dir[i]:'')); }
      const theirs=[...b.tiles.values()].map(t=>k(t.q,t.r)+':'+TYPE[t.type]+':'+(TYPE[t.type]<2?t.d:''));
      const trayA=b.tray.length, trayB=s.size;
      if(mine.sort().join()!==theirs.sort().join() || trayA!==trayB || !!(res.landed&&res.landed.full)!==s.lost){ bad++; console.log('mismatch at level',l,'step',step); break; }
      if(s.lost) break;
    }
  }
  console.log(n+' moves compared, '+bad+' mismatches');
  process.exit(bad?1:0);
}
