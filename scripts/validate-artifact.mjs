import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workerPath = resolve(projectRoot, "dist/server/index.js");
const manifestPath = resolve(projectRoot, "dist/.openai/hosting.json");

const [source, manifest] = await Promise.all([
  readFile(workerPath, "utf8"),
  readFile(manifestPath, "utf8"),
]);
JSON.parse(manifest);

// A data URL forces ESM parsing even though the generated output has no package.json.
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const workerModule = await import(moduleUrl);
assert.equal(
  typeof workerModule.default?.fetch,
  "function",
  `${pathToFileURL(workerPath)} must export default.fetch`,
);
const response=await workerModule.default.fetch(new Request('https://artifact.invalid/mcp',{
  method:'POST',headers:{'oai-authenticated-user-id':'fixture'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'feishu_handling_instructions'}}),
}));
const result=(await response.json()).result;
assert.equal(result.isError,false);
assert.match(result.content[0].text,/单聊不需要 @/);

console.log("Artifact is valid ESM and exports default.fetch");
