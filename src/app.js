/* DiYou 主应用入口：画布渲染、交互、音乐调度、花谱、化境与分享 */
import {
  ASSET_VER, HUM_MAX, clamp, CN_T, CN_C, CN_SAY,
  NOTE_ORDER, NOTE_OF, SOLF, DEG_STEP, SEMI2DEG, songDeg,
  CUSTOM_SONG, PENTA, AUTO_CHORDS_A, AUTO_CHORDS_B,
  HUM_KEYS, COLOR_MEAN, GUIDE_STEPS,
} from './config.js';
import { getAC, audio, voice, bassVoice, sfx } from './audio.js';
import { noteLabel, durMark, yinPitch, analyzeOfflinePCM, imageToMelody, makeHumSong } from './melody.js';
import { humPayload, humFromPayload, encodeShareUrl, decodeShareHash } from './share.js';

const $=s=>document.querySelector(s);
const c=$('#scene'), ctx=c.getContext('2d');
const wc=$('#wrap-canvas'), wctx=wc.getContext('2d');
const hc=$('#here-canvas'), hctx=hc.getContext('2d');
const ASSET=window.ASSET_MAP||{};
const C=()=>window.devicePixelRatio||1;

// ---------- 资源 ----------
const store=new Map();
function img(id){
  let o=store.get(id);
  if(!o){
    o=new Image(); o.decoding='async';
    o.ready=new Promise(r=>{o.onload=o.onerror=()=>{o.ok=o.naturalWidth>0;r();};});
    o.src=(ASSET[id]||('assets/'+id+'.webp'))+'?v='+ASSET_VER;
    store.set(id,o);
  }
  return o;
}
const headOf=(k,p)=>kinds[k].id+p+'h';
const stemOf=(k,p)=>ASSET[kinds[k].id+p+'s']?kinds[k].id+p+'s':kinds[k].type+p+'s';
function rgba(col,v){
  let r,g,b;
  if(col[0]==='#'){r=parseInt(col.slice(1,3),16);g=parseInt(col.slice(3,5),16);b=parseInt(col.slice(5,7),16);}
  else{const m=col.match(/\d+/g);r=+m[0];g=+m[1];b=+m[2];}
  return `rgba(${r},${g},${b},${v})`;
}

const nameOf=k=>{const t=kinds[k];return (CN_C[t.color]||t.color)+'色'+(CN_T[t.type]||t.name);};
const MIX_SAY=mixes.map((m,i)=>CN_SAY[i]||m.say);

// ---------- 状态 ----------
let list=[], loose=[], pot=null, mode='arrange';
let active=0, selected=null, history=[];
let vasePicked=false; // 进入页面先引导选花瓶，未选前点花只提醒
const chosen={}; // 每个花型记住上次选的颜色
const props={};
const bunch={x:0,y:0,vx:0,vy:0};
const TIE=468; // 包装收口 / 蝴蝶结位置（逻辑 Y）
let wrapPaper=0;
const wrap={on:false,b:0,bv:0,f:0,fv:0,k:1,kv:0,sx:1,sy:1};
let giftData=null;

// ---------- 物理 ----------
const tune=(over,ms)=>{const k=4*over/(ms/1000)**2/100,cc=4*Math.sqrt(k)/10;return{K:k,D:cc};};
function spring(o,key,vkey,target,K,D,dt){
  const F=(target-o[key])*K - o[vkey]*D;
  o[vkey]+=F*dt; o[key]+=o[vkey]*dt;
}

// ---------- 光影（照搬原作） ----------
const by=(a,b)=>a.rest.y-b.rest.y;
const around=f=>list.filter(o=>o===f||o.mode==='in').sort(by);
function lightOn(f){
  const all=around(f),n=all.length,i=all.indexOf(f),x=f.rest.x+f.cx,y=f.rest.y+f.cy,[dark,glow,k]=light[tone(f.dot)](f.dot),back=n>2?.10*(1-i/(n-1)):0;
  const out=[['multiply',dark,x-f.r*.38,y-f.r*.42,f.r*1.75,back,.62,.32],['screen',glow,x-f.r*.42,y-f.r*.48,f.r*1.05,k,0,0]];
  for(const o of all.slice(i+1)){const X=o.rest.x+o.cx,Y=o.rest.y+o.cy;if(Math.hypot(X-x,Y-y)<o.r+f.r)out.push(['multiply',dark,X+o.r*.1,Y+o.r*.12,o.r*1.34,.6,0,.62]);}
  return out;
}
const gloom=f=>[['screen','#f2d060',MX-150,MY-170,240,.13,0,0],['multiply','#3f6a5c',MX,MY+22,150,.62,0,.1],
  ...(f?around(f):list.filter(o=>o.mode==='in')).map(h=>['multiply','#4f7a68',h.rest.x+h.cx+h.r*.12,h.rest.y+h.cy+h.r*.28,h.r*1.35,.5,0,.5])];

// ---------- 坐标 ----------
let W=0,H=0,V=1,S=1,OX=0,OY=0,dpr=1;
function resize(){
  const el=$('#app'); W=el.clientWidth; H=el.clientHeight; dpr=Math.min(C(),2);
  const trayH=$('#tray').offsetHeight||204;
  document.documentElement.style.setProperty('--tray-h', trayH+'px');
  // 场景可用竖带：顶部避开标题栏，底部避开花盘 + 悬浮按钮行
  const TOP=124, BOTTOM=trayH+70;
  // 花束整体包围盒：最高花头 ~ -172；花瓶口在 MY=352、瓶底/地板在 FLOOR=537（放大花瓶后底沿到 556）
  const Y_TOP=-172, Y_BOT=566, BOXH=Y_BOT-Y_TOP;
  const availH=Math.max(220,H-TOP-BOTTOM);
  V=Math.min(W/556, availH/BOXH, 1.12); S=V*dpr;
  [c,wc,hc].forEach(cv=>{cv.width=W*dpr;cv.height=H*dpr;cv.style.width=W+'px';cv.style.height=H+'px';});
  // OX/OY 是物理像素（canvas 坐标系），需乘 dpr；Xp/Yp 输出即物理坐标
  OX=(W/2-MX*V)*dpr;
  // 让逻辑 Y_TOP 对齐到 TOP（CSS px），整束完整落在安全竖带内：不裁顶、不被花盘挡
  OY=(TOP-Y_TOP*V)*dpr;
  dressVase(); dressGreens(); list.forEach(redraw);
}
const Xp=x=>OX+x*S, Yp=y=>OY+y*S;

// ---------- 烘焙贴图（含 multiply/screen 光影） ----------
function bake(id,dim,k,a,flip,spots,X,Y){
  const pic=img(id); if(!pic.ok) return null;
  let w,h,ax,ay;
  if(dim){[w,h,ax,ay]=dim;}else{w=pic.naturalWidth;h=pic.naturalHeight;ax=w/2;ay=h;}
  const rad=a/D,co=Math.cos(rad),si=Math.sin(rad);
  const box=[[-ax,-ay],[w-ax,-ay],[-ax,h-ay],[w-ax,h-ay]];
  const pts=box.map(([i,j])=>[flip*(i*co-j*si)*k,(i*si+j*co)*k]);
  const x0=Math.min(...pts.map(p=>p[0])), y0=Math.min(...pts.map(p=>p[1]));
  const x1=Math.max(...pts.map(p=>p[0])), y1=Math.max(...pts.map(p=>p[1]));
  const scale=S||1;
  const cv=document.createElement('canvas');
  cv.width=Math.max(2,Math.ceil((x1-x0)*scale)+2); cv.height=Math.max(2,Math.ceil((y1-y0)*scale)+2);
  const g=cv.getContext('2d'); g.imageSmoothingQuality='high';
  g.save(); g.setTransform(scale,0,0,scale,1-x0*scale,1-y0*scale);
  g.scale(flip,1); g.rotate(rad); g.scale(k,k); g.drawImage(pic,-ax,-ay,w,h); g.restore();
  if(spots){
    for(const mode of ['multiply','screen']){
      const sx=document.createElement('canvas'); sx.width=cv.width; sx.height=cv.height;
      const sg=sx.getContext('2d'); let any=false;
      for(const s of spots){
        if(s[0]!==mode) continue;
        const [m,col,x,y,r,p,q,from]=s; if(!p&&!q) continue; any=true;
        const X1=(x-X-x0)*scale+1, Y1=(y-Y-y0)*scale+1, R=Math.max(1,r*scale);
        const d=sg.createRadialGradient(X1,Y1,0,X1,Y1,R);
        d.addColorStop(clamp(from,0,1),rgba(col,p)); d.addColorStop(1,rgba(col,q));
        sg.fillStyle=d; sg.fillRect(0,0,sx.width,sx.height);
      }
      if(any){sg.globalCompositeOperation='destination-in'; sg.drawImage(cv,0,0);
        g.globalCompositeOperation=mode; g.drawImage(sx,0,0);}
    }
    g.globalCompositeOperation='source-over';
  }
  return {c:cv, ox:1-x0*scale, oy:1-y0*scale};
}
function stamp(g,p,x,y,t,s,sy=s){
  if(!p) return;
  const co=Math.cos(t),si=Math.sin(t);
  g.setTransform(co*s,si*s,-si*sy,co*sy,Xp(x),Yp(y));
  g.drawImage(p.c,-p.ox,-p.oy);
}

