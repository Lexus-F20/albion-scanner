import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as matcher from "../site/inventory-scan/icon-matcher.js";

const {appearance}=JSON.parse(readFileSync(new URL("../site/inventory-scan/icon-index.json",import.meta.url)));
const {detectFrameAppearance,resolveIconAppearance,itemFamily}=matcher;
const fixed=new Set(appearance.fixedQuality);
const slot={x:26,y:27,scale:1};
function card(q,e,mode="pips") {
  const img={width:128,height:128,data:new Uint8ClampedArray(128*128*4)};
  for(let i=0;i<img.data.length;i+=4) img.data.set([146,116,94,255],i);
  const draw=(pts,rgb)=>pts.forEach(([x,y],j)=>img.data.set(rgb.slice(j*3,j*3+3),(y*128+x)*4));
  appearance.points.forEach((g,i)=>draw(g,appearance.quality[q-1][i]));
  if(mode==="pips") appearance.pipPoints.forEach((g,i)=>draw(g,appearance.pips[e][i]));
  if(mode==="glow" && e>0) appearance.glowPoints.forEach(g=>draw(g,g.flatMap(()=>appearance.glow[e-1])));
  return img;
}
test("a frame determines five gear qualities independently of its enchantment pips",()=>{
  for(let q=1;q<=5;q++) for(let e=0;e<=4;e++) {
    assert.deepEqual(detectFrameAppearance(card(q,e),slot,appearance),{quality:q,enchantment:e}, `quality ${q}, enchantment ${e}`);
  }
});
test("occluded pips stay blank unless the same enchantment glow spans three or more edges",()=>{
  for(let e=1;e<=4;e++) assert.deepEqual(detectFrameAppearance(card(1,e,"glow"),slot,appearance),{quality:1,enchantment:e});
  assert.deepEqual(detectFrameAppearance(card(4,0,"unknown"),slot,appearance),{quality:4,enchantment:null});
  const cropped=card(2,2);
  assert.deepEqual(detectFrameAppearance({...cropped,width:80},slot,appearance),{quality:0,enchantment:null});
});
test("AOD data limits fixed-quality items even when a render has a higher frame",()=>{
  for(const id of ["T5_RUNE","T6_SKILLBOOK_NONTRADABLE","T4_WOOD_LEVEL1","T4_MEAL_SALAD","T4_PLANKS_LEVEL2"])
    assert(fixed.has(id),id);
  for(const id of ["T4_BAG","T4_MAIN_SWORD","T4_MOUNT_HORSE"])
    assert(!fixed.has(id),id);
  const input=[{id:"T4_PLANKS_LEVEL2@2",score:2}];
  const r=resolveIconAppearance(input,{quality:5,enchantment:2},fixed);
  assert.deepEqual(r,{quality:1,enchantment:2,candidates:[{...input[0],quality:1}]});
  const mixed=resolveIconAppearance([{id:"T4_BAG",score:1},{id:"T5_RUNE",score:3}],{quality:4,enchantment:null},fixed);
  assert.equal(mixed.quality,0);
  assert.equal(mixed.candidates[1].quality,1);
});
test("confidence narrows variants without promoting a weaker unrelated item",()=>{
  const uncertain=[{id:"T4_WOOD_LEVEL1@1",score:3},{id:"T4_WOOD_LEVEL2@2",score:3}];
  assert.equal(itemFamily("T4_WOOD"),itemFamily("T4_WOOD_LEVEL1@1"));
  assert.notEqual(itemFamily("T4_POTION_HEAL_LEVEL2"),itemFamily("T4_POTION_HEAL"));
  assert.deepEqual(resolveIconAppearance(uncertain,{quality:1,enchantment:2},fixed).candidates.map(r=>r.id),["T4_WOOD_LEVEL2@2"]);
  const mismatch=[{id:"T5_RUNE",score:3},{id:"T5_BAG@2",score:6}];
  const r=resolveIconAppearance(mismatch,{quality:2,enchantment:2},fixed);
  assert.equal(r.enchantment,null);
  assert.deepEqual(r.candidates.map(c=>c.id),mismatch.map(c=>c.id));
});
