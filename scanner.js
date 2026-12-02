import{W,H,CORNERS,CARD_MARKERS,ANSWER_RECT,layout}from './core.js?v=4.1';
// All image-processing functions are pure and can be tested without a camera.
export function detectMarkers(imageData){const{width:w,height:h,data}=imageData;const binary=new Uint8Array(w*h);for(let i=0,p=0;i<binary.length;i++,p+=4){const g=(data[p]*299+data[p+1]*587+data[p+2]*114)/1000;binary[i]=g<105?1:0;}
const visited=new Uint8Array(w*h),queue=new Int32Array(w*h),byCorner=[[],[],[],[]];const maxDim=Math.max(w,h);const minSize=Math.max(6,maxDim*.007),maxSize=Math.max(32,maxDim*.065);
// Only search the four margins where the large registration squares are expected.
for(let cy=0;cy<4;cy++){const left=(cy===0||cy===3),top=cy<=1;const x1=left?0:Math.floor(w*.72),x2=left?Math.floor(w*.28):w;const y1=top?0:Math.floor(h*.72),y2=top?Math.floor(h*.28):h;for(let y=y1;y<y2;y++)for(let x=x1;x<x2;x++){const start=y*w+x;if(!binary[start]||visited[start])continue;let head=0,tail=0;queue[tail++]=start;visited[start]=1;let minx=x,maxx=x,miny=y,maxy=y;while(head<tail){const p=queue[head++],px=p%w,py=(p/w)|0;if(px<minx)minx=px;if(px>maxx)maxx=px;if(py<miny)miny=py;if(py>maxy)maxy=py;const nn=[p-1,p+1,p-w,p+w];for(let k=0;k<4;k++){const n=nn[k];if(n<0||n>=w*h)continue;const nx=n%w,ny=(n/w)|0;if(Math.abs(nx-px)+Math.abs(ny-py)!==1)continue;if(nx<x1||nx>=x2||ny<y1||ny>=y2||visited[n]||!binary[n])continue;visited[n]=1;queue[tail++]=n;}}
const bw=maxx-minx+1,bh=maxy-miny+1,fill=tail/(bw*bh);if(bw<minSize||bw>maxSize||bh<minSize||bh>maxSize||bw/bh<.66||bw/bh>1.5||fill<.58)continue;const mx=(minx+maxx)/2,my=(miny+maxy)/2,tx=left?.058:.942,ty=top?.053:.947;const dx=mx/w-tx,dy=my/h-ty;byCorner[cy].push({x:mx,y:my,score:dx*dx+dy*dy+Math.abs(bw/bh-1)*.005+(1-fill)*.005});}}
if(byCorner.some(a=>!a.length))return null;return byCorner.map(a=>a.sort((p,q)=>p.score-q.score)[0]);}
export function homography(from,to){const A=[],b=[];for(let i=0;i<4;i++){const{x,y}=from[i],u=to[i].x,v=to[i].y;A.push([x,y,1,0,0,0,-u*x,-u*y]);b.push(u);A.push([0,0,0,x,y,1,-v*x,-v*y]);b.push(v);}for(let i=0;i<8;i++){let pivot=i;for(let j=i+1;j<8;j++)if(Math.abs(A[j][i])>Math.abs(A[pivot][i]))pivot=j;if(Math.abs(A[pivot][i])<1e-12)throw Error('Não foi possível alinhar a folha.');[A[i],A[pivot]]=[A[pivot],A[i]];[b[i],b[pivot]]=[b[pivot],b[i]];const d=A[i][i];for(let k=i;k<8;k++)A[i][k]/=d;b[i]/=d;for(let j=0;j<8;j++)if(j!==i){const mul=A[j][i];for(let k=i;k<8;k++)A[j][k]-=mul*A[i][k];b[j]-=mul*b[i];}}return [...b,1];}
export function projectPoint(h,x,y){const den=h[6]*x+h[7]*y+1;return{x:(h[0]*x+h[1]*y+h[2])/den,y:(h[3]*x+h[4]*y+h[5])/den};}
export function evaluateBubbles(imageData,fromCorners,qCount,aCount){if(!fromCorners||fromCorners.length!==4)throw Error('Quatro marcadores são necessários.');const h=homography(CORNERS,fromCorners);const l=layout(qCount,aCount),{width:w,height:ht,data}=imageData;let answers=[],scores=[];for(const row of l.cells){const dark=[];for(const bubble of row.bubbles){const p=projectPoint(h,bubble.x,bubble.y),rPoint=projectPoint(h,bubble.x+bubble.radius,bubble.y);const r=Math.max(3,Math.hypot(rPoint.x-p.x,rPoint.y-p.y)*.58);let total=0,mark=0;for(let dy=-Math.ceil(r);dy<=Math.ceil(r);dy++)for(let dx=-Math.ceil(r);dx<=Math.ceil(r);dx++){if(dx*dx+dy*dy>r*r)continue;const x=Math.round(p.x+dx),y=Math.round(p.y+dy);if(x<0||x>=w||y<0||y>=ht)continue;const i=(y*w+x)*4,g=(data[i]*299+data[i+1]*587+data[i+2]*114)/1000;total++;if(g<170)mark++;}dark.push(total?mark/total:0);}const indexed=dark.map((v,i)=>({v,i})).sort((a,b)=>b.v-a.v);const peak=indexed[0],second=indexed[1];const selected=peak.v>.13&&peak.v-second.v>.075?peak.i:null;const uncertain=selected===null||second.v>.13||peak.v<.29;answers.push(selected);scores.push({values:dark,uncertain});}return{answers,scores};}

