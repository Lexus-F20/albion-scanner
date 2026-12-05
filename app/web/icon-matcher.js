"use strict";

// Offline reference matching. The source image and its derived features never leave the device.
function itemFamily(id) {
  return id.replace(/^T[1-8]_/, "").replace(/@[1-4]$/, "");
}

function readIconIndex(index) {
  const size = index.points.length * 3;
  const values = Uint8Array.from(atob(index.data), ch => ch.charCodeAt(0));
  if (index.version !== 1 || size < 30 || values.length !== size * index.ids.length) throw Error("Icon index incomplete");
  return values;
}

function guessIconSlots(source, index) {
  const {width:w, height:h, data} = source;
  const badgePts = index.badgePoints;
  const templates = Object.entries(index.badges);
  const hits = [];
  // Compare only the mobile inventory's small circular tier badges. Do not treat
  // every matching patch as a slot: repeated row/column alignment is needed.
  const keyPositions = [badgePts.findIndex(([x,y])=>x===-9&&y===0), badgePts.findIndex(([x,y])=>x===9&&y===0)];
  for (let scale=.52; scale<=Math.min(3.2, w/105, h/95); scale*=1.13) {
    const offsets = badgePts.map(([x,y]) => (Math.round(y*scale)*w + Math.round(x*scale))*4);
    const step = Math.max(2,Math.round(scale*2.15));
    const radius = Math.ceil(12*scale);
    for (let y=radius; y<h-Math.ceil(71*scale); y+=step) {
      for (let x=radius; x<w-Math.ceil(71*scale); x+=step) {
        const pos=(y*w+x)*4;
        const a=pos+offsets[keyPositions[0]], b=pos+offsets[keyPositions[1]];
        // Both horizontal badge edges should not be glaringly bright.
        if (Math.min(data[a]+data[a+1]+data[a+2],data[b]+data[b+1]+data[b+2])>615) continue;
        let tier=0, best=37*badgePts.length*3;
        for (const [t, tpl] of templates) {
          let pre=0;
          for (const j of keyPositions) {
            const p=pos+offsets[j], v=j*3;
            pre+=Math.abs(data[p]-tpl[v])+Math.abs(data[p+1]-tpl[v+1])+Math.abs(data[p+2]-tpl[v+2]);
          }
          if (pre>218) continue;
          let score=0;
          for (let j=0; j<offsets.length; j++) {
            const p=pos+offsets[j], v=j*3;
            score+=Math.abs(data[p]-tpl[v])+Math.abs(data[p+1]-tpl[v+1])+Math.abs(data[p+2]-tpl[v+2]);
            if (score>=best) break;
          }
          if (score<best) { best=score; tier=Number(t); }
        }
        if (tier) hits.push({x,y,scale,tier,badge:best/(badgePts.length*3)});
      }
    }
  }
  hits.sort((a,b)=>a.badge-b.badge);
  const seeds = [];
  for (const hit of hits) {
    if (seeds.length>=300) break;
    if (!seeds.some(s=>Math.hypot(s.x-hit.x,s.y-hit.y)<22*Math.max(s.scale,hit.scale))) seeds.push(hit);
  }
  let best=[], bestWeight=0;
  // A consistent lattice filters out spurious badges in UI chrome, item artwork and labels.
  for (const anchor of seeds.slice(0,40)) for (const ratio of [.91,.955,1,1.045,1.09]) {
    const scale=anchor.scale*ratio;
    const pitch=122*scale, eps=7.5*scale;
    const group=seeds.filter(s=>{
      if (s.scale/scale<.76 || s.scale/scale>1.3) return false;
      const dx=(s.x-anchor.x)/pitch, dy=(s.y-anchor.y)/pitch;
      return Math.abs(dx-Math.round(dx))*pitch<=eps && Math.abs(dy-Math.round(dy))*pitch<=eps;
    });
    const anchors=group.filter(s=>s.badge<=26);
    if (anchors.length<2 || !anchors.some(a=>group.some(b=>{
      const dist=Math.hypot(a.x-b.x,a.y-b.y)/pitch;
      return dist>.9&&dist<1.1;
    }))) continue;
    const weight=scale**2.0 * group.reduce((a,b)=>a+Math.max(0,36-b.badge)**2,0);
    if(weight>bestWeight){bestWeight=weight; best=group.map(s=>({...s,scale}));}
  }
  if (best.length<2) best=seeds.filter(s=>s.badge<=20).slice(0,1);
  // Fill missing cells only when aligned between detected columns/rows; ranking later
  // rejects the empty slots. A clipped bottom row is never extrapolated.
  if (best.length>=4) {
    const scale=best.map(s=>s.scale).sort((a,b)=>a-b)[Math.floor(best.length/2)];
    const cluster=vals=>{
      const groups=[];
      for (const v of vals.sort((a,b)=>a-b)) {
        const row=groups.at(-1);
        if (row && v-row[0] < 13*scale) row.push(v); else groups.push([v]);
      }
      return groups.map(g=>Math.round(g.reduce((a,b)=>a+b,0)/g.length));
    };
    const xs=cluster(best.map(s=>s.x)), ys=cluster(best.map(s=>s.y));
    for (const x of xs) for (const y of ys) if (best.some(p=>Math.abs(p.y-y)<14*scale) && !best.some(p=>Math.hypot(p.x-x,p.y-y)<14*scale))
      best.push({x,y,scale,tier:0,badge:100});
  }
  return best.filter(s=>s.x>=16*s.scale && s.y>=16*s.scale &&
    s.x+84*s.scale<w && s.y+86*s.scale<h)
    .sort((a,b)=> Math.abs(a.y-b.y)<25*Math.min(a.scale,b.scale)?a.x-b.x:a.y-b.y).slice(0,36);
}

