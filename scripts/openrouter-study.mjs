import fs from "node:fs";
import { parseArgs } from "node:util";
import { performance } from "node:perf_hooks";
import { listModels, complete } from "../dist/openrouter.js";
import { task, classify } from "../dist/attribution.js";

const { values } = parseArgs({options:{
  models:{type:"boolean"}, run:{type:"boolean"}, output:{type:"string"},
  pairs:{type:"string",default:"3"}, budget:{type:"string",default:"2"},
  model:{type:"string",multiple:true}
}});
const pilot = new Map([
  ["qwen/qwen4-35b-a3b","darkbloom"],
  ["deepseek/deepseek-v4.1-flash","wafer"],
  ["anthropic/claude-haiku-5.5","anthropic"],
  ["moonshotai/kimi-k2.7-code","coreweave"]
]);

const routes = new Map([...pilot,
  ["openai/gpt-6.3-astra","openai"],
  ["openai/gpt-6.2-sol","openai"],
  ["openai/gpt-6.1-terra","openai"],
  ["openai/gpt-5.5","openai"],
  ["anthropic/claude-sonnet-5.5","anthropic"],
  ["anthropic/claude-opus-5.5","anthropic"],
  ["google/gemini-4-hydrogen","google-ai-studio"],
  ["google/gemini-4-neon","google-ai-studio"],
  ["x-ai/grok-4.7","xai"],
  ["x-ai/grok-4.6","xai"],
  ["moonshotai/kimi-k3","wafer"],
  ["deepseek/deepseek-v4-pro","baidu"],
  ["qwen/qwen4-max","alibaba"],
  ["minimax/minimax-m4","minimax"]
]);

async function main() {
  if (values.models) {
    console.log(JSON.stringify(await listModels(), null, 2));
    return;
  }
  const pairs = Number(values.pairs);
  const budget = Number(values.budget);
  const models = values.model ?? [...pilot.keys()];
  if (!values.run || !values.output || !Number.isInteger(pairs) || pairs < 1 || pairs > 18 ||
    !(budget >= 0.054 && budget <= 2) || models.some(m => !routes.has(m)) || new Set(models).size !== models.length) {
    throw new Error("Use --models or --run --output NEW_FILE [--pairs 1..18] [--budget 0.054..2] [--model PILOT_ID]");
  }
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("Missing OPENROUTER_API_KEY");
  const catalog = await listModels();
  const fd = fs.openSync(values.output,"wx",0o600);
  const log = event => {
    fs.writeFileSync(fd,JSON.stringify(event)+"\n");
    fs.fsyncSync(fd);
  };
  let spent = 0;
  let failed = false;
  try {
    log({type:"plan",version:2,started:new Date().toISOString(),models,pairs,budget,syntheticTriggers:true});
    for (const model of models) {
      const route = routes.get(model);
      const rate = catalog.find(item => item.id === model);
      if (!rate || rate.inputUsdPerMillion > 8 || rate.outputUsdPerMillion > 40) {
        log({type:"skipped",model,reason:"catalog-or-price"}); failed = true; continue;
      }
      for (let index=0;index<pairs;index++) {
        const results = {};
        const order = index%2 ? ["optimized","observe"] : ["observe","optimized"];
        for (const mode of order) {
          // Rotate labels and triggers, including ambiguous observations in each block.
          const scenario = [0,4,14,3,1,17,2,5,12,7,9,16,6,10,13,8,11,15][index];
          const t = task(scenario,mode);
          // Fixed short tickets, no plugins or tools. Reserve a conservative
          // 4096 input tokens and 512 output tokens at the route price caps.
          if (Buffer.byteLength(t.prompt)>1024 || spent + 0.054 > budget) {
            log({type:"stop",reason:"budget-reserve",spent}); process.exitCode=1; return;
          }
          const started = performance.now();
          let result;
          log({type:"request",model,index,mode,route});
          try {
            result = await complete({key,model,prompt:t.prompt,maxTokens:512,provider:route,
              maxInputUsdPerMillion:8,maxOutputUsdPerMillion:40});
          } catch (error) {
            const httpStatus = /^OpenRouter returned HTTP (\d{3})\.$/.exec(error.message)?.[1];
            log({type:"stop",reason:"unverified-response",model,index,mode,httpStatus,verifiedSpend:spent});
            throw error;
          }
          const latencyMs = Math.round(performance.now()-started);
          const {answer,...usage} = result;
          spent += usage.cost;
          const correct = answer.trim() === t.expected;
          const {trigger,sinceTickMs,sinceMessageMs} = t;
          const prediction = classify(sinceTickMs+latencyMs,sinceMessageMs+latencyMs);
          log({type:"response",index,scenario,mode,...usage,correct,latencyMs,trigger,sinceTickMs,sinceMessageMs,
            atDispatch:classify(sinceTickMs,sinceMessageMs),atCompletion:prediction});
          results[mode]={...usage,correct};
          if (spent > budget) throw new Error("Budget exceeded");
        }
        const {observe:a,optimized:b} = results;
        const matched = a.correct && b.correct && a.provider === b.provider && a.model === b.model;
        log({type:"pair",model,index,matched,...(matched ? {tokensDelta:a.total-b.total,usdDelta:a.cost-b.cost} : {})});
        if (!matched) failed=true;
      }
    }
    log({type:"end",verifiedSpend:spent,finished:new Date().toISOString()});
    console.log(JSON.stringify({verifiedSpend:spent,failed}));
    if (failed) process.exitCode=1;
  } finally { fs.closeSync(fd); }
}

main().catch(error => {
  console.error("Study stopped.", String(error.message).match(/^(?:OpenRouter|Use --models|Missing OPENROUTER|Budget exceeded)[A-Za-z0-9 ._:/()[\],-]{0,160}$/)?.[0] ?? "Check configuration and the last local event.");
  process.exitCode=1;
});
