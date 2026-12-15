// Ball Sort levels: deal, random-move bot, A* for the fewest pours.
// A state is an array of tubes (arrays of colour numbers, bottom first); caps[i] is tube i's size.
const core=require('./core');

const top=t=>t[t.length-1];
function runLen(t){ let n=0; for(let i=t.length-1;i>=0&&t[i]===t[t.length-1];i--) n++; return n; }
function pourable(s,caps,a,b){
  const A=s[a], B=s[b];
  if(a===b || !A.length || B.length>=caps[b]) return 0;
  if(B.length && top(B)!==top(A)) return 0;
  return Math.min(runLen(A),caps[b]-B.length);
}
function legal(s,caps){
  const r=[];
  for(let a=0;a<s.length;a++) for(let b=0;b<s.length;b++) if(pourable(s,caps,a,b)) r.push([a,b]);
  return r;
}
function pour(s,caps,a,b){
  const n=pourable(s,caps,a,b), t=s.slice();
  t[a]=s[a].slice(0,s[a].length-n); t[b]=s[b].concat(s[a].slice(s[a].length-n));
  return t;
}
const solved=(s,k)=>s.every(t=>!t.length || (t.length===k && t.every(x=>x===t[0])));

// random legal pours, never straight back the way it came; a run is lost on a dead end or at the move cap
function bot(s0,caps,k,runs,rnd,cap=200){
  let won=0, stuck=0;
  for(let r=0;r<runs;r++){
    let s=s0, last=null, m=0;
    for(;m<cap;m++){
      if(solved(s,k)) break;
      let opts=legal(s,caps);
      if(last) opts=opts.filter(([a,b])=>!(a===last[1]&&b===last[0]));
      if(!opts.length){ stuck++; m=cap; break; }
      const mv=opts[(rnd()*opts.length)|0];
      s=pour(s,caps,mv[0],mv[1]); last=mv;
    }
    if(m<cap && solved(s,k)) won++;
  }
  return {win:won/runs, stuck:stuck/runs};
}

// tubes of one size are interchangeable
const keyOf=(s,caps)=>s.map((t,i)=>caps[i]+':'+t.join('')).sort().join('|');

// each pour moves part of one run: a run with another colour under it (or in a tube too small to finish in)
// has to move at least once, and a colour in r runs needs r-1 merges
function lower(s,caps,k,n){
  const runs=new Array(n).fill(0), must=new Array(n).fill(0);
  for(let i=0;i<s.length;i++){
    const t=s[i];
    for(let j=0;j<t.length;j++){
      if(j && t[j]===t[j-1]) continue;
      runs[t[j]]++;
      if(j>0 || caps[i]<k) must[t[j]]++;
    }
  }
  let h=0;
  for(let c=0;c<n;c++) h+= must[c]===runs[c] ? runs[c] : Math.max(must[c],runs[c]-1);
  return h;
}

// binary heap of [f, tie, id]
function heap(){
  const a=[];
  const less=(x,y)=>x[0]<y[0] || (x[0]===y[0] && x[1]>y[1]);
  return {
    get size(){ return a.length; },
    push(v){ a.push(v); let i=a.length-1; while(i){ const p=(i-1)>>1; if(!less(a[i],a[p])) break; [a[i],a[p]]=[a[p],a[i]]; i=p; } },
    pop(){
      const r=a[0], x=a.pop();
      if(a.length){ a[0]=x; let i=0; for(;;){ const l=2*i+1, rr=l+1; let m=i;
        if(l<a.length && less(a[l],a[m])) m=l; if(rr<a.length && less(a[rr],a[m])) m=rr;
        if(m===i) break; [a[i],a[m]]=[a[m],a[i]]; i=m; } }
      return r;
    }
  };
}

