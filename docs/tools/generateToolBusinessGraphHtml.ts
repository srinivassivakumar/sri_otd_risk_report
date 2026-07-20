import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type BusinessMetadata = {
	 domain: string;
	 businessQuestion: string;
	 users: string[];
	 decision: string;
	 meaning: string;
	 limitations: string[];
	 tuning: string[];
};
type Metadata = Record<string, BusinessMetadata>;
type CatalogTool = {
	id: string;
	file: string;
	line: number;
	description: string;
	inputs: Array<{ name: string; type: string; required: boolean }>;
	outputs: Array<{ name: string; type: string; required: boolean }>;
	tables: string[];
	queries: string[];
	edgeCases: string[];
	tests: string[];
	business: BusinessMetadata | null;
	metadataStatus: string;
};
type CatalogManifest = {
	generatedAt: string;
	tools: CatalogTool[];
	edges: Array<{ source: string; target: string; kind: string }>;
	missingBusinessMetadata: string[];
	toolIds: string[];
};

const root = process.cwd();
const toolsDir = path.join(root, "tools");
const metadataPath = path.join(root, "docs", "tools", "metadata.json");
const manifestPath = path.join(root, "docs", "tool-business-graph.json");
const outputPath = path.join(root, "docs", "tool-business-graph.html");
const harmonyCss = `
:root{--bg:#f5f2ea;--panel:rgba(255,250,242,.9);--ink:#15202b;--muted:#5d6a74;--line:#d6cfc2;--accent:#b55233;--accent-soft:#f4d6c8;--node:#fffdf8;--shadow:0 18px 40px rgba(21,32,43,.08);--ui:"Avenir Next","Segoe UI",sans-serif;--mono:"SFMono-Regular",Consolas,"Liberation Mono",Menlo,monospace}
body{background:radial-gradient(circle at top left,rgba(181,82,51,.14),transparent 30%),radial-gradient(circle at bottom right,rgba(53,92,125,.12),transparent 28%),var(--bg);color:var(--ink);font-family:var(--ui)}
header{background:transparent;color:var(--ink);padding:28px 32px 12px}header p{color:var(--muted)}
.layout{margin:0 20px 20px;background:var(--panel);border-radius:24px;box-shadow:var(--shadow);overflow:hidden;min-height:calc(100vh - 150px)}
.sidebar{background:rgba(255,255,255,.46);border-left:1px solid var(--line)}.inspector{background:rgba(255,250,242,.62)}
input,select{border:1px solid var(--line);background:rgba(255,255,255,.8);color:var(--ink);font:inherit;border-radius:999px}.tool{border:1px solid var(--line);background:var(--node);border-radius:14px;box-shadow:0 8px 18px rgba(21,32,43,.05);margin:10px 0}.tool:hover,.tool.active{border-color:var(--accent);box-shadow:0 10px 22px rgba(181,82,51,.12)}.tool strong{font-family:var(--mono);font-size:.9rem}.tool small{color:var(--muted)}
.badge{background:var(--accent-soft);color:#7d2f1a;border-radius:999px}.section{border-top:1px solid var(--line)}.section h3{color:var(--muted)}.mono{background:rgba(255,255,255,.72);border:1px solid var(--line);border-radius:14px;font-family:var(--mono)}table{background:rgba(255,255,255,.72);border-radius:14px;overflow:hidden}th,td{border-color:rgba(214,207,194,.75)}th{background:rgba(255,255,255,.92);color:var(--muted)}code{font-family:var(--mono);color:#18344c}.node{border:1px solid var(--line);background:var(--node);border-radius:14px;box-shadow:0 8px 18px rgba(21,32,43,.05)}.node strong{font-family:var(--mono);color:var(--ink)}.node small{color:var(--muted)}
@media(max-width:900px){header{padding:20px}.layout{margin:0 12px 12px;border-radius:18px}}
`;

function lineOf(source: string, index: number): number {
	return source.slice(0, index).split("\n").length;
}

