import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as matcher from "../site/inventory-scan/icon-matcher.js";
const index=JSON.parse(readFileSync(new URL("../site/inventory-scan/icon-index.json",import.meta.url)));
const { itemFamily, readIconIndex, detectInventoryIcons, rankIcon }=matcher;
const features=readIconIndex(index);
function canvas(width,height,level=255) {
  return {width,height,data:new Uint8ClampedArray(width*height*4).fill(level)};
}
function tile(id) {
  const img=canvas(128,128);
  const from=index.ids.indexOf(id)*index.points.length*3;
  assert.ok(from>=0);
  for(const [j,[x,y]] of index.points.entries()){
    const k=(y*img.width+x)*4;
    img.data.set(features.slice(from+j*3,from+j*3+3),k);
  }
  return img;
}
test("offline index has distinct families, is complete in shape, and does not include screenshot metadata",()=>{
  assert.equal(new Set(index.ids).size,index.ids.length);
  assert.ok(index.ids.length>=850);
  assert.ok(new Set(index.ids.map(itemFamily)).size>=750);
  assert.ok(index.ids.includes("T6_SKILLBOOK_NONTRADABLE"));
  assert.ok(!JSON.stringify(Object.keys(index)).includes("screenshot"));
  assert.equal(features.length,index.points.length*3*index.ids.length);
});
test("icon matcher keeps an exact rune match separate from other tiers",()=>{
  const families=new Map([["RUNE",["T4_RUNE","T5_RUNE","T6_RUNE"]],["SOUL",["T5_SOUL"]]]);
  const r=rankIcon(tile("T5_RUNE"),{x:26,y:27,scale:1,tier:5},index,features,families);
  assert.deepEqual(r.map(x=>x.id),["T5_RUNE"]);
  assert.equal(r[0].score,0);
});
test("gear enchantment that cannot be distinguished remains a multiple-choice result",()=>{
  const families=new Map([["BAG",["T5_BAG","T5_BAG@1","T5_BAG@2"]]]);
  const r=rankIcon(tile("T5_BAG"),{x:26,y:27,scale:1,tier:5},index,features,families);
  assert.deepEqual(r.map(x=>x.id),["T5_BAG","T5_BAG@1","T5_BAG@2"]);
});
test("blank photos do not produce a grid or a match",()=>{
  assert.deepEqual(detectInventoryIcons(canvas(450,280,231),index,index.ids),[]);
});