// ---------- 花：排布（照搬原作 seat） ----------
const heft=k=>clamp(bulk[kinds[k].type][0]-.5,0,1);
function slotFor(k,taken=new Set(list.map(f=>f.slot))){
  let best=0,low=Infinity;
  slots.forEach((s,i)=>{const cc=s[5]*.16+Math.abs(s[4]-heft(k));if(!taken.has(i)&&cc<low){low=cc;best=i;}});
  return best;
}
function poseFor(k,slot){const pl=A[kinds[k].type].length; return (slots[slot][3]||0)%pl;}
function seat(f){
  const K=kinds[f.kind],G=A[K.type][f.pose],[sx,sy,z]=slots[f.slot],flip=sx>MX+10?-1:1,u=U*Math.sqrt(z)*Math.min(1.32,bulk[K.type][1]);
  let x=sx,y=sy;
  const long=()=>Math.max(u,Math.hypot(x-MX,MY+20-y)/6.1),turn=()=>aim(G.c,long(),(MX+(x-MX)*.11-x)*flip,MY+4-y);
  let a=turn();const [w,h,ax,ay]=G.h,spin=(i,j)=>[flip*(i*Math.cos(a/D)-j*Math.sin(a/D)),i*Math.sin(a/D)+j*Math.cos(a/D)];
  const box=[[-ax,-ay],[w-ax,-ay],[-ax,h-ay],[w-ax,h-ay]].map(([i,j])=>spin(i,j).map(v=>v*u/150)),xs=box.map(b=>b[0]);
  x=clamp(x,2-Math.min(...xs),558-Math.max(...xs));y=Math.max(y,-92-Math.min(...box.map(b=>b[1])));a=turn();
  const [cx,cy]=spin((w/2-ax)*u/150,(h/2-ay)*u/150);
  Object.assign(f,{G,flip,u,a,rest:{x,y},len:long(),cx,cy,r:Math.sqrt(w*h)/2*u/150,dot:K.dot,front:0,lean:Math.atan2(x-MX,MY-y),dirty:true});
}
function make(kind,{slot,pose}={}){
  slot=slot??slotFor(kind); pose=pose??poseFor(kind,slot);
  const f={kind,slot,pose,mode:'fly',x:MX,y:FLOOR+20,vx:0,vy:0,t:.5,vt:0,s:0,vs:0,head:null,stem:null,dirty:true};
  seat(f); return f;
}
function redraw(f){
  const {x,y}=f.rest;
  f.head=bake(headOf(f.kind,f.pose),f.G.h,f.u/150,f.a,f.flip,lightOn(f),x,y);
  f.stem=bake(stemOf(f.kind,f.pose),f.G.s,f.len/150,f.a,f.flip,gloom(f),x,y);
  if(f.head&&f.stem) f.dirty=false;
}
const vaseRetry=new Set(), greenRetry=new Set();
function dressVase(){
  if(!pot){ props.back=null; props.vase=null; return; }
  props.back=bake(pot.back,A.misc[pot.back],pot.k,0,1,null,0,0);
  props.vase=bake(pot.id,A.misc[pot.id],pot.k,0,1,null,0,0);
  // 花瓶/瓶背贴图懒加载首次未就绪时，就绪后重烘焙一次（Set 防循环）；否则 scene 因 !props.vase 直接返回导致整页空白
  if(!props.vase||!props.back){
    for(const id of [pot.id,pot.back]) if(!vaseRetry.has(id)){ vaseRetry.add(id); img(id).ready.then(dressVase); }
  }
}
function dressGreen(g){
  const dim=A.misc[g.id]||A[g.id];
  g.pic=bake(g.id,dim,g.k,g.a,1,gloom(),g.x,g.y); g.dirty=false;
  if(!g.pic && !greenRetry.has(g.id)){ greenRetry.add(g.id); img(g.id).ready.then(()=>dressGreen(g)); }
}
function dressGreens(){greens.forEach(dressGreen);}

// ---------- 包装纸（三层透明贴图：back 后层 / front 前层 / bow 蝴蝶结） ----------
const sheets=p=>['back','front','bow'].map(k=>'wrap-'+p.id+'-'+k);
const WRAP_K=1/2.05;
let wrapReq=0;
function dressWrap(){
  const p=papers[wrapPaper];
  const o=sheets(p).map((id,i)=>bake(id,[p.back,p.front,p.bow][i],WRAP_K,0,1,null,0,0));
  props.wrap=o.every(Boolean)?o:null;
}
// 进入包装态：后纸先托起 → 前纸收拢 → 蝴蝶结弹起（由 step 里的弹簧驱动）
function primeWrap(){
  wrap.on=true; wrap.b=0; wrap.f=0; wrap.k=0; wrap.bv=0; wrap.fv=0; wrap.kv=0;
  const seq=++wrapReq, p=papers[wrapPaper];
  Promise.all(sheets(p).map(id=>img(id).ready)).then(()=>{
    if(seq!==wrapReq || (mode!=='wrap' && mode!=='here')) return;
    dressWrap();
  });
  dressWrap();
}
// 切换包装纸：等目标 3 层贴图就绪后再替换，避免中间闪回花瓶态
function switchPaper(i){
  if(wrapPaper===i) return;
  wrapPaper=i; updatePapers(); sfx('paper');
  const seq=++wrapReq, p=papers[i];
  Promise.all(sheets(p).map(id=>img(id).ready)).then(()=>{
    if(seq!==wrapReq || wrapPaper!==i) return;
    const o=sheets(p).map((id,idx)=>bake(id,[p.back,p.front,p.bow][idx],WRAP_K,0,1,null,0,0));
    if(!o.every(Boolean)) return;
    props.wrap=o;
    if(mode==='wrap'){ wrap.b=.92; wrap.f=.84; wrap.k=.94; wrap.bv=0; wrap.fv=0; wrap.kv=0; }
  });
}
// i: 0 back, 1 front, 2 bow；p: 出现进度 0→1；ks: 包装页相对 arrange 烘焙比例的缩放系数
function sheet(g,i,p,rise,shrink,ks=1){
  const o=props.wrap&&props.wrap[i]; if(!o||p<.004) return;
  const u=1-p,even=(wrap.sx+wrap.sy)/2,sx=(i<2?wrap.sx:even)*(1-u*shrink)*ks,sy=(i<2?wrap.sy:even)*ks;
  g.globalAlpha=clamp(p*5,0,1);
  stamp(g,o,MX,TIE+u*rise,0,i<2?sx:sx*wrap.k,i<2?sy:sy*(2-wrap.k)*.5+.5*wrap.k);
  g.globalAlpha=1;
}
// 花茎 / 绿叶收拢到包装纸轮廓内
const SIDE=[[40,468],[112,446],[172,404],[206,356],[224,306],[262,240],[300,40],[900,-900]];
function gather(g){
  if(!props.wrap||wrap.f<.004) return;
  const u=1-wrap.f,sx=wrap.sx*(1-u*.12),at=([x,y])=>[x*sx-(x<100?0:3),TIE+u*560+(y-TIE)*wrap.sy];
  g.setTransform(S,0,0,S,OX,OY); g.beginPath();
  SIDE.map(at).forEach(([x,y],i)=>i?g.lineTo(MX+x,y):g.moveTo(MX+x,y));
  [...SIDE].reverse().map(at).forEach(([x,y])=>g.lineTo(MX-x,y));
  g.closePath(); g.clip();
}

// 单根花茎沿“花头→瓶口(MX,MY)”轴线裁剪：只保留到瓶内 pot.deep 深处，
// 超出瓶底/瓶侧的茎尖一律切掉（对应原版 tuck()），避免长茎漏到花瓶下方。
function tuck(g,f){
  const dx=MX-f.rest.x, dy=MY-f.rest.y, d=Math.hypot(dx,dy)||1, a=dx/d, b=dy/d;
  const deep=d+(pot.deep||28); // 静止 gap=0：裁到瓶口内 pot.deep
  const c=Math.cos(f.t)*S, n=Math.sin(f.t)*S;
  g.save();
  g.setTransform(c,n,-n,c,Xp(f.x),Yp(f.y));
  g.beginPath();
  const poly=[[deep,-900],[deep,900],[-900,900],[-900,-900]];
  poly.forEach(([u,v],i)=>{const X=a*u-b*v, Y=b*u+a*v; i?g.lineTo(X,Y):g.moveTo(X,Y);});
  g.closePath(); g.clip();
}
function untuck(g){ g.restore(); }

// ---------- 渲染 ----------
function scene(g){
  g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,g.canvas.width,g.canvas.height);
  const drawLoose=()=>{
    if(!loose.length) return;
    for(const f of loose){
      if(f.stem) stamp(g,f.stem,f.x,f.y,f.t,f.s);
      if(f.head) stamp(g,f.head,f.x,f.y,f.t,f.s);
    }
  };
  const wrapOn=(mode==='wrap'||mode==='here')&&props.wrap;
  if(!wrapOn && !props.vase){ drawLoose(); drawSparks(g); g.setTransform(1,0,0,1,0,0); return; }
  const ordered=list.filter(f=>f.head).slice().sort(by);
  const ox=OX,oy=OY,ov=V,os=S; OX+=bunch.x*S; OY+=bunch.y*S;
  if(wrapOn && (mode==='wrap'||mode==='here')){
    // 包装页 / 接收页：花束在独立预览区内按“包装纸实际外框 + 花头”等比缩放居中
    const scrEl=$(mode==='wrap'?'#wrap-screen':'#here-screen');
    const sr=scrEl.getBoundingClientRect();
    let tr;
    if(mode==='wrap'){ tr=$('#wrap-stage').getBoundingClientRect(); }
    else {
      const hd=$('#here-screen .hd').getBoundingClientRect(), card=$('#receive-card').getBoundingClientRect();
      tr={left:sr.left,width:sr.width,top:hd.bottom,height:Math.max(140,card.top-hd.bottom-4)};
    }
    const topPx=(tr.top-sr.top)+6;
    const availW=Math.max(160,(tr.width||W)-20);
    const availH=Math.max(120,(tr.height||H)-12);
    const p=papers[wrapPaper], bk=p.back, bw=p.bow;
    let yTop=TIE-bk[3]*WRAP_K, yBot=Math.max(TIE+(bk[1]-bk[3])*WRAP_K, TIE+(bw[1]-bw[3])*WRAP_K);
    let xL=MX-bk[2]*WRAP_K, xR=MX+(bk[0]-bk[2])*WRAP_K;
    for(const f of ordered){
      const cx=f.rest.x+(f.cx||0), cy=f.rest.y+(f.cy||0), r=(f.r||60)+8;
      yTop=Math.min(yTop,cy-r); xL=Math.min(xL,cx-r); xR=Math.max(xR,cx+r);
    }
    const boxW=xR-xL, boxH=yBot-yTop, boxCx=(xL+xR)/2;
    V=Math.min(availW/boxW, availH/boxH, 1.08); S=V*dpr;
    OX=((tr.left-sr.left)+tr.width/2-boxCx*V)*dpr;
    OY=(topPx+(availH-boxH*V)/2-yTop*V)*dpr;
  }
  // 贴图按 arrange 时的 os 烘焙；包装/接收页缩放变化时用 kScale 补偿，保证与预览框 1:1 对齐
  const kScale=(wrapOn && os)?S/os:1;
  // 接收页(here)复用 arrange 布局的 OY，让花束完整展示在底部卡片之上、不被遮挡
  // 静止时花瓶口就在 MY（与茎汇聚点 MY+4 对齐）；MY+pot.low 是瓶底/阴影线。
  // 之前误用 stand=MY+pot.low+8（瓶底线）当盖章 Y，导致花瓶整体下移 ~179、茎够不到瓶口。
  const mouthY=MY;
  const drawStems=(tuckClip=false)=>{
    for(const gr of greens){ if(gr.g>.02&&gr.pic){g.globalAlpha=clamp(gr.g*2,0,1); stamp(g,gr.pic,gr.x,gr.y,gr.a,gr.k*kScale); g.globalAlpha=1;} }
    for(const f of ordered){
      if(!f.stem) continue;
      if(tuckClip){ tuck(g,f); stamp(g,f.stem,f.x,f.y,f.t,f.s*kScale); untuck(g); }
      else stamp(g,f.stem,f.x,f.y,f.t,f.s*kScale);
    }
  };
  if(wrapOn){
    // 1. 后层包装纸（花束之后）
    sheet(g,0,wrap.b,430,.16,kScale);
    // 2. 绿叶 + 花茎，收拢到包装纸轮廓内
    g.save(); gather(g); drawStems(); g.restore();
    // 3. 前层包装纸（覆盖花束下半）
    sheet(g,1,wrap.f,560,.12,kScale);
    // 4. 花头（溢出前层包装之上）
    for(const f of ordered){ if(f.head){ glowOf(g,f,f.s*kScale); stamp(g,f.head,f.x,f.y,f.t,f.s*kScale); } }
    // 5. 蝴蝶结（最后绘制在收口处）
    sheet(g,2,wrap.f,560,.12,kScale);
    drawSparks(g);
  } else {
    g.fillStyle='rgba(94,74,44,.18)'; g.beginPath(); g.ellipse(Xp(292),Yp(MY+pot.low-3),pot.foot*S,9*S,0,0,7); g.fill();
    stamp(g,props.back,MX,mouthY,0,1);
    drawStems(true);
    stamp(g,props.vase,MX,mouthY,0,1);
    for(const f of ordered){ if(f.head){ glowOf(g,f,f.s); stamp(g,f.head,f.x,f.y,f.t,f.s); } }
    drawLoose();
    drawSparks(g);
  }
  OX=ox; OY=oy; V=ov; S=os; g.setTransform(1,0,0,1,0,0);
}
function drawShadowOnly(g){ /* placeholder */ }

