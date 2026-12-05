"use strict";

// Offline reference matching. The source image and its derived features never leave the device.
function itemFamily(id) {
  const stem = id.replace(/^T[1-8]_/, "").replace(/@[1-4]$/, "");
  // Refined and raw resources encode enchantment in both _LEVELn and @n.
  // Similar suffixes on potions, trophies and recipes are unrelated tiers.
  return stem.replace(/^(WOOD|ORE|HIDE|FIBER|ROCK|PLANKS|METALBAR|LEATHER|CLOTH|STONEBLOCK)_LEVEL[1-4]$/, "$1");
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
    ? id.startsWith("T"+slot.tier+"_") : (id.match(/^T[1-8]_/)?.[0] || "")===(x.id.match(/^T[1-8]_/)?.[0] || ""))
    .map(id=>({id,score:x.score}))).slice(0,22);
}

function appearanceSample(source, slot, groups, fit) {
  const {width:w, height:h, data} = source, scale = slot.scale * fit.scale;
  return groups.map(points => {
    const values = [];
    for (const [x,y] of points) {
      const px = Math.round(slot.x + (x-26+fit.dx)*scale);
      const py = Math.round(slot.y + (y-27+fit.dy)*scale);
      if (px<0 || py<0 || px>=w || py>=h) return null;
      const pos = (py*w + px)*4;
      if (data[pos+3]<225) return null;
      values.push(data[pos],data[pos+1],data[pos+2]);
    }
    return values;
  });
}
function distance(observed, expected, cap=255) {
  return observed ? observed.reduce((n, val, i) => n + Math.min(cap, Math.abs(val-expected[i])), 0)/observed.length : Infinity;
}
function median(numbers) {
  const v=numbers.slice().sort((a,b)=>a-b);
  return (v[Math.floor((v.length-1)/2)]+v[Math.ceil((v.length-1)/2)])/2;
}
function saturatedHue(r,g,b) {
  const high=Math.max(r,g,b), low=Math.min(r,g,b), diff=high-low;
  if (diff<35 || high<104) return null;
  const h=high===r ? (g-b)/diff : high===g ? 2+(b-r)/diff : 4+(r-g)/diff;
  return (h*60+360)%360;
}
function glowEvidence(source,slot,appearance,fits) {
  if(!appearance.glow?.length) return null;
  const hues=appearance.glow.map(rgb=>saturatedHue(...rgb));
  const evidence=hues.map(()=>0);
  for(const {fit} of fits) {
    const edges=appearanceSample(source,slot,appearance.glowPoints,fit).map(group=>{
      if(!group) return [];
      const samples=[];
      for(let j=0;j<group.length;j+=3) samples.push(saturatedHue(group[j],group[j+1],group[j+2]));
      return samples;
    });
    hues.forEach((want,i)=>{
      const matches=edges.filter(samples=>samples.length && samples.filter(h=>{
        if(h===null) return false;
        const d=Math.abs(h-want);
        return Math.min(d,360-d)<20;
      }).length/samples.length>=.65).length;
      evidence[i]=Math.max(evidence[i],matches);
    });
  }
  const eligible=evidence.flatMap((n,i)=>n>=3?[i+1]:[]);
  return eligible.length===1 ? eligible[0] : null;
}
function detectFrameAppearance(source, slot, appearance) {
  if (!appearance || slot.scale < .60) return {quality:0, enchantment:null};
  // Position may come from the tier badge or aligned neighbours. Normalise
  // frame position, but only accept agreement across different border areas.
  const fits = [], perQuality = [];
  for (const scale of [.96,.98,1,1.02,1.04]) for (const dx of [-3,-2,-1,0,1,2,3]) for (const dy of [-3,-2,-1,0,1,2,3]) {
    const fit={scale,dx,dy};
    const observed=appearanceSample(source,slot,appearance.points,fit);
    const scores=appearance.quality.map(frame=>{
      const errors=observed.map((rgb,j)=>distance(rgb,frame[j],102)).sort((a,b)=>a-b);
      return (errors[0]+errors[1]+errors[2])/3;
    });
    fits.push({fit,scores});
    scores.forEach((v,i)=>{perQuality[i]=Math.min(v,perQuality[i] ?? Infinity);});
  }
  const comparisons=perQuality.map((score,i)=>({quality:i+1,score})).sort((a,b)=>a.score-b.score);
  const best=comparisons[0], separation=comparisons[1].score-best.score;
  if (best.score>26 || separation<5) return {quality:0,enchantment:null};
  // Use only alignments independently consistent with the border; otherwise
  // a one-pixel shift can transform a highlight or empty pip into a fake glow.
  const suitable=fits.filter(({scores})=>scores[best.quality-1]<=best.score+4);
  const eScores=appearance.pips.map(()=>Infinity);
  for (const {fit} of suitable) {
    const seen=appearanceSample(source,slot,appearance.pipPoints,fit);
    appearance.pips.forEach((pips,e)=>{
      const errors=seen.map((rgb,i)=>distance(rgb,pips[i]));
      if (Math.max(...errors)>44) return;
      const score=(median(errors)*2+Math.max(...errors))/3;
      eScores[e]=Math.min(eScores[e],score);
    });
  }
  const enchants=eScores.map((score,id)=>({score,id})).sort((a,b)=>a.score-b.score);
  const e=enchants[0];
  const fromPips=e.score<=23 && enchants[1].score-e.score>=9 ? e.id:null;
  const fromGlow=glowEvidence(source,slot,appearance,suitable);
  // A positive multi-edge glow can cover pips on enchanted resource artwork.
  // Conflicting cues never turn into a selected variant.
  const enchantment=fromPips!==null && fromGlow!==null && fromPips!==fromGlow ? null : fromPips??fromGlow;
  return {quality:best.quality,enchantment};
}
const enchantOf = id => Number(/@([1-4])$/.exec(id)?.[1]) || 0;

function resolveIconAppearance(candidates,observed,fixed) {
  let {quality,enchantment}=observed;
  if(enchantment!==null && candidates.length) {
    const topFamily=itemFamily(candidates[0].id);
    const verified=candidates.filter(({id})=>enchantOf(id)===enchantment);
    // Don't promote a weak visual match from another family merely because
    // the catalog has an enchantment with this number for that family.
    if(verified.some(({id})=>itemFamily(id)===topFamily)) candidates=verified;
    else enchantment=null;
  }
  candidates=candidates.map(row=>fixed.has(row.id.split("@")[0]) ? {...row,quality:1}:row);
  const knownFixed=candidates.filter(c=>c.quality===1).length;
  if(knownFixed>0) quality=knownFixed===candidates.length ? 1:0;
  return {quality,enchantment,candidates};
}
function detectInventoryIcons(source,index,catalogIds){
  const features=readIconIndex(index), families=new Map();
  for(const id of catalogIds){
    const k=itemFamily(id);
    if(!families.has(k))families.set(k,[]);
    families.get(k).push(id);
  }
  const fixed=new Set(index.appearance?.fixedQuality);
  return guessIconSlots(source,index).map(slot=>{
    const candidates=rankIcon(source,slot,index,features,families);
    const observed=candidates.length ? detectFrameAppearance(source,slot,index.appearance) : {quality:0,enchantment:null};
    return {...slot,...resolveIconAppearance(candidates,observed,fixed)};
  });
}

if(typeof module!=="undefined"&&module.exports)module.exports={itemFamily,readIconIndex,guessIconSlots,rankIcon,detectFrameAppearance,resolveIconAppearance,detectInventoryIcons};
