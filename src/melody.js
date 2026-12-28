/* DiYou 化境引擎：离线高精度主旋律提取（高通 + 2048点FFT + Viterbi）与画作转旋律配色 */
import { HUM_MAX, SEMI2DEG, clamp, songDeg } from './config.js';

export function noteLabel(m,key){
  if(!m) return '0';
  const d=m-key, oct=Math.floor(d/12), pc=((d%12)+12)%12, deg=SEMI2DEG[pc];
  return String(deg+1)+(oct>0?"'".repeat(oct):oct<0?','.repeat(-oct):'');
}
export function durMark(b){ return b<=.6?'半拍':b>=1.75?'两拍':''; }
export function yinPitch(buf,sr){
  const N=buf.length, maxLag=Math.min(Math.floor(sr/80),N>>1), minLag=Math.floor(sr/1050);
  const d=new Float32Array(maxLag);
  for(let l=1;l<maxLag;l++){ let s=0; for(let i=0;i<N-maxLag;i++){ const x=buf[i]-buf[i+l]; s+=x*x; } d[l]=s; }
  let run=0; const c=new Float32Array(maxLag); c[0]=1;
  for(let l=1;l<maxLag;l++){ run+=d[l]; c[l]=d[l]*l/(run||1); }
  for(let l=minLag;l<maxLag-1;l++){
    if(c[l]<.13){ while(l+1<maxLag&&c[l+1]<c[l]) l++;
      const a=c[l-1],b=c[l],cc=c[l+1], p=l+(a-cc)/(2*(a-2*b+cc)||1);
      return [sr/p,1-c[l]]; }
  }
  return [0,0];
}
// 轻量原地基-2 FFT（2048点，~0.08ms/帧）
function fftInPlace(re,im){
  const n=re.length;
  for(let i=1,j=0;i<n;i++){
    let bit=n>>1; for(;j&bit;bit>>=1) j^=bit; j^=bit;
    if(i<j){ let t=re[i];re[i]=re[j];re[j]=t; t=im[i];im[i]=im[j];im[j]=t; }
  }
  for(let len=2;len<=n;len<<=1){
    const ang=-2*Math.PI/len, wR=Math.cos(ang), wI=Math.sin(ang);
    for(let i=0;i<n;i+=len){
      let cR=1, cI=0;
      for(let j=0;j<len>>1;j++){
        const uR=re[i+j], uI=im[i+j], k=i+j+(len>>1);
        const vR=re[k]*cR-im[k]*cI, vI=re[k]*cI+im[k]*cR;
        re[i+j]=uR+vR; im[i+j]=uI+vI; re[k]=uR-vR; im[k]=uI-vI;
        const nR=cR*wR-cI*wI; cI=cR*wI+cI*wR; cR=nR;
      }
    }
  }
}
// 2 阶巴特沃斯高通滤波（220Hz），物理切掉左手低音伴奏与环境低频底噪
function highpass220(x,sr){
  const w0=2*Math.PI*220/sr, c=Math.cos(w0), s=Math.sin(w0), a=s/Math.SQRT2;
  const b0=(1+c)/2/(1+a), b1=-(1+c)/(1+a), b2=b0, a1=-2*c/(1+a), a2=(1-a)/(1+a);
  const y=new Float32Array(x.length);
  let x1=0,x2=0,y1=0,y2=0;
  for(let i=0;i<x.length;i++){
    const x0=x[i], y0=b0*x0+b1*x1+b2*x2-a1*y1-a2*y2;
    y[i]=y0; x2=x1; x1=x0; y2=y1; y1=y0;
  }
  return y;
}
function downsample16k(pcm,sr){
  const target=16000, maxSamples=Math.min(pcm.length,Math.floor(sr*HUM_MAX));
  if(sr<=target) return {x:pcm.subarray(0,maxSamples),sr};
  const ratio=sr/target, len=Math.floor(maxSamples/ratio), out=new Float32Array(len);
  for(let i=0;i<len;i++){
    const a=Math.floor(i*ratio), b=Math.min(maxSamples,Math.floor((i+1)*ratio));
    let s=0; for(let j=a;j<b;j++) s+=pcm[j];
    out[i]=s/Math.max(1,b-a);
  }
  return {x:out,sr:target};
}
export function analyzeOfflinePCM(rawPcm,rawSr,oct=0){
  const {x,sr}=downsample16k(rawPcm,rawSr);
  if(x.length<sr*.4) return null;
  const xhp=highpass220(x,sr);
  const N=2048, HOP=320, half=N>>1, df=sr/N; // 20ms 步长，7.81Hz 频率分辨率
  const win=new Float32Array(N);
  for(let i=0;i<N;i++) win[i]=.5-.5*Math.cos(2*Math.PI*i/(N-1));
  const re=new Float32Array(N), im=new Float32Array(N);
  const mag=new Float32Array(half), prevMag=new Float32Array(half), magDb=new Float32Array(half), sal=new Float32Array(half);
  const times=[], yinTrack=[], candsList=[], flux=[];
  let yinVoiced=0, totalVoiced=0;

  for(let off=0;off+N<=x.length;off+=HOP){
    times.push(off/sr);
    let rRaw=0, rHp=0;
    for(let i=0;i<N;i++){ const v=x[off+i], vh=xhp[off+i]; rRaw+=v*v; rHp+=vh*vh; re[i]=vh*win[i]; im[i]=0; }
    rRaw=Math.sqrt(rRaw/N); rHp=Math.sqrt(rHp/N);
    fftInPlace(re,im);
    let fl=0;
    for(let i=0;i<half;i++){
      const m=Math.hypot(re[i],im[i])/(N*.5);
      mag[i]=m;
      if(off>0&&m>prevMag[i]) fl+=m-prevMag[i];
      prevMag[i]=m;
      magDb[i]=20*Math.log10(m+1e-7);
    }
    flux.push(fl);
    if(rRaw<.012){ yinTrack.push(0); candsList.push([[0,1]]); continue; }
    totalVoiced++;
    // 1) YIN（纯人声哼唱检测）
    const [hzv,cl]=yinPitch(x.subarray(off,off+1024),sr);
    if(hzv>80&&hzv<950&&cl>.88){ yinTrack.push(69+12*Math.log2(hzv/440)); yinVoiced++; }
    else yinTrack.push(0);

    // 2) 高通频谱局部底噪扣除 + 谐波显著度（多声部/伴奏主旋律）
    if(rHp<.01){ candsList.push([[0,1]]); continue; }
    const k=8;
    for(let i=0;i<half;i++){
      const lo=Math.max(0,i-k), hi=Math.min(half-1,i+k);
      let s=0; for(let j=lo;j<=hi;j++) s+=magDb[j];
      const prom=Math.max(0,magDb[i]-s/(hi-lo+1)-4);
      const act=Math.max(0,magDb[i]+62)/62;
      sal[i]=prom*act;
    }
    const cands=[];
    for(let m=58;m<=87;m++){
      const f0=440*Math.pow(2,(m-69)/12), b0=Math.round(f0/df);
      if(b0<=1||b0>=half-1) continue;
      const fund=Math.max(sal[b0-1],sal[b0],sal[b0+1]);
      if(fund<1.5) continue;
      let sc=fund;
      for(const [h,w] of [[2,.7],[3,.35],[4,.15]]){
        const bh=Math.round(f0*h/df);
        if(bh>=1&&bh<half-1) sc+=w*Math.max(sal[bh-1],sal[bh],sal[bh+1]);
      }
      const bSub=Math.round((f0*.5)/df);
      if(bSub>=2&&bSub<half-1){
        const sub=Math.max(sal[bSub-1],sal[bSub],sal[bSub+1]);
        if(sub>fund*1.1) sc*=.4;
      }
      sc*=1+.032*Math.max(0,m-62); // 顶声部主旋律优先
      cands.push([m,sc]);
    }
    cands.sort((a,b)=>b[1]-a[1]);
    if(!cands.length||cands[0][1]<5.5) candsList.push([[0,1]]);
    else {
      const mx=cands[0][1];
      candsList.push(cands.slice(0,4).filter(u=>u[1]>=mx*.45).map(([m,s])=>[m,s/mx]));
    }
  }
  const T=times.length; if(T<10) return null;

  // 3) 频谱通量起音峰值（准确切分同音重复，如 6 6 6 / 1 1 5 5）
  const sortedFl=flux.slice().sort((a,b)=>a-b), p75=sortedFl[Math.floor(T*.75)]||0;
  const onsetPeaks=new Uint8Array(T);
  for(let i=2;i<T-2;i++){
    const w=flux.slice(Math.max(0,i-10),i+11).sort((a,b)=>a-b), med=w[w.length>>1]||0;
    if(flux[i]>med*1.85&&flux[i]>p75&&flux[i]>=flux[i-1]&&flux[i]>=flux[i+1]) onsetPeaks[i]=1;
  }

  // 4) 自动判定单声部人声哼唱 vs 带伴奏歌曲
  const useYin=totalVoiced>0&&(yinVoiced/totalVoiced)>.55;
  let path;
  if(useYin){
    // 5 帧中值平滑
    path=yinTrack.map((v,i)=>{
      if(!v) return 0;
      const w=yinTrack.slice(Math.max(0,i-2),i+3).filter(Boolean).sort((a,b)=>a-b);
      return w[w.length>>1];
    });
  } else {
    // Viterbi 动态规划追踪最连贯的顶声部主旋律（抑制伴奏突然下探）
    const dp=[candsList[0].map(c=>c[1])], back=[candsList[0].map(()=>0)];
    for(let t=1;t<T;t++){
      const curC=candsList[t], prvC=candsList[t-1], isOn=onsetPeaks[t];
      const row=[], brow=[];
      for(let j=0;j<curC.length;j++){
        const [mj,sj]=curC[j]; let bestV=-1e9, bestP=0;
        for(let i=0;i<prvC.length;i++){
          const mi=prvC[i][0]; let tr=0;
          if(!mi&&!mj) tr=.2;
          else if(!mi||!mj) tr=-.35;
          else {
            const diff=mj-mi, ad=Math.abs(diff);
            if(ad===0) tr=isOn?.1:.55;
            else if(ad<=2) tr=isOn?.35:.15;
            else if(ad<=5) tr=isOn?.1:-.25;
            else tr=isOn?(diff<0?-.45:-.15):(diff<0?-1.1:-.65);
          }
          const v=dp[t-1][i]+sj+tr;
          if(v>bestV){ bestV=v; bestP=i; }
        }
        row.push(bestV); brow.push(bestP);
      }
      dp.push(row); back.push(brow);
    }
    path=new Array(T);
    let idx=0; for(let j=1;j<dp[T-1].length;j++) if(dp[T-1][j]>dp[T-1][idx]) idx=j;
    for(let t=T-1;t>=0;t--){ path[t]=candsList[t][idx][0]; idx=back[t][idx]; }
  }

  // 5) 切分音符 + 过滤极短下探伴奏残留
  const notes=[]; let cur=null;
  const close=()=>{ if(cur&&cur.t1-cur.t0>=.08){ const p=cur.ps.slice().sort((a,b)=>a-b); cur.m=p[p.length>>1]; notes.push(cur); } cur=null; };
  for(let t=0;t<T;t++){
    const v=path[t], tm=times[t], isOn=onsetPeaks[t];
    if(!v){ if(cur&&tm-cur.t1>.06) close(); continue; }
    if(!cur||Math.abs(v-cur.ps[cur.ps.length-1])>.8||(isOn&&tm-cur.t0>=.24)){
      close(); cur={t0:tm,t1:tm,ps:[v]};
    } else { cur.t1=tm; cur.ps.push(v); }
  }
  close();
  const clean=[];
  for(let i=0;i<notes.length;i++){
    const n=notes[i], dur=n.t1-n.t0;
    if(i>0&&i<notes.length-1&&dur<.18&&notes[i-1].m-n.m>=4&&notes[i+1].m-n.m>=4) continue;
    clean.push(n);
  }
  if(clean.length<3) return null;

  // 6) 音准对齐 + 12 大调找调
  const fr=clean.map(n=>n.m-Math.round(n.m)).sort((a,b)=>a-b), tune=fr[fr.length>>1];
  clean.forEach(n=>n.s=Math.round(n.m-tune));
  const MAJ=new Set([0,2,4,5,7,9,11]); let best=0, bs=-1e9;
  for(let tn=0;tn<12;tn++){
    let sc=0; for(const n of clean){ const pc=((n.s-tn)%12+12)%12; sc+=(MAJ.has(pc)?1:-1.2)*(n.t1-n.t0+.1); }
    const lastPc=((clean[clean.length-1].s-tn)%12+12)%12, firstPc=((clean[0].s-tn)%12+12)%12;
    if(lastPc===0) sc+=.6; if(firstPc===0||firstPc===7) sc+=.3;
    if(sc>bs){ bs=sc; best=tn; }
  }
  const baseKey=60+best;
  const sorted=clean.map(n=>n.s).sort((a,b)=>a-b), mid=sorted[sorted.length>>1];
  const shift=Math.round((baseKey+6-mid)/12)*12;
  for(const n of clean){
    let s=n.s+shift; const pc=((s-baseKey)%12+12)%12;
    if(!MAJ.has(pc)) s-=1;
    let d=s-baseKey;
    while(d<-5) d+=12;
    while(d>19) d-=12;
    n.off=d;
  }

  // 7) 起音包络自相关估速（60–160 BPM），失败时回退起音间隔中位数
  let bestLag=0, bestAc=0;
  const minLag=Math.round((60/160)/.02), maxLag=Math.round((60/60)/.02);
  for(let lag=minLag;lag<=maxLag&&lag<T/2;lag++){
    let acv=0; for(let i=0;i<T-lag;i++) acv+=flux[i]*flux[i+lag];
    if(acv>bestAc){ bestAc=acv; bestLag=lag; }
  }
  let bpm=bestLag?Math.round(60/(bestLag*.02)/2)*2:0;
  if(!bpm||bpm<60||bpm>160){
    const ioi=[]; for(let i=1;i<clean.length;i++) ioi.push(clean[i].t0-clean[i-1].t0);
    let beat=ioi.slice().sort((a,b)=>a-b)[ioi.length>>1]||.5;
    while(beat<.32) beat*=2; while(beat>1.1) beat/=2;
    bpm=Math.round(60/beat/2)*2;
  }
  bpm=clamp(bpm,60,160);
  const spb=60/bpm, seq=[];
  clean.forEach((n,i)=>{
    const next=clean[i+1], spanT=next?next.t0-n.t0:(n.t1-n.t0)+spb*.5;
    const held=Math.max(.5,Math.round((n.t1-n.t0+.06)/spb*2)/2);
    let b=Math.max(.5,Math.round(spanT/spb*2)/2);
    b=b<=.75?.5:b>=1.75?2:1;
    if(next&&spanT/spb-held>=1.2){ seq.push([n.off,held<=.75?.5:1]); seq.push([null,1]); }
    else seq.push([n.off,b]);
  });
  if(seq.length&&seq[seq.length-1][0]==null) seq.pop();
  const trimmed=seq.slice(0,96), key=clamp(baseKey+oct,48,72);
  return {baseKey, seq:trimmed, song:makeHumSong(key,bpm,trimmed.map(([off,b])=>[off==null?0:clamp(key+off,36,96),b]))};
}