// ---------- 主循环 ----------
let last=0;
function step(dt){
  for(const f of list){
    spring(f,'x','vx',f.rest.x,160,15,dt);
    spring(f,'y','vy',f.rest.y,160,15,dt);
    // bake 已把贴图旋转 a 度烘焙进去，stamp 时 f.t 应为 0（原作 settle: t:0）；
    // 弹簧到 f.a 会导致双重旋转，花头歪向错误方向
    spring(f,'t','vt',0,130,13,dt);
    spring(f,'s','vs',1,140,14,dt);
    if(f.dirty) redraw(f);
    if(f.mode==='fly'&&Math.abs(f.x-f.rest.x)<.6&&Math.abs(f.y-f.rest.y)<.6){f.mode='in'; onLand(f);}
    if(f.glow) f.glow=Math.max(0,f.glow-dt*2.4);
  }
  for(const sp of sparks){ sp.vy+=160*dt; sp.x+=sp.vx*dt; sp.y+=sp.vy*dt; sp.life-=dt; }
  if(sparks.length) sparks=sparks.filter(sp=>sp.life>0);
  for(const nf of notesFx){ nf.y+=nf.vy*dt; nf.x+=Math.sin(nf.life*5)*12*dt; nf.life-=dt; }
  if(notesFx.length) notesFx=notesFx.filter(nf=>nf.life>0);
  if(loose.length){
    for(const f of loose){ f.vy+=2500*dt; f.x+=f.vx*dt; f.y+=f.vy*dt; f.t+=f.w*dt; f.s+=(1-f.s)*8*dt; }
    const limitY=(H*dpr-OY)/(S||1)+520;
    loose=loose.filter(f=>f.y<limitY);
  }
  for(const gr of greens){
    const target=grown(gr,list.length);
    spring(gr,'g','gv',target,220,17,dt);
  }
  if(wrap.on){ // 包装合拢：后纸先托起 → 前纸收拢 → 蝴蝶结弹起
    spring(wrap,'b','bv',1,150,16,dt);
    spring(wrap,'f','fv',1,105,15,dt);
    spring(wrap,'k','kv',1,120,12,dt);
  }
  bunch.vx*=.9; bunch.vy*=.9; bunch.x+=bunch.vx; bunch.y+=bunch.vy;
  bunch.x*=.88; bunch.y*=.88;
}
function loop(t){
  const dt=Math.min(32,t-last)/1000; last=t;
  if(getAC()) while(vis.length && vis[0].t<=getAC().currentTime){ const {f}=vis.shift(); if(list.includes(f)) ring(f); }
  step(dt);
  if(mode==='arrange') scene(ctx);
  else if(mode==='wrap') scene(wctx);
  else if(mode==='here') scene(hctx);
  requestAnimationFrame(loop);
}