// A* (w=1: fewest pours, proven) or weighted A* (w>1: a good line, not proven). null if over the node cap.
function astar(s0,caps,k,n,w=1,cap=1500000){
  const states=[s0], parent=[-1], g=[0], seen=new Map([[keyOf(s0,caps),0]]);
  const H=heap(); H.push([w*lower(s0,caps,k,n),0,0]);
  let nodes=0;
  while(H.size){
    const [f,gg,id]=H.pop();
    if(gg!==g[id]) continue;
    const s=states[id];
    if(solved(s,k)){
      // states are stored by key, and tubes of one size can sit in either order: replay the chain of keys on s0
      const chain=[]; for(let i=id;i>0;i=parent[i]) chain.push(i);
      const moves=[]; let cur=s0;
      for(const i of chain.reverse()){
        const want=keyOf(states[i],caps), mv=legal(cur,caps).find(([a,b])=>keyOf(pour(cur,caps,a,b),caps)===want);
        moves.push(mv); cur=pour(cur,caps,mv[0],mv[1]);
      }
      return {moves, nodes, exact:w===1};
    }
    if(++nodes>cap) return null;
    for(const [a,b] of legal(s,caps)){
      const t=pour(s,caps,a,b), key=keyOf(t,caps), ng=g[id]+1, old=seen.get(key);
      if(old!=null && g[old]<=ng) continue;
      let j=old;
      if(j==null){ j=states.length; states.push(t); parent.push(id); g.push(ng); seen.set(key,j); }
      else { parent[j]=id; g[j]=ng; }
      H.push([ng+w*lower(t,caps,k,n),ng,j]);
    }
  }
  return {moves:null, nodes, exact:true};
}
function solve(s0,caps,k,n,cap){
  const r=astar(s0,caps,k,n,1,cap);
  if(r) return r;
  for(const w of [1.5,2,3]){ const q=astar(s0,caps,k,n,w,cap); if(q && q.moves) return {...q, exact:false}; }
  return {moves:null, exact:false};
}


/* ---------- levels ---------- */
const PAR_MARGIN=2, LIMIT_MARGIN=4;
const BANDS=[
  {from:1,   to:10,   lo:.6,  hi:1,    target:'bot wins 60%+'},
  {from:11,  to:60,   lo:.25, hi:.5,   target:'25–50%'},
  {from:61,  to:200,  lo:.1,  hi:.25,  target:'10–25%'},
  {from:201, to:500,  lo:.03, hi:.1,   target:'3–10%'},
  {from:501, to:1000, lo:0,   hi:.02,  target:'under 3%'},
];
const bandOf=l=>BANDS.find(b=>l>=b.from&&l<=b.to);
const easyLevel=l=>l>=12 && core.hardLevel(l-1);
const pick=(a,rnd)=>a[(rnd()*a.length)|0];

// win-rate window and aim: hard levels at the hard end of the band, the level after one at the easy end
function aimFor(l){
  const B=bandOf(l), t=(l-B.from)/Math.max(1,B.to-B.from), w=B.hi-B.lo;
  if(core.hardLevel(l)) return {B, lo:B.lo, hi:B.lo+w*.4, aim:B.lo+w*.1};
  if(easyLevel(l)) return {B, lo:B.lo+w*.6, hi:B.hi, aim:B.hi-w*.12};
  return {B, lo:B.lo, hi:B.hi, aim:B.hi-w*(.3+.4*t)};
}
// tube sizes: home tubes are k or a bit bigger; the rest is room to work in
function shapeFor(l,rnd){
  const B=bandOf(l), hard=core.hardLevel(l), easy=easyLevel(l);
  let n,k,spare,grow=[0,0,0,1,1,2], small=false;
  if(B.from===1){ n=l<4 ? 2+(l>1) : pick([3,3,4],rnd); k=l<4 ? 3 : pick([3,4],rnd); spare=2; grow=l<4 ? [0] : [0,0,1]; }
  else if(B.from===11){ n=pick(easy?[4,5]:[4,5,5,6],rnd); k=4; spare=pick([1,1,2],rnd); }
  else if(B.from===61){ n=pick(easy?[5,6]:hard?[6,7]:[5,6,6,7],rnd); k=4; spare=1; }
  else if(B.from===201){ n=pick(easy?[6]:hard?[7]:[6,7],rnd); k=pick([4,4,5],rnd); spare=1; small=rnd()<.25; }
  else { n=pick(easy?[7]:hard?[8]:[7,8],rnd); k=pick(hard?[5]:[4,5,5],rnd); spare=1; small=rnd()<.3; }
  const caps=[];
  for(let i=0;i<n+spare;i++) caps.push(Math.min(7,k+pick(grow,rnd)));
  if(small) caps[caps.length-1]=Math.max(3,k-1);
  return {n,k,caps,empties:B.from===1 ? spare : 1};
}
function deal(n,k,caps,empties,rnd){
  const balls=[];
  for(let c=0;c<n;c++) for(let i=0;i<k;i++) balls.push(c);
  for(let i=balls.length-1;i>0;i--){ const j=(rnd()*(i+1))|0; [balls[i],balls[j]]=[balls[j],balls[i]]; }
  const order=[...caps.keys()];
  for(let i=order.length-1;i>0;i--){ const j=(rnd()*(i+1))|0; [order[i],order[j]]=[order[j],order[i]]; }
  const live=order.slice(empties), s=caps.map(()=>[]);
  if(live.reduce((a,i)=>a+caps[i],0)<balls.length) return null;
  for(const b of balls){ const ok=live.filter(i=>s[i].length<caps[i]); s[pick(ok,rnd)].push(b); }
  // nothing sorted to begin with
  if(s.some(t=>t.length>=k && runLen(t)>=k)) return null;
  return s;
}

