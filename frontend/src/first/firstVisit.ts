/**
 * The first visit: one day becomes a candle, the learner pulls it apart, marks a zone, sets a stop
 * loss, then opens a calm-looking day. It draws its own SVG because Lightweight Charts cannot animate
 * one candle splitting into several. React owns the page around it; everything on the chart is `S`.
 *
 * Sarita's lines are in `script.ts`. Prices are made up.
 */
import { lines, stopHit, stopMissed, stopSet, type Line } from './script';
interface Bar { o: number; h: number; l: number; c: number }
interface Zone { x0: number; x1: number; lo: number; hi: number }
type Did = 't' | 'go' | 'move' | 'set' | Zone;
type Num = 'shown' | 'focus' | 'zoom' | 't' | 'cop' | 'trail' | 'dot' | 'lo' | 'hi' | 'entry' | 'marks' | 'hit';
interface State extends Record<Num, number> { one: boolean; zone: Zone | null; draft: Zone | null; stop: number | null; grip: boolean; mode: '' | 'draw' | 'stop'; tf: boolean }

export interface FirstVisitOptions {
  text(line: Line): string;
  /** English shown under the translated line, or '' for none. */
  english?(line: Line): string;
  /** Says a line and settles when she has finished. With the voice off it settles at once. */
  speak(line: Line): Promise<unknown>;
  hush(): void;
  onDone(): void; onNext(): void }

export function mountFirstVisit(root: HTMLElement, opts: FirstVisitOptions) {

const $ = <T extends HTMLElement = HTMLElement>(i: string) => root.querySelector<T>(`#${i}`)!;
  const svg = root.querySelector<SVGSVGElement>('#c')!, stage = $('stage');
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v)),mix=(a:number,b:number,k:number)=>a+(b-a)*k;
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const rs=(n:number)=>'₹'+(Math.round(n*10)/10);
// Translations are external data, not trusted SVG markup.
const xmlText=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

/* ---- Made-up prices. A practice day runs 9:00 to 17:00, so 1 day = 2 x 4 hours = 4 x 2 hours. ---- */
const path=(pts:number[][])=>Array.from({length:33},(_,i)=>{const k=Math.max(1,pts.findIndex(p=>p[0]>=i)),[a,b]=pts[k-1],[c,d]=pts[k];return mix(b,d,(i-a)/(c-a))});
const merge=(p:number[]):Bar=>({o:p[0],c:p[p.length-1],h:Math.max(...p),l:Math.min(...p)});
const cut=(p:number[],n:number)=>Array.from({length:n},(_,j)=>merge(p.slice(j*32/n,(j+1)*32/n+1)));
const FIRST=path([[0,100],[5,99.3],[8,102],[15,107],[16,106],[24,101.5],[26,101],[32,104]]);
const LAST=path([[0,104],[4,105],[8,102],[13,97.5],[15,96],[16,96.6],[20,98],[24,101],[28,103.6],[32,103]]);
let seed=5;const rnd=()=>((seed=seed*16807%2147483647)/2147483647-.5);
const anchors=[[0,104],[4,111],[9,101.6],[14,113],[18,101.2],[21,110],[23,104]],days=[merge(FIRST)];
for(let i=1;i<24;i++){const k=anchors.findIndex(a=>a[0]>=i),[a,b]=anchors[k-1],[x,y]=anchors[k],o=days[i-1].c,c=i===x?y:mix(b,y,(i-a)/(x-a))+rnd()*1.6;
  days.push({o,c,h:Math.max(o,c)+.2+Math.abs(rnd())*1.6,l:Math.max(100.9,Math.min(o,c)-.2-Math.abs(rnd())*1.6)})}
days[9].l=100.1;days[18].l=99.7;days.push(merge(LAST));
const END=24,ENTRY=104,TURNS=[9,18],SLOTS=26;
const paths:Record<number,number[]>={0:FIRST,[END]:LAST};

/* ---- Everything on the chart is drawn from this one object. ---- */
const S:State={shown:0,focus:0,zoom:1,t:0,one:false,cop:1,trail:0,dot:32,lo:97,hi:109.5,zone:null,draft:null,stop:null,entry:0,marks:0,hit:0,grip:false,mode:'',tf:false};
let G!:ReturnType<typeof geo>;
function geo(){const W=svg.clientWidth,H=svg.clientHeight,pw=W-54,ph=H-(S.zoom>.5?56:28);
  const over=(i:number)=>(i+.5)*pw/SLOTS,x=(i:number)=>i===S.focus?mix(over(i),pw/2,S.zoom):mix(over(i),pw/2+(i-S.focus)*pw*.9,S.zoom);
  const y=(v:number)=>18+(S.hi-v)/(S.hi-S.lo)*(ph-30),bw=mix(pw/SLOTS*.64,Math.min(84,pw*.2),S.zoom),full=Math.min(pw*.66,760);
  return{W,H,pw,ph,x,y,bw,full,price:(py:number)=>S.hi-(py-18)/(ph-30)*(S.hi-S.lo),day:(px:number)=>px/pw*SLOTS-.5}}