// ---------- 音乐：花即音符（自创花束旋律 + 预设钢琴曲库） ----------
const SONG_LIST=window.SONGS||[];
const SLOT_RANK=slots.map((s,i)=>[i,s[1]]).sort((a,b)=>b[1]-a[1]).reduce((m,[i],r)=>{m[i]=r;return m;},{});
const VOICE=window.FLOWER_VOICE||{};
const LORE=window.FLOWER_LORE||{};
let songIdx=-1, playing=false, schedTimer=0, nextNoteTime=0, nextBassTime=0, noteI=0, bassI=0, vis=[], sparks=[], notesFx=[];
function curSong(){ return songIdx<0?CUSTOM_SONG:SONG_LIST[songIdx]; }
function songPitches(s){ if(!s||s===CUSTOM_SONG) return PENTA; if(!s.pitches) s.pitches=[...new Set(s.seq.filter(n=>n[0]).map(n=>n[0]))].sort((a,b)=>a-b); return s.pitches; }
const lowToHigh=()=>list.slice().sort((a,b)=>b.rest.y-a.rest.y);
const degOf=f=>NOTE_OF[kinds[f.kind].type]??0;
// 插得高就高八度：12 个槽位里上半部分 +12
const octOf=f=>(SLOT_RANK[f.slot]??0)>=6?12:0;
function flowerFor(midi){
  const s=curSong(); if(!s||s===CUSTOM_SONG||!list.length) return null;
  const deg=songDeg(midi,s.key), high=midi-s.key>=12;
  let c=list.filter(f=>degOf(f)===deg);
  if(!c.length&&(deg===0||deg===7)) c=list.filter(f=>degOf(f)===7-deg);
  if(!c.length){ // 这束花里没有这个音：亮最接近的那种花
    let best=99; for(const f of list){ const dd=Math.abs(degOf(f)-deg); if(dd<best){best=dd;c=[f];} else if(dd===best) c.push(f); }
  }
  c.sort((a,b)=>a.rest.y-b.rest.y); // 上方在前
  if(c.length===1) return c[0];
  const hi=c.filter(f=>octOf(f)), lo=c.filter(f=>!octOf(f)), pool=(high?hi:lo).length?(high?hi:lo):c;
  return pool[noteI%pool.length];
}
function pitchFor(f){
  const s=curSong(), key=(!s||s===CUSTOM_SONG)?60:s.key;
  return key+DEG_STEP[degOf(f)]+octOf(f);
}
function beatFor(f){
  const w=(bulk[kinds[f.kind].type]||[1])[0];
  return w>=1.2?1:w>=.8?.75:.5;
}
// 花瓶 = 乐器：同一束花用同一种乐器演奏，旋律更完整
const VASE_VOICE=window.VASE_VOICE||{};
const VASE_INST=window.VASE_INST||{};
const voiceOf=f=>(pot&&VASE_VOICE[pot.id])||'piano';
// 花被“弹响”：弹跳 + 发光 + 迸出光点 + 飘起淡金小音符
function ring(f,n=6){
  f.vs=(f.vs||0)+2.4; f.glow=1; burst(f,n);
  if(notesFx.length<16){
    const x=f.x+f.cx*(f.s||1), y=f.y+f.cy*(f.s||1)-f.r*.45;
    notesFx.push({x:x+(Math.random()-.5)*22,y,vy:-38-Math.random()*24,life:1.1,max:1.1,ch:Math.random()<.5?'♪':'♫'});
  }
}
function burst(f,n){
  const x=f.x+f.cx*(f.s||1), y=f.y+f.cy*(f.s||1), col=kinds[f.kind].dot;
  for(let i=0;i<n;i++){
    const a=Math.random()*Math.PI*2, sp=50+Math.random()*120;
    sparks.push({x:x+Math.cos(a)*f.r*.5,y:y+Math.sin(a)*f.r*.5,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-60,life:.55+Math.random()*.4,max:.95,col:Math.random()<.5?col:'#f3d27a'});
  }
}
function onLand(f){
  if(f.quiet) return;
  ring(f,10);
  // 落位轻推附近花朵，更有真实物理手感
  for(const o of list){
    if(o===f||o.mode!=='in') continue;
    const dx=o.x-f.x, dy=o.y-f.y, d=Math.hypot(dx,dy)||1;
    if(d<220){ const p=(1-d/220)*110; o.vx+=dx/d*p; o.vy+=dy/d*p*.45; }
  }
  if(getAC()&&getAC().state==='running') voice(voiceOf(f),pitchFor(f),getAC().currentTime+.01,.85);
}
function glowOf(g,f,s){
  if(!(f.glow>.02)) return;
  const x=Xp(f.x)+f.cx*S*s, y=Yp(f.y)+f.cy*S*s, r=f.r*S*s*1.55;
  g.setTransform(1,0,0,1,0,0);
  const gr=g.createRadialGradient(x,y,r*.15,x,y,r);
  gr.addColorStop(0,rgba('#fff4d6',.85*f.glow)); gr.addColorStop(.55,rgba(kinds[f.kind].dot,.35*f.glow)); gr.addColorStop(1,rgba(kinds[f.kind].dot,0));
  g.fillStyle=gr; g.beginPath(); g.arc(x,y,r,0,7); g.fill();
}
function drawSparks(g){
  if(!sparks.length && !notesFx.length) return;
  g.setTransform(1,0,0,1,0,0);
  for(const sp of sparks){
    const k=clamp(sp.life/sp.max,0,1);
    g.fillStyle=rgba(sp.col,.9*k); g.beginPath(); g.arc(Xp(sp.x),Yp(sp.y),(1.2+2.2*k)*S,0,7); g.fill();
  }
  if(notesFx.length){
    g.textAlign='center'; g.textBaseline='middle';
    for(const nf of notesFx){
      const k=clamp(nf.life/nf.max,0,1);
      g.font=`700 ${Math.round((13+4*(1-k))*S)}px Georgia,serif`;
      g.fillStyle=rgba('#c07a5e',.85*k);
      g.fillText(nf.ch,Xp(nf.x),Yp(nf.y));
    }
  }
}
// 自创模式（花是琴，歌是谱）：把插好的花作为核心主题，自动延展为 4 乐句（起·承·转·合）完整小曲
function customPlan(){
  const a=list.slice(), n=a.length;
  if(!n) return [];
  const asc=lowToHigh(), desc=asc.slice().reverse();
  const out=[];
  // 起（A）：按插花顺序，舒展陈述主题
  a.forEach((f,i)=>out.push({f,m:pitchFor(f),b:beatFor(f)+(i===n-1?.5:0),ch:AUTO_CHORDS_A[Math.floor(i/2)%4],bass:i%2===0}));
  // 承（A'）：节奏更轻快，尾音清亮上扬
  a.forEach((f,i)=>out.push({f,m:pitchFor(f)+(i===n-1&&pitchFor(f)<76?12:0),b:i===n-1?1.5:(i%2?.5:1),ch:AUTO_CHORDS_A[(Math.floor(i/2)+1)%4],bass:i%2===0}));
  // 转（B）：按花朵由低到高再回落，形成副歌起伏
  const bSeq=n>2?[...asc,...desc.slice(1,Math.max(2,n-1))]:asc;
  bSeq.forEach((f,i)=>out.push({f,m:pitchFor(f)+(i===asc.length-1&&pitchFor(f)<76?12:0),b:i===bSeq.length-1?1.5:.75,ch:AUTO_CHORDS_B[Math.floor(i/2)%4],bass:i%2===0}));
  // 合（A''）：回到主题，末尾两朵渐慢温柔收束
  a.forEach((f,i)=>out.push({f,m:pitchFor(f),b:i===n-1?2:i===n-2?1.25:beatFor(f),ch:AUTO_CHORDS_A[i===n-1?0:Math.floor(i/2)%4],bass:i%2===0||i===n-1}));
  return out;
}
function schedule(){
  const s=curSong(); if(!playing||!s||!getAC()) return;
  if(!list.length){ playSong(false); return; }
  const spb=60/s.bpm;
  // 右手主旋律（花束演奏）
  while(nextNoteTime<getAC().currentTime+.15){
    if(s===CUSTOM_SONG){
      const plan=customPlan();
      if(noteI>=plan.length){ noteI=0; nextNoteTime+=spb*2; continue; }
      const step=plan[noteI++];
      voice(voiceOf(step.f),step.m,nextNoteTime,.92); vis.push({t:nextNoteTime,f:step.f});
      if(step.bass){
        bassVoice(voiceOf(),step.ch[0],nextNoteTime,step.b*spb*2.2,.52);
        bassVoice(voiceOf(),step.ch[1],nextNoteTime+spb*.35,step.b*spb*1.5,.32);
      }
      nextNoteTime+=step.b*spb;
      continue;
    }
    if(noteI>=s.seq.length){ noteI=0; bassI=0; nextNoteTime+=spb*2; nextBassTime=nextNoteTime; continue; }
    const [m,b]=s.seq[noteI++];
    if(m){ const f=flowerFor(m); if(f){ voice(voiceOf(f),m,nextNoteTime,.9); vis.push({t:nextNoteTime,f}); } }
    nextNoteTime+=b*spb;
  }
  // 左手柔和伴奏（预设名曲专用）
  if(s!==CUSTOM_SONG && s.bassSeq && s.bassSeq.length){
    while(nextBassTime<getAC().currentTime+.15 && bassI<s.bassSeq.length){
      const [bm,bb]=s.bassSeq[bassI++];
      if(bm) bassVoice(voiceOf(),bm,nextBassTime,bb*spb,.58);
      nextBassTime+=bb*spb;
    }
  }
}
function playSong(on){
  if(on){
    if(!list.length){ toast('先插几朵花，花束才能演奏'); on=false; }
    else if(!audio()){ toast('当前浏览器不支持播放'); on=false; }
  }
  clearInterval(schedTimer); vis=[];
  playing=!!on;
  if(playing){ noteI=0; bassI=0; nextNoteTime=nextBassTime=getAC().currentTime+.08; schedTimer=setInterval(schedule,25); schedule(); }
  updateSongUI();
}
function setSong(i,{announce=true}={}){
  // 在 -1（我的花束·自创）与 0..SONG_LIST.length-1（预设曲库）间循环
  const total=SONG_LIST.length+1;
  const pos=((i+1)%total+total)%total;
  songIdx=pos-1;
  updateSongUI();
  if(playing) playSong(true);
  if(announce){ const s=curSong(); toast(s===CUSTOM_SONG?'♪ 我的花束 · 由你插的花自动编曲':`♪ ${s.name} · ${s.mood}`); }
}
function updateSongUI(){
  const s=curSong(), bar=$('#songbar'); if(!bar) return;
  bar.hidden=!s;
  if(!s) return;
  $('#song-title').textContent=s.name; $('#song-mood').textContent=s.mood;
  bar.classList.toggle('playing',playing);
  $('#song-play').setAttribute('aria-label',playing?'暂停':'播放花束旋律');
}