function rankIcon(source, slot, index, features, allIds) {
  const {width:w,height:h,data}=source;
  const pts=index.points, size=pts.length*3;
  const variants=[];
  for(const factor of [.94,1,1.06]) for(const dx of [-2,0,2]) for(const dy of [-2,0,2]){
    const s=slot.scale*factor;
    const rgb=[];
    for(const [x,y] of pts){
      const X=Math.round(slot.x+(x-26+dx)*s),Y=Math.round(slot.y+(y-27+dy)*s);
      if(X<0||Y<0||X>=w||Y>=h)return [];
      const p=(Y*w+X)*4;
      rgb.push(data[p],data[p+1],data[p+2]);
    }
    variants.push(rgb);
  }
  const scores=new Map();
  for(let n=0;n<index.ids.length;n++){
    const id=index.ids[n], localTier=Number(/^T([1-8])_/.exec(id)?.[1])||0;
    const family=itemFamily(id), exact=!slot.tier||slot.tier===localTier;
    const candidates=allIds.get(family)||[];
    if (!candidates.some(v=>!slot.tier||v.startsWith("T"+slot.tier+"_"))) continue;
    let best=scores.get(family)?.score??100;
    const penalty=exact?0:4;
    for(const rgb of variants){
      let sum=0, limit=(best-penalty)*size;
      for(let j=0;j<size;j+=3){
        const off=n*size+j;
        const r=rgb[j]-features[off], g=rgb[j+1]-features[off+1], b=rgb[j+2]-features[off+2];
        // Cap changed pixels (quantity bubble, trade marker or enchant glow).
        sum+=Math.min(126,Math.abs(r)+Math.abs(g)+Math.abs(b));
        if(sum>=limit)break;
      }
      if(sum<limit){best=sum/size+penalty;scores.set(family,{family,score:best,id});}
    }
  }
  const ranked=[...scores.values()].sort((a,b)=>a.score-b.score);
  if (!ranked.length||ranked[0].score>29) return [];
  const near=ranked.filter(x=>x.score<=Math.min(31,ranked[0].score+5)).slice(0,5);
  return near.flatMap(x=>(allIds.get(x.family)||[]).filter(id=>slot.tier
    ? id.startsWith("T"+slot.tier+"_") : id.replace(/@[1-4]$/,"")===x.id.replace(/@[1-4]$/,""))
    .map(id=>({id,score:x.score}))).slice(0,22);
}

function detectInventoryIcons(source,index,catalogIds){
  const features=readIconIndex(index), families=new Map();
  for(const id of catalogIds){
    const k=itemFamily(id);
    if(!families.has(k))families.set(k,[]);
    families.get(k).push(id);
  }
  return guessIconSlots(source,index).map(slot=>({...slot,candidates:rankIcon(source,slot,index,features,families)}));
}

if(typeof module!=="undefined"&&module.exports)module.exports={itemFamily,readIconIndex,guessIconSlots,rankIcon,detectInventoryIcons};