const spread=(t:number)=>G.bw+(G.full-G.bw)*t/2;
function candle(d:Bar,x:number,w:number,op=1){if(op<=.01)return'';const{y}=G,up=d.c>=d.o,t=y(Math.max(d.o,d.c)),b=y(Math.min(d.o,d.c)),s=w>24?2.5:1.5;
  return`<g opacity="${op}" stroke="var(--ink)" stroke-width="${s}"><path d="M${x} ${y(d.h)}V${t}M${x} ${b}V${y(d.l)}"/><rect x="${x-w/2}" y="${t}" width="${w}" height="${Math.max(2,b-t)}" rx="${w>24?3:.5}" fill="var(--${up?'paper':'ink'})"/></g>`}
function paint(){
  G=geo();const{W,H,pw,ph,x,y}=G;let o='';
  for(let v=Math.ceil(S.lo/5)*5;v<S.hi;v+=5){const yy=y(v);if(yy<14||yy>ph)continue;o+=`<path d="M0 ${yy}H${pw}" stroke="var(--rule)"/><text x="${pw+8}" y="${yy+4}">${rs(v)}</text>`}
  const z=S.draft||S.zone;
  if(z){const a=(z.x0+.5)*pw/SLOTS,b=(z.x1+.5)*pw/SLOTS,op=1;
    o+=`<rect x="${Math.min(a,b)}" width="${Math.abs(b-a)}" y="${y(z.hi)}" height="${Math.max(1,y(z.lo)-y(z.hi))}" fill="var(--learner)" fill-opacity=".15" stroke="var(--learner)" stroke-width="1.5" opacity="${op}"/>`}
  if(S.entry&&S.stop!=null)o+=`<rect x="0" width="${pw}" y="${y(ENTRY)}" height="${Math.max(0,y(S.stop)-y(ENTRY))}" fill="var(--learner)" opacity="${S.zoom>.5?.05:.09}"/>`;
  for(let i=0;i<Math.min(S.shown,days.length);i++)if(i!==S.focus)o+=candle(days[i],x(i),G.bw*(S.zoom?mix(1,.6,S.zoom):1),1-S.zoom*1.4);
  if(S.shown>S.focus){
    const d=days[S.focus],cx=x(S.focus),p=paths[S.focus],w=spread(S.t),L=cx-w/2;
    if(S.zoom>.5&&p){const f=(S.zoom-.5)*2,known=S.dot>=32;
      if(known)o+=`<g opacity="${f*.55}" stroke="var(--soft)" stroke-dasharray="3 6"><path d="M${L-8} ${y(d.h)}H${L+w+8}M${L-8} ${y(d.l)}H${L+w+8}"/></g>`;
      const by=ph+4,n=S.one?1:2**Math.round(S.t),name=[T(['1 din','1 day']),T(['4 ghante','4 hours']),T(['2 ghante','2 hours'])];
      o+=`<g opacity="${f}"><path d="M${L} ${by}v7H${L+w}v-7" fill="none" stroke="var(--ink)" stroke-width="1.8"/>`;
      if(w>150){o+=`<text x="${L}" y="${by+24}" text-anchor="middle">9:00</text><text x="${L+w}" y="${by+24}" text-anchor="middle">17:00</text>`}
      o+=`<text class="lab" x="${cx}" y="${by+(w>150?26:27)}" text-anchor="middle" style="fill:var(--ink)">${xmlText(n===1?name[0]:`${name[0]} = ${n} × ${name[Math.log2(n)]}`)}</text></g>`;
      if(S.trail>.01){const m=S.dot,pt=(i:number)=>`${L+w*i/32} ${y(p[i])}`,wh=Math.floor(m),q=Array.from({length:wh+1},(_,i)=>pt(i));
        const end=m<32?[L+w*m/32,y(mix(p[wh],p[Math.min(32,wh+1)],m-wh))]:[L+w,y(p[32])];
        o+=`<path d="M${q.join('L')}L${end.join(' ')}" fill="none" stroke="var(--learner)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" opacity="${S.trail}"/>`;
        if(m<32||S.trail===1)o+=`<circle cx="${end[0]}" cy="${end[1]}" r="8" fill="var(--learner)" opacity="${S.trail}"/><text class="lab" x="${end[0]}" y="${end[1]-18}" text-anchor="middle" style="fill:var(--learner)" opacity="${S.trail}">${rs(Math.round(mix(p[wh],p[Math.min(32,wh+1)],m-wh)))}</text>`}
    }
    const k=S.one?0:Math.min(1,Math.floor(S.t)),e=S.one?0:S.t-k,lvl=(j:number,op:number)=>{const n=2**j,s=w/n;return(p?cut(p,n):[d]).map((c,q)=>candle(c,L+s*(q+.5),n===1?Math.min(w,G.bw*1.25):s*.62,op)).join('')};
    o+=lvl(k,S.cop*clamp(1-e*2,0,1));if(e>0)o+=lvl(k+1,S.cop*clamp(e*2.2,0,1));
    if(S.hit&&p&&S.stop!=null){const stop=S.stop,i=p.findIndex(v=>v<=stop);if(i>0){const xi=i-1+(p[i-1]-S.stop)/(p[i-1]-p[i]),n=S.one?1:2**Math.round(S.t),hx=n>1?L+w/n*(Math.floor(Math.min(xi,31.9)*n/32)+.5):cx;o+=`<circle cx="${hx}" cy="${y(S.stop)}" r="${mix(26,11,S.hit)}" fill="none" stroke="var(--learner)" stroke-width="4" opacity="${S.hit}"/>`}}
  }
  if(S.marks)for(const i of TURNS)o+=`<g opacity="${S.marks}"><path d="M${x(i)-9} ${y(days[i].l)+22}l9 -11 9 11" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  if(S.entry){o+=`<path d="M0 ${y(ENTRY)}H${pw}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 5"/><rect x="${pw+2}" y="${y(ENTRY)-12}" width="50" height="24" rx="5" fill="var(--ink)"/><text x="${pw+27}" y="${y(ENTRY)+5}" text-anchor="middle" style="fill:var(--paper)">₹104</text>`;if(S.zoom>.5)o+=`<text class="lab" x="12" y="${y(ENTRY)-8}" style="fill:var(--ink)">${xmlText(T(['Yahan kharida','Bought here']))}</text>`}
  if(S.stop!=null){const s=y(S.stop),g=ENTRY-S.stop;o+=`<path d="M0 ${s}H${pw}" stroke="var(--learner)" stroke-width="3"/><text class="lab" x="12" y="${s+20}" style="fill:var(--learner)">${xmlText(T(['Stop loss','Stop loss']))} · ${xmlText(T(['nuksaan lagbhag','lose about']))} ${rs(g)}</text><rect x="${pw+2}" y="${s-12}" width="50" height="24" rx="5" fill="var(--learner)"/><text x="${pw+27}" y="${s+5}" text-anchor="middle" style="fill:var(--on-learner)">${rs(S.stop!)}</text>`}
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.innerHTML=o;
  const cx=x(S.focus),half=spread(S.t)/2+30,gy=(y(days[S.focus].h)+y(days[S.focus].l))/2;
  for(const[b,s]of[[$('gl'),-1],[$('gr'),1]] as const){b.hidden=!S.grip;b.style.left=cx+s*half+'px';b.style.top=gy+'px';b.classList.toggle('nudge',S.t<.05)}
  const sg=$('stopGrip');sg.hidden=S.mode!=='stop';if(S.stop!=null){sg.style.left=pw*.72+'px';sg.style.top=y(S.stop)+'px';sg.setAttribute('aria-valuenow',String(S.stop));sg.setAttribute('aria-valuetext',rs(S.stop!))}
  $('tf').hidden=!S.tf;$('tf').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(Math.round(S.t)===i)));
  stage.className=`fv-stage ${S.mode}`;
}
let queued=0;const draw=()=>{queued||=requestAnimationFrame(()=>{queued=0;paint()})};

/* ---- Time: every wait belongs to a run, and jumping to another part ends the old run. ---- */
let run=0,wake:(()=>void)|null=null,now:Line|null=null,before:Line|null=null,held=false,ended=false;
const T=(p:Line)=>opts.text(p);const E=(p:Line|null)=>p&&opts.english?opts.english(p):'';const en=(p:Line|null)=>{const e=document.getElementById('line-en');if(e)e.textContent=E(p)};
const alive=(r:number)=>{if(r!==run)throw 0};
const outQ=(k:number)=>1-(1-k)**4,io=(k:number)=>k<.5?4*k**3:1-(-2*k+2)**3/2;
function tween(to:Partial<Record<Num,number>>,ms:number,ease=io){const r=run,keys=Object.keys(to) as Num[],from=Object.fromEntries(keys.map(k=>[k,S[k]])) as Record<Num,number>;if(calm)ms=1;
  return new Promise<void>((ok,no)=>{const t0=performance.now(),f=(t:number)=>{if(r!==run)return no(0);const k=clamp((t-t0)/ms,0,1);for(const q of keys)S[q]=mix(from[q],to[q]!,ease(k));paint();k<1?requestAnimationFrame(f):ok()};requestAnimationFrame(f)})}
/** Waits, and keeps waiting while the learner is on a call or in another tab. */
let talking=0,turn=0;/* She is never cut off by the next line, only by the learner. */
function talk(p:Line){const id=++turn;talking=id;opts.speak(p).catch(()=>{}).then(()=>{if(talking===id)talking=0})}
const quiet=()=>{talking=0;opts.hush()};
const pause=(ms:number)=>{const r=run;return new Promise<void>((ok,no)=>{let t=setTimeout(done,ms);function done(){clearTimeout(t);if(r!==run){no(0);return}if(held||talking){t=setTimeout(done,120);return}wake=null;ok()}wake=()=>{quiet();done()}})};
function show(p:Line,big?:boolean){before=now;now=p;$('prev').textContent=before&&!big?T(before):'';const l=$('line');l.textContent=T(p);en(p);l.className=big?'big':'';void l.offsetWidth;l.classList.add('in');if(!held)talk(p)}
async function say(p:Line,big?:boolean){show(p,big);await pause(1300+T(p).length*48)}
let buttons:Line[]=[];
function act(list:[Line,()=>void,boolean?][]){buttons=list.map(x=>x[0]);$('act').replaceChildren(...list.map(([p,fn,quiet])=>{const b=document.createElement('button');b.className=quiet?'second':'main';b.textContent=T(p);b.onclick=fn;return b}))}
let onDo:((v:Did)=>void)|null=null;/* the scene listens here for what the learner did */
const next=()=>{const r=run;return new Promise<Did>((ok,no)=>{onDo=v=>{onDo=null;r===run?ok(v):no(0)}})};
const did=(v:Did)=>onDo&&onDo(v);
const button=async(p:Line)=>{act([[p,()=>did('go')]]);while(await next()!=='go');act([])};

/* ---- The visit ---- */
const over={zoom:0,lo:93,hi:118};
const base=(n:number)=>Object.assign(S,{shown:1,focus:0,zoom:1,t:0,one:false,cop:1,trail:0,dot:32,lo:97,hi:109.5,zone:null,draft:null,stop:null,entry:0,marks:0,hit:0,grip:false,mode:'',tf:false},
  n>=2&&{...over,shown:END,focus:0},n>=3&&{zone:{x0:-.5,x1:25.5,lo:99,hi:101.5},focus:END-1},n>=4&&{stop:97,entry:1});
const parts:{name:Line;go():Promise<void>}[]=[
 {name:['Ek din','One day'],async go(){
  Object.assign(S,{one:true,t:2,cop:0,trail:1,dot:0});paint();
  show(lines.price);
  await pause(2600);
  tween({dot:15},3200,k=>k).catch(()=>{});await pause(700);show(lines.up);await pause(2700);
  tween({dot:32},3000,k=>k).catch(()=>{});await pause(300);show(lines.down);await pause(3900);
  show(lines.fold);await pause(900);
  await tween({t:0},1100);await tween({cop:1,trail:0},450,outQ);S.one=false;
  await say(lines.candle);
 }},
 {name:['Din ko kholo','Open the day'],async go(){
  Object.assign(S,{trail:.25,grip:true});paint();
  show(lines.open);
  while((await next())!=='t'||S.t<1);
  if(S.t<2){show(lines.halves);while((await next())!=='t'||S.t<2);}
  await say(lines.quarters);
  if(S.t>0){show(lines.join);while((await next())!=='t'||S.t>0);}
  S.tf=true;paint();
  show(lines.timeframes);
  await button(['Samajh aa gaya, aage','Got it, go on']);
 }},
 {name:['Zone','Zone'],async go(){
  Object.assign(S,{shown:1});if(S.zoom<1){base(1)}S.grip=S.tf=false;S.trail=0;
  if(S.t)await tween({t:0},300);
  show(lines.more);
  await tween(over,800);
  await tween({shown:10.9},1900,k=>k);show(lines.turn);await pause(1500);
  await tween({shown:19.9},1800,k=>k);show(lines.again);await pause(1700);
  await tween({shown:END},1100,k=>k);
  S.mode='draw';paint();
  const ask:Line=lines.draw;
  show(ask);let help=()=>act([[['Dikhao kahan','Show me where'],()=>tween({marks:1},250).catch(()=>{}),true]]);help();let tries=0;
  for(;;){const z=await next();if(typeof z==='string')continue;
    const hits=TURNS.filter(i=>days[i].l>=z.lo-.5&&days[i].l<=z.hi+.5).length,tall=z.hi-z.lo>6.5;
    if(hits===2&&!tall){S.zone=z;break}
    S.zone=null;paint();
    show(tall&&hits?lines.thinner:lines.lookAgain);
    if(++tries>1){tween({marks:1},250).catch(()=>{});act([[['Aap bana do','You draw it'],()=>did({x0:8,x1:19,lo:99,hi:101.5}),true]])}
  }
  S.mode='';act([]);const z=S.zone!,a={...z},r=run;
  tween({marks:0},400).catch(()=>{});
  for(let k=0;k<=1;k+=calm?1:.06){alive(r);z.x0=mix(Math.min(a.x0,a.x1),-.5,outQ(k));z.x1=mix(Math.max(a.x0,a.x1),25.5,outQ(k));paint();await new Promise(requestAnimationFrame)}
  z.x0=-.5;z.x1=25.5;paint();
  await say(lines.zone);
 }},
 {name:['Stop loss','Stop loss'],async go(){
  S.focus=END-1;S.entry=1;S.stop=null;paint();
  await say(lines.bought);
  S.stop=103;S.mode='stop';paint();
  show(lines.whereStop);
  const set=()=>act([[['Yahin rakho','Keep it here'],()=>did('set')]]);let warned:number|null=null;
  for(;;){const v=await next();if(v==='move'){set();if(warned!=null&&S.stop!<S.zone!.lo){warned=null;show(lines.better)}continue}
    if(v==='set'){if(S.stop!>=S.zone!.lo&&warned!==S.stop){warned=S.stop;show(lines.tooHigh);continue}break}}
  S.mode='';act([]);paint();const g=rs(ENTRY-S.stop!);
  await say(stopSet(rs(S.stop!),g));
 }},
 {name:['Agla din','Next day'],async go(){
  S.focus=END;S.hit=0;S.mode='';paint();
  show(lines.nextDay);await pause(900);
  await tween({shown:END+1},500);
  await say(lines.calm);
  show(lines.tail);
  await tween({zoom:1,lo:Math.min(93.5,S.stop!-1.5),hi:107},900);
  S.zone=null;S.grip=S.tf=true;paint();
  while((await next())!=='t'||S.t<1);
  const hit=S.stop!>=96;if(hit)await tween({hit:1},350,outQ);
  await pause(700);
  await say(lines.inside,true);
  const g=rs(ENTRY-S.stop!);
  await say(hit?stopHit(rs(S.stop!),g)
   :stopMissed(rs(S.stop!),g));
  await say(lines.notAlways);
  show(lines.done);
  ended=true;opts.onDone();
  act([[['Agla lesson','Next lesson'],opts.onNext],[['Phir se dekho','Watch again'],()=>void play(0),true]]);
 }}];
async function play(n:number){
  const r=++run;onDo=wake=null;quiet();act([]);before=now=null;
  ended=false;base(n);
  try{for(let i=n;i<parts.length;i++){steps(i);await parts[i].go();alive(r)}}catch(e){if(e!==0)throw e}
}
let at=0;
function steps(i:number){$('steps').replaceChildren(...parts.map((p,k)=>{const b=document.createElement('button');b.innerHTML='<i></i>';b.title=T(p.name);b.setAttribute('aria-label',T(p.name));if(k<i)b.className='done';if(k===i)b.setAttribute('aria-current','step');b.onclick=()=>play(k);return b}));at=i}

/* ---- Hands ---- */
const pos=(e:PointerEvent)=>{const b=svg.getBoundingClientRect();return[e.clientX-b.left,e.clientY-b.top]};
let settling=0;
async function settle(to:number){const id=++settling,r=run,from=S.t,t0=performance.now();
  await new Promise<void>(ok=>{const f=(t:number)=>{if(id!==settling||r!==run)return;const k=calm?1:clamp((t-t0)/260,0,1);S.t=mix(from,to,outQ(k));paint();k<1?requestAnimationFrame(f):ok()};requestAnimationFrame(f)});
  if(r===run)did('t')}
for(const[id,s]of[['gl',-1],['gr',1]] as const){const b=$(id);let d:{x:number;off:number;moved:boolean}|null=null;
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);settling++;d={x:e.clientX,off:e.clientX-parseFloat(b.style.left),moved:false}};
  b.onpointermove=e=>{if(!d)return;if(Math.abs(e.clientX-d.x)>4)d.moved=true;if(!d.moved)return;
    const half=Math.max(0,s*(e.clientX-d.off-G.x(S.focus))-30);S.t=clamp((half*2-G.bw)/(G.full-G.bw)*2,0,2);draw()};
  b.onpointerup=b.onpointercancel=()=>{if(!d)return;const m=d.moved;d=null;settle(m?Math.round(S.t):S.t>1.5?0:Math.round(S.t)+1)};
  b.onkeydown=e=>{const k={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,Enter:1,' ':1}[e.key];if(k){e.preventDefault();settle(clamp(Math.round(S.t)+k,0,2))}}}
$('tf').replaceChildren(...['1D','4H','2H'].map((n,i)=>{const b=document.createElement('button');b.textContent=n;b.onclick=()=>settle(i);return b}));
let box:{a:number[];stop?:boolean}|null=null;
const corner=(a:number[],b:number[]):Zone=>({x0:G.day(a[0]),x1:G.day(b[0]),lo:G.price(Math.max(a[1],b[1])),hi:G.price(Math.min(a[1],b[1]))});
const stopTo=(v:number)=>{S.stop=clamp(Math.round(v*2)/2,93,103);draw();did('move')};
svg.onpointerdown=e=>{if(S.mode==='draw'){svg.setPointerCapture(e.pointerId);const p=pos(e);if(box){finish(p);return}box={a:p};S.zone=null}
  else if(S.mode==='stop'){svg.setPointerCapture(e.pointerId);box={a:[],stop:true};stopTo(G.price(pos(e)[1]))}};
svg.onpointermove=e=>{if(!box)return;const p=pos(e);if(S.mode==='draw'){S.draft=corner(box.a,p);draw()}else if(S.mode==='stop'&&box.stop)stopTo(G.price(p[1]))};
function finish(p:number[]){if(!box)return;const z=corner(box.a,p);box=null;S.draft=null;S.zone=z;draw();did(z)}
svg.onpointerup=e=>{if(!box)return;if(S.mode!=='draw'){box=null;return}const p=pos(e);if(Math.hypot(p[0]-box.a[0],p[1]-box.a[1])>8)finish(p);/* else: two-tap drawing, wait for the second corner */};
svg.onpointercancel=()=>{box=null;S.draft=null;draw()};
const onEsc=(e:KeyboardEvent)=>{if(e.key==='Escape'){box=null;S.draft=null;draw()}};
addEventListener('keydown',onEsc);
{const b=$('stopGrip');let d:number|null=null;b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);d=e.clientY-G.y(S.stop!)};b.onpointermove=e=>{if(d!=null)stopTo(G.price(e.clientY-d))};b.onpointerup=b.onpointercancel=()=>{d=null};
 b.onkeydown=e=>{const k={ArrowUp:.5,ArrowDown:-.5}[e.key];if(k){e.preventDefault();stopTo(S.stop!+k)}}}
$('words').onclick=()=>wake&&wake();
function words(){
  if(now){$('line').textContent=T(now);en(now);$('prev').textContent=before&&!$('line').classList.contains('big')?T(before):''}
  $('act').querySelectorAll('button').forEach((b,i)=>{b.textContent=T(buttons[i])});steps(at);draw()}
const ro=new ResizeObserver(draw);ro.observe(stage);


void play(0);
return {
  /** The language or a translation changed. */
  refresh: words,
  /** Stop moving on by itself, for a call or a hidden tab. */
  hold(on: boolean) { if (on === held) return; held = on; if (on) quiet(); else if (now) talk(now); },
  /** Say the current line again: the voice was turned on, or the language changed. */
  repeat() { if (now && !held) talk(now); },
  finished: () => ended,
  destroy() { run++; quiet(); wake = null; onDo = null; ro.disconnect(); removeEventListener('keydown', onEsc); cancelAnimationFrame(queued); },
};
}