// ---------- 交互 ----------
function addFlower(kind,{slot,pose,auto,quiet}={}){
  if(list.length>=12) return;
  if(!quiet) audio();
  const f=make(kind,{slot,pose});
  f.quiet=!!quiet;
  list.push(f); history.push({kind:f.kind,slot:f.slot,pose:f.pose});
  img(headOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  img(stemOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  updateUI();
}
const rand=(a,b)=>a+Math.random()*(b-a);
// 参考原版 toss()：移除/撤销/重来时带初速度与旋转抛出画面
function toss(f,vx,vy,w){
  if(!f||!f.head) return;
  Object.assign(f,{mode:'fall',vx,vy,w,glow:0});
  loose.push(f);
}
function undo(){
  if(!list.length) return;
  const f=list.pop(); history.pop();
  if(f){
    if(selected===f) deselect();
    toss(f,(f.x-MX)*1.8+rand(-70,70),rand(-620,-500),rand(-2.4,2.4));
    sfx('toss');
  }
  if(!list.length) playSong(false);
  updateUI();
}
let mixToken=0;
function clearAll({fly=false}={}){
  if(fly && list.length){
    for(const f of list) toss(f,(f.x-MX)*2.6+rand(-90,90),rand(-760,-460),Math.sign(f.x-MX||1)*rand(1,3.2));
    sfx('toss');
  }
  list=[];history=[];deselect();updateUI();mixToken++;
}
function resetAll(){
  playSong(false);
  clearAll({fly:true});
  pot=null; vasePicked=false;
  songIdx=-1; updateSongUI();
  clearTimeout(toastTimer); $('#say').classList.remove('show');
  dressVase(); updatePots(); updateUI();
}
// 自动搭配 = 随机一首歌，并按这首歌用到的音来配花：每个音都有对应的花可亮
function hexRgb(hex){
  const h=String(hex||'').replace('#','');
  return [parseInt(h.slice(0,2),16)||0,parseInt(h.slice(2,4),16)||0,parseInt(h.slice(4,6),16)||0];
}
function bouquetForSong(song,palette){
  const cnt=new Array(8).fill(0);
  for(const [m] of song.seq) if(m) cnt[songDeg(m,song.key)]++;
  const degs=cnt.map((c,i)=>[c,i]).filter(x=>x[0]>0).sort((a,b)=>b[0]-a[0]).map(x=>x[1]);
  const pref=new Set(((mixes[song.mix%mixes.length]||{}).set||[]).map(x=>x[0]));
  const pickColor=(type,avoid,slotIdx=0)=>{
    const ks=typeKinds(type).filter(k=>k!==avoid);
    if(palette&&palette.length&&ks.length){
      const target=palette[slotIdx%palette.length];
      let best=ks[0], bd=1e9;
      for(const k of ks){
        const [r,g,b]=hexRgb(kinds[k].dot);
        const d=(r-target[0])**2+(g-target[1])**2+(b-target[2])**2;
        if(d<bd){ bd=d; best=k; }
      }
      return best;
    }
    const p=ks.filter(k=>pref.has(k));
    const from=p.length?p:ks.length?ks:typeKinds(type);
    return from[Math.floor(Math.random()*from.length)];
  };
  const out=degs.map((d,idx)=>pickColor(NOTE_ORDER[d],undefined,idx));
  for(let i=0;out.length<9&&i<degs.length;i++){ const t=NOTE_ORDER[degs[i]]; out.push(pickColor(t,out.find(k=>kinds[k].type===t),out.length)); }
  // 大花先落位，占住中间主位
  return out.sort((a,b)=>bulk[kinds[b].type][0]-bulk[kinds[a].type][0]);
}
function pickMix(){
  if(!vasePicked){ toast('请先选择一个花瓶'); return; }
  audio();
  clearAll({fly:true});
  const my=mixToken;
  let si=0;
  if(SONG_LIST.length>1){ do si=Math.floor(Math.random()*SONG_LIST.length); while(si===songIdx); }
  const song=SONG_LIST[si];
  playSong(false); songIdx=si; updateSongUI();
  const ks=bouquetForSong(song);
  ks.forEach((k,i)=>setTimeout(()=>{ if(mixToken===my) addFlower(k,{auto:true}); }, 380+i*120));
  setTimeout(()=>{ if(mixToken===my) playSong(true); }, 380+ks.length*120+650);
  const used=[...new Set(ks.map(k=>CN_T[kinds[k].type]))];
  toast(`♪ ${song.name} · 用到 ${used.length} 种花`);
}
function hitTest(px,py){
  // px,py 逻辑坐标
  for(let i=list.length-1;i>=0;i--){
    const f=list[i]; if(!f.head) continue;
    const cx=f.x+f.cx, cy=f.y+f.cy;
    if(Math.hypot(px-cx,py-cy) < f.r*1.15) return f;
  }
  return null;
}
function selectFlower(f){
  selected=f;
  $('#edit').hidden=false;
  const lore=LORE[kinds[f.kind].type];
  $('#ename').textContent=nameOf(f.kind)+' · '+SOLF[degOf(f)]+(octOf(f)?'（高）':'')+(lore?' · '+lore.split(' · ').pop():'');
  if(audio()){ voice(voiceOf(f),pitchFor(f),getAC().currentTime+.01,.9); ring(f,8); }
  // 颜色圆点切换为该花的可选色
  const t=kinds[f.kind].type;
  colorsOf(t);
  $('#fname').textContent=nameOf(f.kind);
  // 高亮选中色
  [...$('#colors').children].forEach((b,i)=>b.setAttribute('aria-pressed', kinds[f.kind].color===colorKeys(t)[i]));
}
function deselect(){selected=null;$('#edit').hidden=true;renderActiveColors();}
function recolor(f,kind){
  const sameType=kinds[kind].type===kinds[f.kind].type;
  if(!sameType) return;
  f.kind=kind; seat(f); f.dirty=true;
  // 新颜色贴图可能首次懒加载，就绪后再触发重绘，避免 bake 落空导致花头不刷新
  img(headOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  img(stemOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  const i=list.indexOf(f); if(i>=0) history[i]={kind:f.kind,slot:f.slot,pose:f.pose};
  selectFlower(f);
}
function swapType(f,kind){
  f.kind=kind; seat(f); f.dirty=true;
  img(headOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  img(stemOf(kind,f.pose)).ready.then(()=>{f.dirty=true;});
  const i=list.indexOf(f); if(i>=0) history[i]={kind:f.kind,slot:f.slot,pose:f.pose};
  if(audio()){ voice(voiceOf(f),pitchFor(f),getAC().currentTime+.01,.9); ring(f,8); }
  deselect();
}
function removeFlower(f){
  const i=list.indexOf(f); if(i<0) return;
  list.splice(i,1); history.splice(i,1);
  toss(f,(f.x-MX)*2+rand(-70,70),rand(-640,-520),rand(-2.6,2.6));
  sfx('toss');
  if(!list.length) playSong(false);
  deselect(); updateUI();
}

// 指针交互
let drag=null;
function pointerXY(e){
  const r=c.getBoundingClientRect();
  const sx=(e.touches?e.touches[0].clientX:e.clientX)-r.left;
  const sy=(e.touches?e.touches[0].clientY:e.clientY)-r.top;
  // OX/OY/S 是画布物理像素（已乘 dpr），点击坐标是 CSS 像素，需转物理
  return [(sx*dpr-OX)/S, (sy*dpr-OY)/S];
}
c.addEventListener('pointerdown',e=>{
  const [lx,ly]=pointerXY(e);
  const f=hitTest(lx,ly);
  if(f){ if(selected===f) deselect(); else selectFlower(f); return; }
  if(selected) deselect();
  drag={x:e.clientX,y:e.clientY}; c.setPointerCapture(e.pointerId);
});
c.addEventListener('pointermove',e=>{
  if(!drag) return;
  const dx=(e.clientX-drag.x)/V, dy=(e.clientY-drag.y)/V;
  bunch.vx+=(dx-bunch.x)*.08; bunch.vy+=(dy-bunch.y)*.08;
  bunch.x=dx; bunch.y=dy; drag.x=e.clientX; drag.y=e.clientY;
});
c.addEventListener('pointerup',()=>{drag=null;});
c.addEventListener('pointercancel',()=>{drag=null;});

// ---------- UI 构建 ----------
function types(){return [...new Set(kinds.map(k=>k.type))];}
function typeKinds(t){return kinds.map((k,i)=>[k,i]).filter(([k])=>k.type===t).map(([_,i])=>i);}
function colorKeys(t){return typeKinds(t).map(i=>kinds[i].color);}
function colorsOf(t){
  const box=$('#colors'); box.innerHTML='';
  for(const i of typeKinds(t)){
    const b=document.createElement('button');
    b.style.background=kinds[i].dot; b.title=nameOf(i);
    b.addEventListener('click',()=>{
      if(selected){recolor(selected,i); [...box.children].forEach((x,j)=>x.setAttribute('aria-pressed',kinds[i].color===colorKeys(t)[j]));}
      else {active=i; chosen[kinds[i].type]=i; $('#fname').textContent=nameOf(i); [...box.children].forEach((x,j)=>x.setAttribute('aria-pressed',i===typeKinds(t)[j]));}
    });
    box.appendChild(b);
  }
}
function renderActiveColors(){
  const t=kinds[active].type; colorsOf(t);
  $('#fname').textContent=nameOf(active);
  const ks=typeKinds(t);
  [...$('#colors').children].forEach((b,j)=>b.setAttribute('aria-pressed', active===ks[j]));
}
function buildRow(){
  const row=$('#row'); row.innerHTML='';
  for(const t of types()){
    const rep=typeKinds(t)[0];
    const btn=document.createElement('button');
    const cv=document.createElement('canvas'); cv.width=108; cv.height=128;
    btn.appendChild(cv);
    const sp=document.createElement('span'); sp.innerHTML=`<em>${SOLF[NOTE_OF[t]]??''}</em>${CN_T[t]}`; btn.appendChild(sp);
    btn.title=CN_T[t];
    btn.addEventListener('click',()=>{
      if(!vasePicked){ toast('请先选择一个花瓶'); return; }
      const t=kinds[rep].type; active=chosen[t]||rep; renderActiveColors();
      [...row.children].forEach(b=>b.setAttribute('aria-pressed', b===btn));
      if(selected) swapType(selected, active);
      else if(list.length>=12) toast('花束已满，先移除一朵吧');
      else addFlower(active);
    });
    row.appendChild(btn);
    // 画缩略图（不依赖 seat/slots，直接把花头居中画到画布）
    const draw=()=>{
      const g=cv.getContext('2d'); g.clearRect(0,0,108,128);
      const oldS=S; S=1;
      const G=A[kinds[rep].type][0];
      const sc=Math.min(96/G.h[0],112/G.h[1]);
      const h=bake(headOf(rep,0),G.h,sc,0,1,null,0,0);
      if(h) g.drawImage(h.c,(108-h.c.width)/2,(128-h.c.height)/2);
      S=oldS;
    };
    img(headOf(rep,0)).ready.then(draw);
    if(kinds[rep].type===kinds[active].type) btn.setAttribute('aria-pressed','true');
  }
}
function buildPots(){
  const box=$('#pots'); box.innerHTML='';
  pots.forEach((p,i)=>{
    const btn=document.createElement('button');
    const cv=document.createElement('canvas'); cv.width=92; cv.height=104;
    btn.appendChild(cv);
    const sp=document.createElement('span'); sp.textContent=p.name; btn.appendChild(sp);
    btn.title=p.name;
    btn.addEventListener('click',()=>{pot=p; selected=null; $('#edit').hidden=true; dressVase(); list.forEach(f=>f.dirty=true); updatePots(); sfx('vase'); toast(`${p.name} · ${VASE_INST[p.id]||''}`); if(playing) playSong(true); if(!vasePicked){vasePicked=true; updateUI();}});
    box.appendChild(btn);
    const draw=()=>{
      const g=cv.getContext('2d'); g.clearRect(0,0,92,104);
      const oldS=S; S=1;
      const back=bake(p.back,A.misc[p.back],p.k,0,1,null,0,0);
      const front=bake(p.id,A.misc[p.id],p.k,0,1,null,0,0);
      S=oldS;
      if(!front) return;
      const sc=Math.min(84/front.c.width,98/front.c.height);
      const dw=front.c.width*sc, dh=front.c.height*sc;
      const dx=(92-dw)/2, dy=102-dh;
      if(back) g.drawImage(back.c, dx, dy+(front.c.height-back.c.height)*sc, back.c.width*sc, back.c.height*sc);
      g.drawImage(front.c, dx, dy, dw, dh);
    };
    img(p.id).ready.then(draw); img(p.back).ready.then(draw);
  });
  updatePots();
}
function updatePots(){[...$('#pots').children].forEach((b,i)=>b.setAttribute('aria-pressed',pots[i]===pot));}
function buildPapers(){
  const box=$('#papers'); box.innerHTML='';
  papers.forEach((p,i)=>{
    const b=document.createElement('button'); b.style.background=p.dot; b.title=p.name;
    b.addEventListener('click',()=>switchPaper(i));
    box.appendChild(b);
  });
  updatePapers();
}
function updatePapers(){[...$('#papers').children].forEach((b,i)=>b.setAttribute('aria-pressed',i===wrapPaper));}
function updateUI(){
  $('#undo').disabled=!list.length;
  $('#clear').hidden=!list.length && !vasePicked;
  const n=list.length, left=12-n;
  $('#status').textContent = n===0?(vasePicked?'选一朵花，开始你的花束':'请先选择一个花瓶')
    : n<3?`已选 ${n} 朵，再添几朵花束会更饱满`
    : n>=12?'花束已满，可以包装啦'
    : `已选 ${n} 朵，还能再加 ${left} 朵`;
}
let toastTimer;
function toast(msg){const el=$('#say'); el.textContent=msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove('show'),2600);}

// ---------- 包装页：送出时弹出祝福卡片 ----------
function toggleNoteForm(open){
  const form=$('#note-form'), backdrop=$('#note-backdrop');
  const next=open!==undefined?open:form.hidden;
  form.hidden=!next; backdrop.hidden=!next;
  if(next){
    setTimeout(()=>{ if(!form.hidden) ($('#note').value?$('#note'):$('#to')).focus({preventScroll:true}); }, 30);
  } else if(form.contains(document.activeElement)){
    document.activeElement.blur();
  }
}
function confirmSend(){
  toggleNoteForm(false);
  sendBouquet();
}

// ---------- 按钮 ----------
$('#dice').addEventListener('click',pickMix);
$('#undo').addEventListener('click',undo);
$('#clear').addEventListener('click',resetAll);
$('#remove').addEventListener('click',()=>selected&&removeFlower(selected));
$('#edit-done').addEventListener('click',deselect);
$('#wrap').addEventListener('click',()=>{
  if(!list.length){toast('先选几朵花吧'); return;}
  mixToken++; deselect();
  playSong(false); sfx('wrap');
  mode='wrap'; toggleNoteForm(false); primeWrap(); $('#wrap-screen').classList.add('show'); renderActiveColors();
});
$('#back').addEventListener('click',()=>{
  toggleNoteForm(false);
  mode='arrange'; wrap.on=false; wrap.b=0; wrap.f=0; wrapReq++; $('#wrap-screen').classList.remove('show');
});
$('#note-close').addEventListener('click',()=>toggleNoteForm(false));
$('#note-backdrop').addEventListener('click',()=>toggleNoteForm(false));
$('#note-skip').addEventListener('click',confirmSend);
$('#note-form').addEventListener('submit',e=>{e.preventDefault(); confirmSend();});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&mode==='wrap'&&!$('#note-form').hidden) toggleNoteForm(false);
});
$('#send').addEventListener('click',()=>toggleNoteForm(true));
// 包装页向上轻扫（任意空白/花束区或送出按钮上滑）弹出写祝福卡片
(()=>{
  const scr=$('#wrap-screen');
  let sy=0, sx=0, tracking=false;
  scr.addEventListener('pointerdown',e=>{
    if(mode!=='wrap'||!$('#note-form').hidden) return;
    if(e.target.closest('#papers,#back')) return;
    tracking=true; sx=e.clientX; sy=e.clientY;
  });
  scr.addEventListener('pointerup',e=>{
    if(!tracking) return;
    tracking=false;
    const dx=e.clientX-sx, dy=e.clientY-sy;
    if(dy<-55 && Math.abs(dy)>Math.abs(dx)*1.2) toggleNoteForm(true);
  });
  scr.addEventListener('pointercancel',()=>{tracking=false;});
})();

// ---------- 发送 / 接收 ----------
function encodeLink(){
  return encodeShareUrl({v:1,p:pots.indexOf(pot),f:list.map(f=>({k:f.kind,s:f.slot,po:f.pose})),s:curSong()?curSong().id:undefined,h:humPayload(curSong()),
    to:$('#to').value,note:$('#note').value,from:$('#from').value,paper:wrapPaper});
}
function decodeLink(){
  const d=decodeShareHash(); if(!d) return false; giftData=d; return true;
}
function sendBouquet(){
  const link=encodeLink();
  playSong(false); sfx('send');
  // 上飞动画
  const scr=$('#wrap-screen');
  scr.animate([{transform:'translateY(0)',opacity:1},{transform:'translateY(-40px)',opacity:0}],{duration:420,easing:'ease-in'}).onfinish=()=>{
    showReceive(giftData || {f:list.map(f=>({k:f.kind,s:f.slot,po:f.pose})),s:curSong()?curSong().id:undefined,h:humPayload(curSong()),p:pots.indexOf(pot),paper:wrapPaper,to:$('#to').value,note:$('#note').value,from:$('#from').value});
  };
}
function restoreBouquet(d){
  list=[]; history=[];
  if(d.p!=null) pot=pots[d.p]||pots[0];
  dressVase();
  for(const fl of (d.f||[])){
    if(!kinds[fl.k]||!slots[fl.s]) continue;
    addFlower(fl.k,{slot:fl.s,pose:fl.po,quiet:true});
    const f=list[list.length-1];
    if(f){ f.x=f.rest.x; f.y=f.rest.y; f.t=0; f.s=1; f.mode='in'; f.dirty=true; }
  }
}
function showReceive(d){
  mode='here';
  $('#wrap-screen').classList.remove('show');
  $('#here-screen').classList.add('show');
  if(d.paper!=null&&papers[d.paper]) wrapPaper=d.paper;
  if(d.s==='hum'&&d.h){ const hs=humFromPayload(d.h); if(hs) songIdx=installHum(hs); else songIdx=-1; }
  else if(d.s==='custom'){ songIdx=-1; }
  else { const si=d.s?SONG_LIST.findIndex(x=>x.id===d.s):-1; if(si>=0) songIdx=si; }
  playSong(false);
  restoreBouquet(d);
  primeWrap();
  const card=$('#receive-card');
  const esc=s=>String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const from=esc(d.from)||'匿名';
  const to=d.to?`${esc(d.to)}，`:'';
  const song=curSong();
  const songLabel=song===CUSTOM_SONG?'专属旋律':song.name;
  card.innerHTML = `<p class="greet">${to}送你一束花</p>
    <p class="from">来自 ${from}</p>
    <p class="msg">${esc(d.note)||'—'}</p>
    <div class="actions">
      ${song?`<button class="listen" id="listen">▶ 聆听这束花 · ${esc(songLabel)}</button>`:''}
      <button class="primary" id="copy-link">复制花束链接</button>
      <button id="make-own">我也要做一束</button>
    </div>`;
  const listen=$('#listen');
  const syncListen=()=>{ if(listen) listen.textContent=(playing?'❚❚ 暂停':'▶ 聆听这束花')+' · '+songLabel; };
  if(listen) listen.onclick=()=>{ playSong(!playing); syncListen(); };
  // 不在接收页自动持续响，由收花人点击「聆听这束花」决定何时播放
  // 复制的是“这束花”的快照（含祝福与旋律），而不是重新读取空表单
  const snap={v:1,p:d.p,f:d.f,s:song?song.id:undefined,h:(song&&song.id==='hum')?(d.h||humPayload(curSong())):undefined,to:d.to||'',note:d.note||'',from:d.from||'',paper:d.paper};
  const shareUrl=encodeShareUrl(snap);
  $('#copy-link').onclick=()=>{
    const done=()=>toast('链接已复制，发给朋友吧');
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(shareUrl).then(done,()=>prompt('复制下面的链接发给朋友：',shareUrl));
    else prompt('复制下面的链接发给朋友：',shareUrl);
  };
  $('#make-own').onclick=()=>{location.hash=''; location.reload();};
}
function savePicture(d){
  // 渲染到临时大图
  const tmp=document.createElement('canvas'); tmp.width=1080; tmp.height=1440;
  const g=tmp.getContext('2d');
  const saved={W,H,V,S,OX,OY};
  W=1080; H=1440; V=Math.min(1080/556,1440/640,1.3); S=V; OX=1080/2-MX*V; OY=H-160-FLOOR*V;
  scene(g);
  W=saved.W;H=saved.H;V=saved.V;S=saved.S;OX=saved.OX;OY=saved.OY;
  // 品牌暖纸背景铺到花束之下（scene 会 clearRect，故用 destination-over）
  g.globalCompositeOperation='destination-over';
  const bg=g.createLinearGradient(0,0,0,1440); bg.addColorStop(0,'#fcf6ea'); bg.addColorStop(.55,'#f4ead7'); bg.addColorStop(1,'#ecdcc1');
  g.fillStyle=bg; g.fillRect(0,0,1080,1440);
  g.strokeStyle='rgba(120,92,54,.07)'; g.lineWidth=2;
  for(let x=0;x<=1080;x+=52){g.beginPath();g.moveTo(x,0);g.lineTo(x,1440);g.stroke();}
  for(let y=0;y<=1440;y+=52){g.beginPath();g.moveTo(0,y);g.lineTo(1080,y);g.stroke();}
  g.globalCompositeOperation='source-over';
  // 文字
  g.fillStyle='#38463c'; g.font='bold 46px Georgia,serif'; g.textAlign='center';
  g.fillText('Diyou · 亲手做花，也亲手创造生活', 540, 78);
  g.fillStyle='#c07a5e'; g.font='600 24px sans-serif';
  g.fillText('DIY your flower, DIY your life.', 540, 118);
  if(d&&d.from){g.font='24px sans-serif'; g.fillStyle='#8a7f6d'; g.fillText('来自 '+d.from, 540, 1380);}
  tmp.toBlob(b=>{const a=document.createElement('a'); a.href=URL.createObjectURL(b); a.download='diyou-bouquet.png'; a.click();});
}

let hum={stream:null,src:null,an:null,proc:null,chunks:[],sr:44100,timer:0,frames:[],t0:0,result:null,oct:0,sel:-1,prevTimers:[]};
function installHum(song){ const i=SONG_LIST.findIndex(s=>s.id==='hum'); if(i>=0) SONG_LIST[i]=song; else SONG_LIST.push(song); return SONG_LIST.indexOf(song); }
function humDraw(){
  const cv=$('#hum-trace'), g=cv.getContext('2d'), W=cv.width, Hh=cv.height;
  g.clearRect(0,0,W,Hh);
  g.strokeStyle='rgba(120,92,54,.12)'; g.lineWidth=1;
  for(let i=1;i<6;i++){ g.beginPath(); g.moveTo(0,Hh*i/6); g.lineTo(W,Hh*i/6); g.stroke(); }
  const fr=hum.frames, voiced=fr.filter(f=>f.m);
  if(!voiced.length) return;
  const ms=voiced.map(f=>f.m), lo=Math.min(...ms)-2, hi=Math.max(...ms)+2, span=Math.max(12,hi-lo);
  g.fillStyle='#c07a5e';
  for(const f of fr){ if(!f.m) continue; const x=f.t/HUM_MAX*W, y=Hh-(f.m-lo)/span*Hh; g.beginPath(); g.arc(x,y,2.2,0,7); g.fill(); }
}
async function humStart(){
  if(!audio()) return;
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){ $('#hum-tip').textContent='当前浏览器不支持麦克风'; return; }
  playSong(false);
  try{ hum.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:true}}); }
  catch(e){ $('#hum-tip').textContent='请先允许麦克风权限'; return; }
  hum.src=getAC().createMediaStreamSource(hum.stream);
  hum.an=getAC().createAnalyser(); hum.an.fftSize=2048; hum.src.connect(hum.an);
  // 并行无损录下原始 PCM，录完后做离线高精度提取
  hum.chunks=[]; hum.sr=getAC().sampleRate;
  hum.proc=getAC().createScriptProcessor(4096,1,1);
  hum.proc.onaudioprocess=e=>{ hum.chunks.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
  hum.src.connect(hum.proc); hum.proc.connect(getAC().destination);
  hum.frames=[]; hum.result=null; hum.t0=performance.now(); humStopPreview();
  $('#hum-card').classList.remove('has-res');
  $('#hum-result').hidden=true;
  $('#hum-rec').textContent='■ 录完了'; $('#hum-rec').classList.add('rec');
  $('#hum-tip').textContent='正在听… 哼唱或外放旋律都可以';
  const buf=new Float32Array(2048);
  hum.timer=setInterval(()=>{
    const t=(performance.now()-hum.t0)/1000;
    if(t>=HUM_MAX){ humStop(); return; }
    hum.an.getFloatTimeDomainData(buf);
    let r=0; for(let i=0;i<buf.length;i++) r+=buf[i]*buf[i]; r=Math.sqrt(r/buf.length);
    let m=0;
    if(r>.012){ const [hzv,cl]=yinPitch(buf,getAC().sampleRate); if(hzv>80&&hzv<1050&&cl>.78) m=69+12*Math.log2(hzv/440); }
    hum.frames.push({t,m});
    const now=$('#hum-now');
    if(m){ const d=((Math.round(m)-60)%12+12)%12; now.textContent=`${SOLF[SEMI2DEG[d]]} · ${CN_T[NOTE_ORDER[SEMI2DEG[d]]]}`; } else now.textContent='…';
    $('#hum-bar').style.width=(t/HUM_MAX*100)+'%';
    humDraw();
  },35);
}
function humStopMic(){
  clearInterval(hum.timer); hum.timer=0;
  if(hum.proc){ hum.proc.disconnect(); hum.proc.onaudioprocess=null; hum.proc=null; }
  if(hum.stream) hum.stream.getTracks().forEach(t=>t.stop());
  if(hum.src) hum.src.disconnect();
  hum.stream=hum.src=hum.an=null;
  $('#hum-rec').classList.remove('rec');
}
function humStop(){
  if(!hum.timer) return;
  humStopMic();
  $('#hum-rec').textContent='● 重新录';
  const total=hum.chunks.reduce((a,c)=>a+c.length,0);
  const pcm=new Float32Array(total); let pos=0;
  for(const c of hum.chunks){ pcm.set(c,pos); pos+=c.length; }
  hum.chunks=[];
  const res=analyzeOfflinePCM(pcm,hum.sr,hum.oct);
  hum.result=res;
  if(!res){ $('#hum-tip').textContent='没听清楚，靠近一点再试一次吧'; return; }
  humShowResult(res);
}
async function humImportFile(file){
  if(!file||!audio()) return;
  humStopMic(); humStopPreview();
  $('#hum-card').classList.remove('has-res');
  $('#hum-result').hidden=true;
  if(file.type.startsWith('image/')||/\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(file.name||'')){
    $('#hum-tip').textContent='正在把画面转成旋律与配色…';
    try{
      const url=URL.createObjectURL(file);
      const im=new Image();
      await new Promise((ok,no)=>{ im.onload=ok; im.onerror=no; im.src=url; });
      const res=imageToMelody(im,url,hum.oct);
      hum.result=res;
      $('#hum-rec').textContent='● 重新录';
      humShowResult(res);
    }catch(e){
      $('#hum-tip').textContent='无法读取这张图片，换一张常见格式（jpg / png / webp）试试';
    }
    return;
  }
  $('#hum-tip').textContent='正在提取主旋律…';
  try{
    const ab=await file.arrayBuffer();
    const audioBuf=await getAC().decodeAudioData(ab);
    const n=audioBuf.length, chs=audioBuf.numberOfChannels, mono=new Float32Array(n);
    for(let ch=0;ch<chs;ch++){ const d=audioBuf.getChannelData(ch); for(let i=0;i<n;i++) mono[i]+=d[i]/chs; }
    const res=analyzeOfflinePCM(mono,audioBuf.sampleRate,hum.oct);
    hum.result=res;
    if(!res){ $('#hum-tip').textContent='这段音频里没有提取到清晰旋律，换一段试试吧'; return; }
    $('#hum-rec').textContent='● 重新录';
    humShowResult(res);
  }catch(e){
    $('#hum-tip').textContent='无法解析这个文件，请换音频、视频或图片试试';
  }
}
function buildHumKeys(){
  const box=$('#hum-keys'); if(!box||box.childElementCount) return;
  HUM_KEYS.forEach((k,idx)=>{
    const b=document.createElement('button'); b.type='button'; b.dataset.idx=idx;
    b.innerHTML=`<b>${k.label}</b><span>${k.sub}</span>`;
    b.addEventListener('click',()=>humPickKey(k));
    box.appendChild(b);
  });
  let down=false,sx=0,sl=0,moved=false;
  box.addEventListener('pointerdown',e=>{ if(e.pointerType!=='mouse'||e.button!==0) return; down=true; moved=false; sx=e.clientX; sl=box.scrollLeft; });
  window.addEventListener('pointermove',e=>{ if(!down) return; const dx=e.clientX-sx; if(Math.abs(dx)>6) moved=true; if(moved){ box.scrollLeft=sl-dx; e.preventDefault(); } });
  window.addEventListener('pointerup',()=>{ down=false; });
  box.addEventListener('click',e=>{ if(moved){ e.stopPropagation(); e.preventDefault(); moved=false; } },true);
}
function humShowResult(res){
  buildHumKeys();
  $('#hum-card').classList.add('has-res');
  const thumb=$('#hum-thumb');
  if(res.thumbUrl){
    $('#hum-img').src=res.thumbUrl;
    $('#hum-dots').innerHTML=(res.palette||[]).map(p=>`<i style="background:rgb(${p[0]},${p[1]},${p[2]})"></i>`).join('');
    $('#hum-mood').textContent=res.mood||'画中旋律';
    thumb.hidden=false;
  } else { thumb.hidden=true; }
  $('#hum-bpm').value=res.song.bpm;
  $('#hum-bpm-val').textContent=res.song.bpm;
  $('#hum-use').textContent=list.length?'教给这束花':'插成花束';
  $('#hum-result').hidden=false;
  hum.sel=-1; $('#hum-picker').hidden=true;
  renderHumScore();
}
function humSyncSong(){
  const r=hum.result; if(!r) return;
  const key=clamp(r.baseKey+hum.oct,48,72), bpm=clamp(+$('#hum-bpm').value||100,60,160);
  $('#hum-bpm-val').textContent=bpm;
  const prevName=r.song&&r.song.name, prevMood=r.song&&r.song.mood;
  r.song=makeHumSong(key,bpm,r.seq.map(([off,b])=>[off==null?0:clamp(key+off,36,96),b]));
  if(prevName) r.song.name=prevName;
  if(prevMood) r.song.mood=prevMood;
  const voiced=r.song.seq.filter(n=>n[0]);
  const flowers=new Set(voiced.map(n=>songDeg(n[0],key))).size;
  $('#hum-meta').textContent=`${voiced.length} 个音 · ${bpm} BPM · ${flowers} 种花`;
}
function renderHumScore(){
  const r=hum.result, box=$('#hum-score'); if(!r||!box) return;
  humSyncSong();
  const key=r.song.key;
  box.innerHTML='';
  r.seq.forEach(([off,b],i)=>{
    const btn=document.createElement('button'); btn.type='button';
    if(i===hum.sel) btn.classList.add('sel');
    const lbl=off==null?'0':noteLabel(key+off,key), dm=durMark(b);
    btn.innerHTML=`<span>${lbl}</span>${dm?`<small>${dm}</small>`:''}`;
    btn.addEventListener('click',()=>humSelect(i));
    box.appendChild(btn);
  });
  if(r.seq.length<96){
    const add=document.createElement('button'); add.type='button'; add.className='add'; add.textContent='+'; add.title='加一个音';
    add.addEventListener('click',()=>{ r.seq.push([0,1]); humSelect(r.seq.length-1); });
    box.appendChild(add);
  }
}
function humPlayOne(off){
  if(off==null||!audio()||!hum.result) return;
  const key=clamp(hum.result.baseKey+hum.oct,48,72);
  voice((pot&&VASE_VOICE[pot.id])||'piano',clamp(key+off,36,96),getAC().currentTime+.01,.9);
}
function humSelect(idx){
  const r=hum.result; if(!r) return;
  humStopPreview();
  if(hum.sel===idx){ hum.sel=-1; $('#hum-picker').hidden=true; renderHumScore(); return; }
  hum.sel=idx;
  const [off,b]=r.seq[idx];
  renderHumScore();
  $('#hum-picker').hidden=false;
  const keys=$('#hum-keys').querySelectorAll('button');
  let activeEl=null;
  keys.forEach((el,i)=>{ const match=HUM_KEYS[i].off===off; el.setAttribute('aria-pressed',match); if(match) activeEl=el; });
  if(activeEl) activeEl.scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'});
  $('#hum-dur').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',Math.abs(+x.dataset.b-b)<.3));
  humPlayOne(off);
}
function humPickKey(k){
  const r=hum.result; if(!r||hum.sel<0||hum.sel>=r.seq.length) return;
  humStopPreview();
  r.seq[hum.sel][0]=k.off;
  humPlayOne(k.off);
  renderHumScore();
  $('#hum-keys').querySelectorAll('button').forEach((el,i)=>el.setAttribute('aria-pressed',HUM_KEYS[i].off===k.off));
}
function humStopPreview(){
  for(const id of hum.prevTimers) clearTimeout(id);
  hum.prevTimers=[];
  const b=$('#hum-play'); if(b) b.textContent='▶ 试听';
  $('#hum-score')?.querySelectorAll('button.now').forEach(x=>x.classList.remove('now'));
}
function humPreview(){
  if(hum.prevTimers.length){ humStopPreview(); return; }
  humSyncSong();
  const r=hum.result; if(!r||!r.song.seq.length||!audio()) return;
  const s=r.song, spb=60/s.bpm; let t=0;
  const inst=(pot&&VASE_VOICE[pot.id])||'piano';
  const chips=$('#hum-score').querySelectorAll('button:not(.add)');
  $('#hum-play').textContent='■ 停止';
  s.seq.forEach(([m,b],i)=>{
    const at=t;
    hum.prevTimers.push(setTimeout(()=>{
      chips.forEach((c,j)=>c.classList.toggle('now',j===i));
      if(m&&getAC()) voice(inst,m,getAC().currentTime+.01,.9);
    }, Math.round(at*1000)));
    t+=b*spb;
  });
  hum.prevTimers.push(setTimeout(humStopPreview, Math.round((t+.25)*1000)));
}
function humUse(){
  humSyncSong();
  const r=hum.result; if(!r||!r.song.seq.length) return;
  humStopPreview();
  $('#hum').hidden=true;
  songIdx=installHum(r.song); updateSongUI();
  // 花是琴，歌是谱：若用户已亲手插好花，保留当前花束直接演奏；若还没插花，按谱自动配一束
  if(list.length){
    playSong(true);
    toast(`♪ 已教给这束花 · ${r.song.name||'我的哼唱'}`);
    return;
  }
  if(!vasePicked){ pot=pots[3]; vasePicked=true; dressVase(); updatePots(); updateUI(); }
  const my=mixToken;
  const ks=bouquetForSong(r.song,r.palette);
  ks.forEach((k,i)=>setTimeout(()=>{ if(mixToken===my) addFlower(k,{auto:true}); }, 380+i*120));
  setTimeout(()=>{ if(mixToken===my) playSong(true); }, 380+ks.length*120+650);
  toast(`♪ ${r.song.name||'我的哼唱'} · 用到 ${new Set(ks.map(k=>kinds[k].type)).size} 种花`);
}
function humOpen(){
  humStopPreview();
  $('#hum').hidden=false; $('#hum-result').hidden=true; $('#hum-picker').hidden=true;
  $('#hum-card').classList.remove('has-res');
  hum.result=null; hum.frames=[]; hum.chunks=[]; hum.oct=0; hum.sel=-1;
  $('#hum-oct').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.oct==='0'));
  $('#hum-rec').textContent='● 开始哼唱'; $('#hum-now').textContent='—'; $('#hum-bar').style.width='0%';
  $('#hum-tip').textContent=`哼一段、外放歌曲，或上传音频/图片（最长 ${HUM_MAX} 秒）`;
  humDraw();
}
function humClose(){ humStopMic(); humStopPreview(); $('#hum').hidden=true; }