function extractToolBlock(source: string): string {
	const start = source.indexOf("defineTool({");
	if (start < 0) return "";
	let depth = 0;
	let quote = "";
	for (let i = source.indexOf("{", start); i < source.length; i += 1) {
		const char = source[i];
		if (quote) {
			if (char === quote && source[i - 1] !== "\\") quote = "";
			continue;
		}
		if (char === '"' || char === "'" || char === "`") {
			quote = char;
			continue;
		}
		if (char === "{") depth += 1;
		if (char === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(source.indexOf("{", start), i + 1);
		}
	}
	return source.slice(source.indexOf("{", start));
}

function extractString(block: string, key: string): string {
	const match = block.match(new RegExp(`${key}\\s*:\\s*["']([^"']*)["']`));
	return match?.[1] ?? "";
}

function extractSchemaFields(block: string, key: string): Array<{ name: string; type: string; required: boolean }> {
	const start = block.indexOf(`${key}:`);
	if (start < 0) return [];
	const section = block.slice(start, block.indexOf("async run", start));
	const fields: Array<{ name: string; type: string; required: boolean }> = [];
	for (const match of section.matchAll(/\n\s{3,}(\w+)\s*:\s*v\.([\w.]+)/g)) {
		const name = match[1];
		const type = match[2] ?? "unknown";
		if (!name || ["object", "array", "nullable"].includes(name)) continue;
		fields.push({ name, type, required: !type.startsWith("optional") });
	}
	return fields;
}

function extractQueries(source: string): string[] {
	const queries: string[] = [];
	for (const match of source.matchAll(/(?:db|sql|client)\s*`([\s\S]*?)`/g)) {
		const sql = (match[1] ?? "").replace(/\$\{[\s\S]*?\}/g, "?").replace(/\s+/g, " ").trim();
		if (sql && /\b(select|insert|update|delete)\b/i.test(sql)) queries.push(sql);
	}
	return [...new Set(queries)];
}

function extractTables(source: string, validTables: Set<string>): string[] {
	const names = new Set<string>();
	for (const match of source.matchAll(/\b(?:from|join|update|into|delete from)\s+(?:public\.)?([a-z_]+)/gi)) {
		const table = match[1];
		if (table && validTables.has(table)) names.add(table);
	}
	return [...names].sort();
}