// 把一幅画/照片从左到右“读”成旋律 + 提取画作主色板（五声音阶+大调自然起伏，任何画都好听）
export function imageToMelody(imgEl,thumbUrl,oct=0){
  const W=64, H=48, cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const g=cv.getContext('2d'); g.drawImage(imgEl,0,0,W,H);
  const px=g.getImageData(0,0,W,H).data;
  const COLS=16, cw=W/COLS;
  const SCALE=[-5,-3,0,2,4,7,9,12,14,16]; // 5, 6, 1 2 3 5 6 1' 2' 3'
  let sumWarm=0, sumSat=0, sumLum=0;
  const bins=new Map();
  const cols=[];
  for(let ci=0;ci<COLS;ci++){
    let wSum=0, ySum=0, lSum=0, lSq=0, n=0;
    const x0=Math.floor(ci*cw), x1=Math.floor((ci+1)*cw);
    for(let y=0;y<H;y++){
      for(let x=x0;x<x1;x++){
        const i=(y*W+x)*4, r=px[i], gr=px[i+1], b=px[i+2];
        const lum=(.299*r+.587*gr+.114*b)/255;
        const mx=Math.max(r,gr,b), mn=Math.min(r,gr,b), sat=mx?(mx-mn)/mx:0;
        const wt=.2+lum*.5+sat*.6;
        wSum+=wt; ySum+=(1-y/H)*wt; lSum+=lum; lSq+=lum*lum; n++;
        sumWarm+=(r-b)/255; sumSat+=sat; sumLum+=lum;
        // 量化颜色分桶提取画作主色（优先有色彩的像素）
        if(sat>.18&&lum>.12&&lum<.92){
          const key=`${r>>5},${gr>>5},${b>>5}`;
          const cur=bins.get(key)||[0,0,0,0];
          cur[0]+=r; cur[1]+=gr; cur[2]+=b; cur[3]+=1+sat*2;
          bins.set(key,cur);
        }
      }
    }
    const meanL=lSum/n, stdL=Math.sqrt(Math.max(0,lSq/n-meanL*meanL)), cy=ySum/(wSum||1);
    cols.push({val:.58*cy+.42*meanL, contrast:stdL});
  }
  const vals=cols.map(c=>c.val), lo=Math.min(...vals), hi=Math.max(...vals), span=Math.max(.08,hi-lo);
  const totalPx=W*H, warm=sumWarm/totalPx, sat=sumSat/totalPx, bright=sumLum/totalPx;
  // 根据画作色温与明暗定调与速度
  const baseKey=warm>.08?60:(warm<-.06?63:65); // 暖画 C 大调 / 冷画降 E 大调 / 中性 F 大调
  const bpm=clamp(Math.round((82+sat*26+bright*18+(warm>0?6:-4))/2)*2,76,120);
  const mood=warm>.08?'暖光画意':warm<-.06?'夜色画意':sat>.38?'浓彩画意':'柔色画意';
  // 提取前 4 个最具代表性的画作主色
  const sortedBins=[...bins.values()].sort((a,b)=>b[3]-a[3]);
  const palette=[];
  for(const [sr,sg,sb,cnt] of sortedBins){
    const rgb=[Math.round(sr/cnt),Math.round(sg/cnt),Math.round(sb/cnt)];
    if(palette.every(p=>Math.hypot(p[0]-rgb[0],p[1]-rgb[1],p[2]-rgb[2])>55)) palette.push(rgb);
    if(palette.length>=4) break;
  }
  if(!palette.length) palette.push([235,210,165],[195,145,125]);
  // 16 列转 16 音旋律，并在第 8 音（半终止）和第 16 音（主音收束）自然呼吸
  const seq=[];
  cols.forEach((c,i)=>{
    const norm=(c.val-lo)/span;
    let idx=clamp(Math.round(norm*(SCALE.length-1)),0,SCALE.length-1);
    let off=SCALE[idx];
    if(i===7) off=7; // 半乐句落 sol
    if(i===COLS-1) off=0; // 结尾落主音 do
    const b=(i===7||i===COLS-1)?2:(c.contrast>.22?.5:1);
    seq.push([off,b]);
  });
  const key=clamp(baseKey+oct,48,72);
  const song=makeHumSong(key,bpm,seq.map(([off,b])=>[clamp(key+off,36,96),b]));
  song.name='画中旋律'; song.mood=mood;
  return {baseKey, seq, song, palette, thumbUrl, mood};
}

// 给哼唱旋律自动配一条简单的左手：每小节根据开头的音选 I / IV / V
export function makeHumSong(key,bpm,seq){
  const bass=[], total=seq.reduce((a,n)=>a+n[1],0);
  for(let bar=0;bar*4<total;bar++){
    let acc=0, first=0; for(const [mm,b] of seq){ if(acc>=bar*4&&mm){ first=mm; break; } acc+=b; }
    const deg=first?songDeg(first,key)%7:0;
    const r=key-12+(deg===3||deg===5?5:[1,4,6].includes(deg)?7:0);
    bass.push([r,2],[r+7,2]);
  }
  return {id:'hum',name:'我的哼唱',mood:'哼唱',bpm,key,seq,bassSeq:bass};
}

