import { getQuickJS, shouldInterruptAfterDeadline } from "../node_modules/.study-js/node_modules/quickjs-emscripten/dist/index.mjs";
import { isDeepStrictEqual } from "node:util";

const engine = await getQuickJS();

// The guest has no host bindings, network, filesystem, secrets or test answers.
export function verify(source, tasks) {
  const code = source.trim().replace(/^\x60{3}(?:js|javascript)?\s*/i,"").replace(/\x60{3}$/,"").replace(/^export\s+/gm,"");
  const failures = [];
  for (const task of tasks) {
    const ctx = engine.newContext();
    ctx.runtime.setMemoryLimit(16*1024*1024);
    ctx.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now()+750));
    const evaluate = expression => {
      const result=ctx.evalCode(expression);
      if (result.error) { result.error.dispose(); throw new Error("guest"); }
      try { return ctx.getString(result.value); } finally { result.value.dispose(); }
    };
    try {
      evaluate('"use strict"; const structuredClone=x=>JSON.parse(JSON.stringify(x));\n'+code+'\n; "ready"');
      for (const [i,fixture] of task.cases.entries()) {
        const args = JSON.stringify(fixture.args);
        const identity = task.name === "upsertPricingProfile" ?
          "v!==a[0] && v.activePricing===a[0].activePricing && v.pricingProfiles!==a[0].pricingProfiles && v.pricingProfiles.at(-1)!==a[1] && v.pricingProfiles.at(-1).rates!==a[1].rates && a[0].pricingProfiles.filter(x=>x.id!==a[1].id||x.provider!==a[1].provider).every((x,j)=>x===v.pricingProfiles[j])" : "true";
        try {
          if (fixture.throws) {
            const error=evaluate('(()=>{try{'+task.name+'(...'+args+');return ""}catch(e){return e instanceof Error?e.message:""}})()');
            if (error!==fixture.throws) failures.push(task.name+"#"+i);
            continue;
          }
          const answer=JSON.parse(evaluate('(()=>{const a='+args+';const v='+task.name+'(...a);return JSON.stringify([a,v,'+identity+'])})()'));
          if (!isDeepStrictEqual(answer,JSON.parse(JSON.stringify([fixture.args,fixture.expected,true])))) failures.push(task.name+"#"+i);
        } catch { failures.push(task.name+"#"+i); }
      }
    } catch { failures.push(...task.cases.map((_,i)=>task.name+"#"+i)); }
    finally { ctx.dispose(); }
  }
  return failures;
}