function extractEdgeCases(source: string): string[] {
	const cases: string[] = [];
	for (const match of source.matchAll(/if\s*\(([^\n{}]{1,180})\)\s*\{[\s\S]{0,260}?return\s+\{?([^\n]{0,180})/g)) {
		const condition = match[1] ?? "condition";
		const behavior = match[2] ?? "returns";
		cases.push(`${condition.trim()} -> ${behavior.trim()}`);
	}
	for (const match of source.matchAll(/throw new Error\(["']([^"']+)/g)) cases.push(`invalid input -> throws ${match[1]}`);
	return [...new Set(cases)].slice(0, 12);
}

async function main(): Promise<void> {
	const metadata = JSON.parse(await readFile(metadataPath, "utf8")) as Metadata;
	const files = (await readdir(toolsDir)).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
	const tableFiles = await readdir(path.join(root, "docs", "tables"));
	const validTables = new Set(tableFiles.filter((file) => file.startsWith("public.")).map((file) => file.replace(/^public\./, "").replace(/\.md$/, "")));
	const tools: CatalogTool[] = [];
	for (const file of files) {
		const source = await readFile(path.join(toolsDir, file), "utf8");
		if (!source.includes("defineTool({")) continue;
		const block = extractToolBlock(source);
		const name = extractString(block, "name");
		if (!name) continue;
		const business = metadata[name];
		const tests = (await readdir(toolsDir)).filter((candidate) => candidate === file.replace(".ts", ".test.ts"));
		tools.push({
			id: name,
			file: `tools/${file}`,
			line: lineOf(source, source.indexOf("defineTool({")),
			description: extractString(block, "description"),
			inputs: extractSchemaFields(block, "input"),
			outputs: extractSchemaFields(block, "output"),
			tables: extractTables(source, validTables),
			queries: extractQueries(source),
			edgeCases: extractEdgeCases(source),
			tests: tests.map((test) => `tools/${test}`),
			business: business ?? null,
			metadataStatus: business ? "complete" : "missing business metadata",
		});
	}

	const toolIds = new Set(tools.map((tool) => tool.id));
	const edges = tools.flatMap((tool) => {
		const source = tools.find((candidate) => candidate.id === tool.id);
		if (!source) return [];
		return tools.filter((candidate) => candidate.id !== tool.id && source.description.includes(candidate.id)).map((candidate) => ({ source: tool.id, target: candidate.id, kind: "tool-dependency" }));
	}).concat(tools.flatMap((tool) => tool.tables.map((table: string) => ({ source: tool.id, target: table, kind: "table-lineage" }))));
	const manifest = { generatedAt: new Date().toISOString(), tools, edges, missingBusinessMetadata: tools.filter((tool) => !tool.business).map((tool) => tool.id), toolIds: [...toolIds] };
	await mkdir(path.dirname(manifestPath), { recursive: true });
	await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
	await writeFile(outputPath, buildHtml(manifest).replace("</head>", `<style>${harmonyCss}</style></head>`), "utf8");
	console.log(`Generated ${path.relative(root, manifestPath)} and ${path.relative(root, outputPath)}`);
}

function buildHtml(manifest: CatalogManifest): string {
	const data = JSON.stringify(manifest).replaceAll("</", "<\\/");
	const script = [
		"const M=MANIFEST;",
		"const list=document.querySelector('#list'),search=document.querySelector('#search'),domain=document.querySelector('#domain');",
		"const esc=s=>String(s??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));",
		"const arr=a=>a?.length?'<ul>'+a.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p>None documented.</p>';",
		"const tableLinks=a=>a?.length?'<ul>'+a.map(x=>'<li><a href=\"db-business-graph.html#table=public.'+encodeURIComponent(x)+'\">'+esc(x)+'</a></li>').join('')+'</ul>':'<p>None detected.</p>';",
		"const rows=a=>a?.length?'<div class=mono>'+a.map(x=>esc(x)).join('\\n')+'</div>':'<p>None detected.</p>';",
		"const fieldTable=a=>a?.length?'<table><thead><tr><th>Field</th><th>Type</th><th>Required</th></tr></thead><tbody>'+a.map(x=>'<tr><td><b>'+esc(x.name)+'</b></td><td><code>'+esc(x.type)+'</code></td><td>'+((x.required)?'Yes':'No')+'</td></tr>').join('')+'</tbody></table>':'<p>None detected.</p>';",
		"[...new Set(M.tools.map(t=>t.business?.domain).filter(Boolean))].sort().forEach(d=>domain.insertAdjacentHTML('beforeend','<option>'+esc(d)+'</option>'));",
		"function show(id){const t=M.tools.find(x=>x.id===id);if(!t)return;document.querySelectorAll('.tool').forEach(e=>e.classList.toggle('active',e.dataset.id===id));const b=t.business;inspector.innerHTML='<h2>'+esc(t.id)+'</h2><p>'+esc(t.description)+'</p><span class=badge>'+esc(t.metadataStatus)+'</span><div class=section><h3>Business context</h3><p><b>Question:</b> '+esc(b?.businessQuestion||'Not documented')+'</p><p><b>Decision:</b> '+esc(b?.decision||'Not documented')+'</p><p><b>Meaning:</b> '+esc(b?.meaning||'Not documented')+'</p><p><b>Users:</b> '+esc(b?.users?.join(', ')||'Not documented')+'</p></div><div class=section><h3>Inputs</h3>'+fieldTable(t.inputs)+'</div><div class=section><h3>Outputs</h3>'+fieldTable(t.outputs)+'</div><div class=section><h3>Tables used</h3>'+tableLinks(t.tables)+'</div><div class=section><h3>Queries</h3>'+rows(t.queries)+'</div><div class=section><h3>Detected edge cases</h3>'+arr(t.edgeCases)+'</div><div class=section><h3>Limitations</h3>'+arr(b?.limitations)+'</div><div class=section><h3>Tuning questions</h3>'+arr(b?.tuning)+'</div><div class=section><h3>Tests and source</h3><p><a href=../'+esc(t.file)+'#L'+t.line+'>'+esc(t.file)+':'+t.line+'</a></p>'+arr(t.tests)+'</div>'}",
		"function render(){const q=search.value.toLowerCase(),d=domain.value,ts=M.tools.filter(t=>(!q||(t.id+' '+t.description+' '+t.tables.join(' ')).toLowerCase().includes(q))&&(!d||t.business?.domain===d));list.innerHTML=ts.length?ts.map(t=>'<button class=tool data-id='+esc(t.id)+'><strong>'+esc(t.id)+'</strong><small>'+esc(t.business?.domain||'Uncategorized')+'</small><span class=badge>'+esc(t.metadataStatus)+'</span></button>').join(''):'<div class=empty>No matching tools.</div>';document.querySelectorAll('[data-id]').forEach(e=>e.onclick=()=>show(e.dataset.id))}",
		"search.oninput=render;domain.onchange=render;render();",
	].join("\n").replace("MANIFEST", data);
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tool Business Graph</title><style>*{box-sizing:border-box}body{margin:0;font:14px system-ui,sans-serif;color:#17202a;background:#f5f7f9}header{padding:24px 28px;background:#102a43;color:#fff}h1,h2,h3,p{margin:0}header p{margin-top:6px;color:#c8d6e5}.layout{display:grid;grid-template-columns:minmax(560px,1.6fr) minmax(280px,360px);min-height:calc(100vh - 108px)}.sidebar{grid-column:2;grid-row:1;padding:20px;border-left:1px solid #d9e2ec;overflow:auto}.inspector{grid-column:1;grid-row:1;padding:28px;background:#fff;overflow:auto}input,select{width:100%;padding:10px;border:1px solid #bcccdc;border-radius:4px;background:#fff}.filters{display:grid;grid-template-columns:1fr;gap:10px;margin-bottom:16px}.tool{width:100%;text-align:left;border:1px solid #d9e2ec;background:#fff;padding:14px;margin:8px 0;border-radius:6px;cursor:pointer}.tool:hover,.tool.active{border-color:#2680c2;box-shadow:0 2px 8px #102a4318}.tool strong{display:block;color:#102a43}.tool small{display:block;color:#627d98;margin-top:4px}.badge{display:inline-block;padding:3px 7px;border-radius:10px;font-size:11px;background:#e3f2fd;color:#075985;margin:8px 4px 0 0}.section{border-top:1px solid #d9e2ec;padding:18px 0}.section h3{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#627d98;margin-bottom:9px}.section p{line-height:1.5;margin:6px 0}.section ul{margin:6px 0;padding-left:20px;line-height:1.55}.mono{font:12px ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;background:#f5f7f9;padding:12px;border:1px solid #d9e2ec;border-radius:4px}table{width:100%;border-collapse:collapse;background:#fff}th,td{text-align:left;padding:9px 10px;border:1px solid #d9e2ec;vertical-align:top}th{background:#f5f7f9;color:#486581;font-size:12px;text-transform:uppercase}code{font:12px ui-monospace,monospace}.empty{color:#627d98;padding:30px;text-align:center}@media(max-width:900px){.layout{display:flex;flex-direction:column}.inspector{order:1;border-bottom:1px solid #d9e2ec}.sidebar{order:2;max-height:55vh;border-left:0}}</style></head><body><header><h1>Tool Business Graph</h1><p>Source-derived tool contracts, data lineage, behavior, and authored business context</p></header><main class=layout><section class=sidebar><div class=filters><input id=search placeholder="Search tools, tables, or domains"><select id=domain><option value="">All domains</option></select></div><div id=list></div></section><section id=inspector class=inspector><div class=empty>Select a tool to inspect its contract and business context.</div></section></main><script>${script}</script></body></html>`;
}

await main();