// ---------- 花谱弹窗 ----------
function buildLegend(){
  const keys=$('#lg-keys'); keys.innerHTML='';
  NOTE_ORDER.forEach((t,i)=>{
    const b=document.createElement('button'), cv=document.createElement('canvas');
    cv.width=88; cv.height=100; b.appendChild(cv);
    b.insertAdjacentHTML('beforeend',`<b>${SOLF[i]}</b><span>${CN_T[t]}</span>`);
    b.onclick=()=>{
      if(!audio()) return;
      const s=curSong(), key=(s&&s!==CUSTOM_SONG)?s.key:60;
      voice((pot&&VASE_VOICE[pot.id])||'piano', key+DEG_STEP[i], getAC().currentTime+.01, .9);
      b.classList.add('hit'); setTimeout(()=>b.classList.remove('hit'),180);
    };
    keys.appendChild(b);
    const rep=chosen[t]??typeKinds(t)[0];
    const draw=()=>{
      const g=cv.getContext('2d'); g.clearRect(0,0,88,100);
      const oldS=S; S=1; const G=A[t][0], sc=Math.min(80/G.h[0],92/G.h[1]);
      const h=bake(headOf(rep,0),G.h,sc,0,1,null,0,0); S=oldS;
      if(h) g.drawImage(h.c,(88-h.c.width)/2,(100-h.c.height)/2);
    };
    img(headOf(rep,0)).ready.then(draw);
  });
  $('#lg-vases').innerHTML=pots.map(p=>`<div>${p.name} <small>· ${VASE_INST[p.id]||''}</small></div>`).join('');
  $('#lg-colors').innerHTML=COLOR_MEAN.map(([c,n,m])=>`<div><i style="background:${c}"></i>${n} <small>${m}</small></div>`).join('');
}

