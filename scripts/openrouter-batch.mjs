// Paired replay of synthetic ticket queues. All three tickets are available at dispatch.
import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { complete } from "../dist/openrouter.js";
import { task } from "../dist/attribution.js";

const [model, file] = process.argv.slice(2);
const study = JSON.parse(fs.readFileSync(new URL("../docs/evidence/2026-12-12/matrix.json",import.meta.url)));
const run = study.find(r=>r.events[0].models[0]===model && r.events.at(-1).type==="end");
const key = process.env.OPENROUTER_API_KEY;
if (!run || !key || !file) throw new Error("Select one completed model, a new output file and supply credentials.");
const provider = run.events[1].route;
const fd = fs.openSync(file,"wx",0o600);
function log(event) {
  fs.writeFileSync(fd,JSON.stringify(event)+"\n");
  fs.fsyncSync(fd);
}
const orders = [[1,2,0],[0,2,1],[2,0,1],[1,0,2],[0,1,2],[2,1,0]];
let spent=0;
log({type:"plan",model,provider,orders,started:new Date().toISOString(),budget:0.5});
try {
  for (const [index,order] of orders.entries()) {
    const tickets=order.map(i=>task(i,"observe"));
    const batch = tickets[0].prompt.split("\n")[0].split(" Reply with")[0]+
      " Return three labels in ticket order, separated by commas, no explanation.\n"+
      tickets.map(t=>t.prompt.split("\n")[1]).join("\n");
    for (const mode of index%2 ? ["batch","single"] : ["single","batch"]) {
      const prompts=mode==="batch"?[batch]:tickets.map(t=>t.prompt);
      for (const [position,prompt] of prompts.entries()) {
        if (spent+0.054>0.5 || Buffer.byteLength(prompt)>1024) throw new Error("reserve");
        const expected=mode==="batch"?tickets.map(t=>t.expected):[tickets[position].expected];
        log({type:"request",index,mode,position});
        const start=performance.now();
        const {answer,...usage}=await complete({key,model,provider,prompt,maxTokens:512,
          maxInputUsdPerMillion:8,maxOutputUsdPerMillion:40});
        const actual=answer.trim().split(/\s*,\s*/);
        const correct=actual.length===expected.length && expected.every((label,i)=>label===actual[i]);
        spent+=usage.cost;
        log({type:"response",index,mode,position,...usage,correct,latencyMs:Math.round(performance.now()-start)});
      }
    }
  }
  log({type:"end",spent,finished:new Date().toISOString()});
} catch(error) {
  log({type:"stop",httpStatus:/HTTP (\d{3})/.exec(error.message)?.[1],verifiedSpend:spent});
  process.exitCode=1;
} finally { fs.closeSync(fd); }
