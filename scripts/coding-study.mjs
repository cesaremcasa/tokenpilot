import fs from "node:fs";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { complete } from "../dist/openrouter.js";
import { tasks } from "./coding-tasks.mjs";
import { verify } from "./coding-check.mjs";

const routes = new Map([
  ["anthropic/claude-sonnet-5.5","anthropic"],
  ["anthropic/claude-haiku-5.5","anthropic"],
  ["deepseek/deepseek-v4.1-flash","wafer"],
  ["qwen/qwen4-35b-a3b","darkbloom"]
]);
const strategies=["context","instructions","batch","tools","reasoning"];
const [model,file,roundString,phase]=process.argv.slice(2);
const round=Number(roundString);
const key=process.env.OPENROUTER_API_KEY;
const provider=routes.get(model);
const calibrated=phase==="calibrated";
if (phase && (!calibrated || !["wafer","darkbloom"].includes(provider))) throw new Error("Invalid calibration route");
if (!provider || !file || ![1,2].includes(round) || !key) throw new Error("Supply a study model, new file, round 1 or 2 and credentials");
const sha=x=>createHash("sha256").update(x).digest("hex");
const fd=fs.openSync(file,"wx",0o600);
const record=value=>{ fs.writeFileSync(fd,JSON.stringify(value)+"\n"); fs.fsyncSync(fd); };
let spent=0;
async function arm(strategy,candidate) {
  const result={checks:tasks.reduce((n,t)=>n+t.cases.length,0),passed:0,tools:0,calls:[],failures:[]};
  const groups=strategy==="batch"&&!candidate?tasks.map(t=>[t]):[tasks];
  for (const group of groups) {
    const spec=group.map(t=>t.signature+"\n"+(candidate&&strategy==="instructions"?t.compact:t.spec)).join("\n");
    let context="";
    if (strategy==="context" || strategy==="tools") {
      const read=()=>{result.tools++;return fs.readFileSync(new URL("../src/types.ts",import.meta.url),"utf8");};
      if (strategy==="context") {
        const all=read();
        context=candidate?all.slice(0,all.indexOf("export interface RunRecord")):all;
      } else {
        const files=candidate?[read()]:group.map(()=>read());
        context=files.map(x=>x.slice(0,1800)).join("\n");
      }
    }
    const prompt="Reimplement these TokenPilot functions in plain JavaScript. Return only runnable named function declarations and any helpers. No imports, TS, exports or markdown. Only standard builtins and structuredClone are available. Each response must stand alone.\n"+spec+(context?"\nReference types (not executable):\n"+context:"");
    const effort=calibrated ? (strategy==="reasoning" && !candidate?"low":"none") :
      strategy==="reasoning"?(candidate?"low":"medium"):undefined;
    if (Buffer.byteLength(prompt)>15000 || spent+0.06>1) throw new Error("budget guard");
    const start=performance.now();
    const meta={tasks:group.map(t=>t.name),promptSha256:sha(prompt),effort};
    try {
      const {answer,...usage}=await complete({model,provider,key,prompt,effort,maxTokens:3000,
        maxInputUsdPerMillion:2,maxOutputUsdPerMillion:10,
        onIncomplete:metrics=>{
          spent+=metrics.cost;
          result.calls.push({...meta,...metrics,incomplete:true,latencyMs:Math.round(performance.now()-start)});
        }});
      spent+=usage.cost;
      const latencyMs=Math.round(performance.now()-start);
      result.calls.push({...meta,...usage,latencyMs,answerSha256:sha(answer)});
      const failures=verify(answer,group);
      result.failures.push(...failures);
      result.passed+=group.reduce((n,t)=>n+t.cases.length,0)-failures.length;
    } catch(e) {
      result.error=/HTTP \d{3}/.exec(e.message)?.[0]??(e.message.startsWith("OpenRouter ")?e.message:"unverified");
      result.failedRequest=meta;
      break;
    }
  }
  return result;
}

for (const [i,strategy] of strategies.entries()) {
  const order=(round+i)%2?["baseline","candidate"]:["candidate","baseline"];
  const pair={strategy:calibrated?"calibrated-"+strategy:strategy,model,round,order,route:provider,started:new Date().toISOString()};
  for (const name of order) pair[name]=await arm(strategy,name==="candidate");
  record({...pair,finished:new Date().toISOString()});
  console.log(model,round,strategy,pair.baseline.passed,pair.candidate.passed,pair.baseline.error,pair.candidate.error);
}
fs.closeSync(fd);