// ---------- 寓意引导（每次进入可跳过，不写 localStorage；点左上角 Diyou 可随时重看；分享接收页不打扰） ----------
let guideStep=0;
function renderGuide(){
  const s=GUIDE_STEPS[guideStep];
  $('#gd-title').textContent=s.title;
  $('#gd-body').innerHTML=(s.sub?`<p class="gd-sub">${s.sub}</p>`:'')+s.lines.map(l=>`<p class="gd-line">${l}</p>`).join('');
  $('#gd-prev').hidden=guideStep===0;
  $('#gd-next').textContent=guideStep===GUIDE_STEPS.length-1?'开始做花':'下一步';
  $('#gd-dots').innerHTML=GUIDE_STEPS.map((_,i)=>`<i class="${i===guideStep?'on':''}"></i>`).join('');
}
function guideOpen(){ guideStep=0; renderGuide(); $('#guide').hidden=false; }
function guideClose(){ $('#guide').hidden=true; }

// ---------- 初始化 ----------
function init(){
  active = kinds.findIndex(k=>k.type==='rose') || 0;
  chosen[kinds[active].type]=active;
  renderActiveColors();
  buildRow(); buildPots(); buildPapers();
  setupRowScroll();
  updateSongUI();
  $('#song-play').addEventListener('click',()=>playSong(!playing));
  $('#song-name').addEventListener('click',()=>{ audio(); setSong(songIdx+1); });
  $('#song-hum').addEventListener('click',()=>{ audio(); humOpen(); });
  $('#hum-close').addEventListener('click',humClose);
  $('#hum').addEventListener('click',e=>{ if(e.target.id==='hum') humClose(); });
  $('#hum-rec').addEventListener('click',()=>{ hum.timer?humStop():humStart(); });
  $('#hum-file-btn').addEventListener('click',()=>{ audio(); $('#hum-file').value=''; $('#hum-file').click(); });
  $('#hum-file').addEventListener('change',e=>{ if(e.target.files&&e.target.files[0]) humImportFile(e.target.files[0]); });
  $('#hum-play').addEventListener('click',humPreview);
  $('#hum-use').addEventListener('click',humUse);
  $('#hum-bpm').addEventListener('input',()=>{ humStopPreview(); humSyncSong(); });
  $('#hum-oct').addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    humStopPreview(); hum.oct=+b.dataset.oct;
    $('#hum-oct').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));
    humSyncSong();
  });
  $('#hum-dur').addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b||!hum.result||hum.sel<0) return;
    humStopPreview();
    hum.result.seq[hum.sel][1]=+b.dataset.b;
    $('#hum-dur').querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',x===b));
    renderHumScore();
  });
  $('#hum-del').addEventListener('click',()=>{
    const r=hum.result; if(!r||hum.sel<0||r.seq.length<=1) return;
    humStopPreview();
    r.seq.splice(hum.sel,1);
    hum.sel=Math.min(hum.sel,r.seq.length-1);
    renderHumScore();
  });
  $('#legend-btn').addEventListener('click',()=>{ buildLegend(); $('#legend').hidden=false; });
  $('#legend-close').addEventListener('click',()=>{ $('#legend').hidden=true; });
  $('#legend').addEventListener('click',e=>{ if(e.target.id==='legend') $('#legend').hidden=true; });
  $('#brand').addEventListener('click',guideOpen);
  $('#gd-skip').addEventListener('click',guideClose);
  $('#guide').addEventListener('click',e=>{ if(e.target.id==='guide') guideClose(); });
  $('#gd-prev').addEventListener('click',()=>{ if(guideStep>0){ guideStep--; renderGuide(); } });
  $('#gd-next').addEventListener('click',()=>{ if(guideStep<GUIDE_STEPS.length-1){ guideStep++; renderGuide(); } else guideClose(); });
  updateUI();
  resize();
  // 预加载花瓶 + 花盘代表花
  potPictures();
  for(const t of types()){const k=typeKinds(t)[0]; img(headOf(k,0)); img(stemOf(k,0));}
  // 接收链接：无论是否有分享参数都要启动主渲染循环，否则分享页花束不绘制
  if(decodeLink()){ showReceive(giftData); }
  else { guideOpen(); }
  requestAnimationFrame(loop);
  setTimeout(()=>$('#loading').classList.add('hide'), 300);
}
// 花材行横向滑动：触摸走浏览器原生（pan-x），桌面补“按住拖拽 + 纵向滚轮转横向”，
// 拖拽超过阈值时吞掉这次 click，避免拖花时误加花；同时维护右缘渐隐提示。
function setupRowScroll(){
  const row=$('#row'); if(!row) return;
  let down=false,startX=0,startL=0,moved=false;
  const sync=()=>{
    const max=row.scrollWidth-row.clientWidth;
    row.classList.toggle('can-scroll',max>8);
    row.classList.toggle('at-end',row.scrollLeft>=max-6);
  };
  row.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='mouse'||e.button!==0) return; // 触摸交给原生滚动
    down=true;moved=false;startX=e.clientX;startL=row.scrollLeft;row.classList.add('dragging');
  });
  window.addEventListener('pointermove',e=>{
    if(!down) return;
    const dx=e.clientX-startX;
    if(Math.abs(dx)>6) moved=true;
    if(moved){ row.scrollLeft=startL-dx; e.preventDefault(); }
  });
  const endDrag=()=>{ down=false; row.classList.remove('dragging'); };
  window.addEventListener('pointerup',endDrag);
  window.addEventListener('pointercancel',endDrag);
  row.addEventListener('click',e=>{ if(moved){ e.stopPropagation(); e.preventDefault(); moved=false; } },true);
  row.addEventListener('wheel',e=>{
    if(Math.abs(e.deltaY)>Math.abs(e.deltaX)&&row.scrollWidth>row.clientWidth){
      row.scrollLeft+=e.deltaY; e.preventDefault();
    }
  },{passive:false});
  row.addEventListener('scroll',sync,{passive:true});
  window.addEventListener('resize',sync);
  const kick=()=>{ sync(); setTimeout(sync,200); setTimeout(sync,900); };
  kick();
  // 字体/缩略图异步布局后再校准一次
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(kick);
}
function potPictures(){return Promise.all(pots.flatMap(p=>[img(p.id).ready,img(p.back).ready]));}

if(document.readyState==='complete') init();
else window.addEventListener('load',init);
let rt; window.addEventListener('resize',()=>{clearTimeout(rt); rt=setTimeout(resize,120);});
