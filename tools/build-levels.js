// Builds one game's levels offline and writes them into index.html.
//   node tools/build-levels.js <game> sample          20 levels per band: their numbers against the targets
//   node tools/build-levels.js <game> build           1000 levels and the daily pool, written into index.html
//   node tools/build-levels.js <game> one <level|dN>  one level (dN: daily board N), with its numbers
// games: escape, slide, ball, flow. Work runs in 4 processes; finished boards are kept in tools/.cache so
// a stopped build picks up where it left off (delete the cache file after changing a generator).
const fs=require('fs'), path=require('path'), {spawn}=require('child_process');
const core=require('./core');

const [game,cmd,...args]=process.argv.slice(2);
const MODS={escape:'./escape', slide:'./slide', ball:'./ball', flow:'./flow'};
if(!MODS[game]){ console.error('usage: node tools/build-levels.js <escape|slide|ball|flow> <sample|build|one> …'); process.exit(1); }
const G=require(MODS[game]);
const LEVELS=1000, DAILY=400, PROCS=4;
const CACHE=path.join(__dirname,'.cache');

const jobName=j=>j.daily!=null ? 'd'+j.daily : String(j.level);
const parseJob=s=>s[0]==='d' ? {daily:+s.slice(1)} : {level:+s};
const bandOf=l=>G.BANDS.find(b=>l>=b.from&&l<=b.to);

function runOne(job){
  const t0=Date.now(), r=G.make(job);
  return {job:jobName(job), rec:r.rec, stats:r.stats, ok:G.meets(r.stats,job), secs:(Date.now()-t0)/1000};
}

// spread jobs over PROCS workers; each result line is appended to the cache as it arrives
function runAll(jobs,cacheFile){
  fs.mkdirSync(CACHE,{recursive:true});
  const done=new Map();
  if(fs.existsSync(cacheFile)) for(const line of fs.readFileSync(cacheFile,'utf8').split('\n')) if(line){ const r=JSON.parse(line); done.set(r.job,r); }
  const todo=jobs.filter(j=>!done.has(jobName(j)));
  if(!todo.length) return Promise.resolve(done);
  process.stderr.write(todo.length+' to build ('+done.size+' cached)\n');
  return new Promise(res=>{
    let next=0, running=0, n=0;
    const go=()=>{
      if(next>=todo.length && !running) return res(done);
      while(running<PROCS && next<todo.length){
        const j=todo[next++]; running++;
        const p=spawn(process.execPath,[__filename,game,'work',jobName(j)],{stdio:['ignore','pipe','inherit']});
        let buf=''; p.stdout.on('data',d=>buf+=d);
        p.on('close',()=>{
          running--;
          for(const line of buf.split('\n')) if(line){ const r=JSON.parse(line); done.set(r.job,r); fs.appendFileSync(cacheFile,line+'\n'); }
          if(++n%20===0) process.stderr.write(n+'/'+todo.length+'\n');
          go();
        });
      }
    };
    go();
  });
}

function sampleJobs(){
  const intro=core.INTROS[game]||{}, jobs=[];
  for(const B of G.BANDS){
    const pool=[]; for(let l=B.from;l<=B.to;l++) if(!intro[l]) pool.push(l);
    const n=Math.min(20,pool.length);
    for(let k=0;k<n;k++) jobs.push({level:pool[Math.round(k*(pool.length-1)/Math.max(1,n-1))]});
  }
  for(const l in intro) jobs.push({level:+l});
  return jobs;
}

function table(results){
  const intro=core.INTROS[game]||{}, rows=[];
  rows.push('| band | target | got | in target | s/level |','|---|---|---|---|---|');
  for(const B of G.BANDS){
    const rs=results.filter(r=>r.job[0]!=='d' && !intro[+r.job] && bandOf(+r.job)===B);
    if(!rs.length) continue;
    const ok=rs.filter(r=>r.ok).length, secs=rs.reduce((a,r)=>a+r.secs,0)/rs.length;
    rows.push('| '+B.from+'–'+B.to+' | '+B.target+' | '+G.summary(rs.map(r=>r.stats))+' | '+ok+'/'+rs.length+' | '+secs.toFixed(1)+' |');
  }
  const ir=results.filter(r=>intro[+r.job]);
  if(ir.length) rows.push('', 'intro levels: '+ir.map(r=>r.job+' ('+G.summary([r.stats])+')').join(', '));
  return rows.join('\n');
}

(async()=>{
  if(cmd==='work'){
    for(const s of args) process.stdout.write(JSON.stringify(runOne(parseJob(s)))+'\n');
    return;
  }
  if(cmd==='one'){
    const r=runOne(parseJob(args[0]));
    console.log(JSON.stringify(r,null,1));
    return;
  }
  if(cmd==='sample'){
    const res=await runAll(sampleJobs(), path.join(CACHE,game+'-sample.jsonl'));
    const list=sampleJobs().map(j=>res.get(jobName(j)));
    for(const r of list) console.log(r.job.padStart(5), r.ok?'ok ':'MISS', r.secs.toFixed(1)+'s', JSON.stringify(r.stats));
    console.log('\n'+table(list));
    return;
  }
  if(cmd==='build'){
    const jobs=[];
    for(let l=1;l<=LEVELS;l++) jobs.push({level:l});
    for(let d=0;d<DAILY;d++) jobs.push({daily:d});
    const res=await runAll(jobs, path.join(CACHE,game+'-build.jsonl'));
    const list=jobs.map(j=>res.get(jobName(j)));
    const bad=list.filter(r=>!r.ok || !r.rec);
    console.log('\n'+table(list));
    console.log('daily pool: '+G.summary(list.filter(r=>r.job[0]==='d').map(r=>r.stats)));
    if(bad.length) console.log('off target: '+bad.map(r=>r.job).join(' '));
    const recs=list.map(r=>r.rec);
    core.writeLevels(game,'LEVELS.'+game+"={n:"+LEVELS+",d:"+DAILY+",v:'"+recs.join(' ')+"'};");
    const total=recs.reduce((a,s)=>a+s.length+1,0);
    console.log('wrote '+recs.length+' records, '+total+' bytes ('+(total/recs.length).toFixed(1)+' per record)');
    return;
  }
  console.error('unknown command '+cmd); process.exit(1);
})();