// ProvaQR v4: leitura do CARTÃO INFERIOR, sem capturar a folha inteira.
// Cada vídeo fornece um ImageData; localizar quatro marcas de registro,
// retificar a perspectiva e analisar somente o centro de cada bolinha.

export function detectCardMarkers(imageData){
  const {width:w,height:h,data}=imageData,n=w*h;
  // A4 em vídeo com largura < 520 px não é suficiente para ler bolinhas de ~10 px.
  if(w<520||h<280)return null;
  const black=new Uint8Array(n),seen=new Uint8Array(n),queue=new Int32Array(n);
  for(let p=0,i=0;p<n;p++,i+=4){
    black[p]=(data[i]*.299+data[i+1]*.587+data[i+2]*.114)<85?1:0;
  }
  const minSide=Math.max(10,Math.round(w*.009));
  const maxSide=Math.min(110,Math.round(w*.11));
  const candidates=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const start=y*w+x;
    if(!black[start]||seen[start])continue;
    let head=0,tail=1,minX=x,maxX=x,minY=y,maxY=y;
    queue[0]=start;seen[start]=1;
    while(head<tail){
      const idx=queue[head++],px=idx%w,py=(idx/w)|0;
      if(px<minX)minX=px;if(px>maxX)maxX=px;
      if(py<minY)minY=py;if(py>maxY)maxY=py;
      let z=idx-1;
      if(px>0&&black[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}
      z=idx+1;if(px<w-1&&black[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}
      z=idx-w;if(py>0&&black[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}
      z=idx+w;if(py<h-1&&black[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}
    }
    const bw=maxX-minX+1,bh=maxY-minY+1;
    if(bw<minSide||bh<minSide||bw>maxSide||bh>maxSide)continue;
    const aspect=bw/bh,fill=tail/(bw*bh);
    // Quadrados sólidos, não letras, círculos vazios ou padrões do QR.
    if(aspect<.75||aspect>1.34||fill<.83)continue;
    candidates.push({x:(maxX+minX)/2,y:(maxY+minY)/2,size:(bw+bh)/2,fill});
  }
  if(candidates.length<4)return null;
  const options=candidates.sort((a,b)=>b.size-a.size).slice(0,22);
  let best=null,bestScore=Infinity;
  for(let a=0;a<options.length-3;a++)for(let b=a+1;b<options.length-2;b++)
  for(let c=b+1;c<options.length-1;c++)for(let d=c+1;d<options.length;d++){
    const selected=[options[a],options[b],options[c],options[d]].sort((p,q)=>p.y-q.y);
    const top=selected.slice(0,2).sort((p,q)=>p.x-q.x);
    const bottom=selected.slice(2).sort((p,q)=>p.x-q.x);
    const ordered=[top[0],top[1],bottom[1],bottom[0]];
    const [tl,tr,br,bl]=ordered;
    const topW=tr.x-tl.x,botW=br.x-bl.x;
    const leftH=bl.y-tl.y,rightH=br.y-tr.y;
    if(Math.min(topW,botW)<w*.35||Math.min(leftH,rightH)<h*.20)continue;
    if(Math.abs(tr.y-tl.y)>.25*topW||Math.abs(br.y-bl.y)>.25*botW)continue;
    if(Math.abs(bl.x-tl.x)>.30*leftH||Math.abs(br.x-tr.x)>.30*rightH)continue;
    const ratio=(topW+botW)/(leftH+rightH);
    if(ratio<.92||ratio>2.70)continue;
    const sizes=ordered.map(p=>p.size),min=Math.min(...sizes),max=Math.max(...sizes);
    if(max/min>2.5)continue;
    const score=Math.abs(Math.log(ratio/1.55))*2
      +Math.abs(topW-botW)/(topW+botW)
      +Math.abs(leftH-rightH)/(leftH+rightH)
      +(max-min)/(max+min)
      -Math.min(1,(topW+botW)/(2*w))*.4;
    if(score<bestScore){bestScore=score;best=ordered;}
  }
  return best;
}

export function readCardAnswers(imageData,foundMarkers,qCount,aCount){
  if(!foundMarkers||foundMarkers.length!==4)throw Error('Quatro marcas no quadro não identificadas.');
  const transform=homography(CARD_MARKERS,foundMarkers),{width:w,height:h,data}=imageData;
  const answers=[],scores=[];
  for(const row of layout(qCount,aCount).cells){
    const values=[];
    for(const b of row.bubbles){
      const center=projectPoint(transform,b.x,b.y);
      const edgeX=projectPoint(transform,b.x+b.radius,b.y);
      const edgeY=projectPoint(transform,b.x,b.y+b.radius);
      const radX=Math.hypot(edgeX.x-center.x,edgeX.y-center.y),radY=Math.hypot(edgeY.x-center.x,edgeY.y-center.y);
      const r=Math.max(2,Math.min(radX,radY)*.52);
      let dark=0,total=0;
      for(let dy=-Math.ceil(r);dy<=Math.ceil(r);dy++)for(let dx=-Math.ceil(r);dx<=Math.ceil(r);dx++){
        if(dx*dx+dy*dy>r*r)continue;
        const px=Math.round(center.x+dx),py=Math.round(center.y+dy);
        if(px<0||py<0||px>=w||py>=h)continue;
        const k=(py*w+px)*4;
        if(data[k]*.299+data[k+1]*.587+data[k+2]*.114<165)dark++;
        total++;
      }
      values.push(total?dark/total:0);
    }
    const ranked=values.map((v,i)=>({v,i})).sort((p,q)=>q.v-p.v);
    const top=ranked[0],second=ranked[1];
    const selected=top.v>=.33&&top.v-second.v>=.20&&second.v<.28?top.i:null;
    // Questões em branco são possíveis; duas preenchidas/ruído devem ser revisadas.
    const ambiguous=(top.v>=.20&&selected===null)||(selected!==null&&(top.v<.55||second.v>.14));
    answers.push(selected);
    scores.push({values,uncertain:ambiguous,blank:top.v<.20});
  }
  return {answers,scores,uncertain:scores.filter(x=>x.uncertain).length};
}

export function qrInsideCard(qrCenter,markers){
  if(!qrCenter)return true; // Leitores de alguns navegadores não devolvem coordenadas.
  const pos=projectPoint(homography(markers,CARD_MARKERS),qrCenter.x,qrCenter.y);
  // O QR fica no cabeçalho esquerdo do cartão, junto às marcações.
  return pos.x>=ANSWER_RECT.x+35&&pos.x<=ANSWER_RECT.x+370&&
    pos.y>=ANSWER_RECT.y-16&&pos.y<=ANSWER_RECT.y+214;
}
