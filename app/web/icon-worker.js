"use strict";
importScripts("./icon-matcher.js");
self.onmessage = async ({data}) => {
  try {
    const res=await fetch("./icon-index.json");
    if(!res.ok) throw Error("Icon index unavailable");
    const index=await res.json();
    self.postMessage({results:detectInventoryIcons(data.image,index,data.ids),templates:index.ids.length});
  } catch { self.postMessage({error:true}); }
};