const INTRO={
  1:{n:2,k:3,caps:[3,3,3,3],empties:2},
  4:{n:3,k:3,caps:[5,4,3,3],empties:1},
  10:{n:3,k:3,caps:[3,3,3,3,3],empties:2,limit:true},
};

function make(job){
  const daily=job.daily!=null, l=daily ? 61+(job.daily*37)%140 : job.level;
  const seedBase=daily ? 'daily-ball:'+job.daily : 'ball:'+l, rnd=core.seeded(seedBase);
  const intro=!daily && INTRO[l];
  const A=intro ? {lo:.6, hi:1, aim:.9} : daily ? {lo:.1, hi:.25, aim:.17} : aimFor(l);
  let best=null, inside=0;
  for(let v=0;v<4000 && inside<8;v++){
    const sh=intro || shapeFor(l,rnd), s=deal(sh.n,sh.k,sh.caps,sh.empties,rnd);
    if(!s) continue;
    const win=bot(s,sh.caps,sh.k,200,core.seeded(seedBase+':bot')).win;
    const ok=win>=A.lo-1e-9 && win<=A.hi+1e-9;
    if(!ok && best && best.ok) continue;
    const d=Math.abs(win-A.aim);
    if(best && ok===best.ok && d>best.d+.02) continue;
    const r=solve(s,sh.caps,sh.k,sh.n,600000);
    if(!r.moves) continue;
    if(ok) inside++;
    // close calls go to the longer solution (the shorter one on a breather)
    const better=!best || (ok && !best.ok) || d<best.d-.02 || (Math.abs(d-best.d)<=.02 && (easyLevel(l) ? r.moves.length<best.r.moves.length : r.moves.length>best.r.moves.length));
    if(better) best={s, sh, win, ok, d, r};
  }
  if(!best) throw new Error('no board for '+JSON.stringify(job));
  const limit=!daily && (core.hardLevel(l) || (intro && intro.limit));
  return finish(best.s, best.sh, best.win, best.r, limit);
}

function finish(s,sh,win,r,limit){
  const C=core.BallCore, {n,k,caps}=sh, p=core.packer();
  p.put(n-2,9).put(k-3,5).put(caps.length-2,15);
  s.forEach((t,i)=>{ p.put(caps[i]-3,5).put(t.length,caps[i]+1); for(const c of t) p.put(c,n); });
  const opt=r.moves.length, par=opt+PAR_MARGIN, lim=limit ? opt+LIMIT_MARGIN : 0, w=Math.round(win*100);
  p.put(w,101).put(r.exact?1:0,2).put(par,256).put(lim,256).put(opt,256);
  // the solution as picks from the page's own move list, checked on the page's rules
  let cur=s;
  for(const [a,b] of r.moves){
    const list=C.moves(cur,caps), i=list.findIndex(m=>m[0]===a&&m[1]===b);
    if(i<0) throw new Error('solution move not in the page move list');
    p.put(i,list.length); cur=C.pour(cur,caps,a,b);
  }
  if(!C.solved(cur,k)) throw new Error('page rules: solution does not sort the tubes');
  return {rec:p.toString(), stats:{win:w, opt, exact:r.exact, par, limit:lim, n, k, tubes:caps.length, caps:caps.join(''), nodes:r.nodes}};
}

function meets(st,job){
  if(job.daily!=null) return st.win>=10 && st.win<=25;
  const l=job.level;
  if(INTRO[l]) return st.win>=60;
  const A=aimFor(l);
  return st.win>=Math.round(A.B.lo*100) && st.win<=Math.round(A.B.hi*100) && (A.B.from<501 || st.win<3);
}
function summary(list){
  const v=list.map(s=>s.win).sort((a,b)=>a-b), o=list.map(s=>s.opt).sort((a,b)=>a-b);
  const inexact=list.filter(s=>!s.exact).length;
  return 'bot wins '+v[0]+'–'+v[v.length-1]+'% (median '+v[v.length>>1]+'%), optimum '+o[0]+'–'+o[o.length-1]+' pours'+(inexact?' ('+inexact+' best found, not proven)':'');
}

module.exports={BANDS, make, meets, summary, INTRO, PAR_MARGIN, LIMIT_MARGIN, pourable, legal, pour, solved, bot, keyOf, lower, astar, solve, runLen};
