import { resolve } from "node:path";
import { OTD_OPENROUTER_MAX_TOKENS } from "../openRouter.js";

export interface OpenRouterModel {
	id: string;
	name: string;
	supportedParameters: string[];
	pricing: {
		prompt: string;
		completion: string;
	};
}

export interface OpenRouterAccountStatus {
	creditRemaining: number;
	dailyKeyLimitRemaining: number | null;
}

export function isAgentCompatibleModel(model: { supported_parameters?: string[] }): boolean {
	const parameters = new Set(model.supported_parameters ?? []);
	return parameters.has("tools") && parameters.has("response_format");
}

function readOption(args: string[], name: string, fallback: string): string {
	const index = args.indexOf(name);
	if (index === -1) return fallback;
	const value = args[index + 1];
	if (!value || value.startsWith("--")) throw new Error(`${name} requires a value.`);
	return value;
}

export function normalizeOpenRouterModel(modelId: string): string {
	return modelId.startsWith("openrouter/") ? modelId : `openrouter/${modelId}`;
}

export function formatAgentFailure(exitCode: number, output: string): string {
	const details = output.trim().slice(-4000);
	let summary = `OTD risk agent failed with exit code ${exitCode}.`;
	if (/temporarily rate-limited upstream/i.test(output)) {
		summary =
			"The selected free model is temporarily rate-limited by its upstream provider. Choose OpenRouter: Free Models Router, select another model, or retry later.";
	} else if (
		/requires more credits|insufficient openrouter balance|can only afford/i.test(output)
	) {
		summary =
			"The selected model cannot run with the currently available OpenRouter credits or daily key allowance.";
	} else if (/free-models-per-day/i.test(output)) {
		summary = "This key has exhausted its OpenRouter free-model request allowance for today.";
	}
	return `${summary}${details ? `\n\n${details}` : ""}`;
}

export function buildReportAgentCommand(
	organizationId: number,
	reportPath: string,
	args: string[],
): string[] {
	const command = [
		"bun",
		"run",
		"run:otd-risk:agent",
		"--organization-id",
		String(organizationId),
		"--output",
		reportPath,
		"--with-llm",
	];
	const environment = readOption(args, "--environment", process.env.OTD_ENV ?? "live");
	command.push("--environment", environment);
	if (args.includes("--strict-llm")) command.push("--strict-llm");
	return command;
}

async function fetchAvailableModels(apiKey: string): Promise<OpenRouterModel[]> {
	if (!apiKey.trim()) throw new Error("OPENROUTER_API_KEY is not configured in .env.");
	const response = await fetch("https://openrouter.ai/api/v1/models/user", {
		headers: { Authorization: `Bearer ${apiKey}` },
	});
	const body = (await response.json()) as {
		data?: Array<{
			id?: string;
			name?: string;
			pricing?: { prompt?: string; completion?: string };
			architecture?: { input_modalities?: string[]; output_modalities?: string[] };
			supported_parameters?: string[];
		}>;
		error?: { message?: string };
	};
	if (!response.ok || body.error) {
		throw new Error(body.error?.message ?? `OpenRouter returned HTTP ${response.status}.`);
	}

	return (body.data ?? [])
		.filter(
			(model) =>
				typeof model.id === "string" &&
				(model.architecture?.input_modalities?.includes("text") ?? true) &&
				(model.architecture?.output_modalities?.includes("text") ?? true) &&
				isAgentCompatibleModel(model),
		)
		.map((model) => ({
			id: model.id as string,
			name: model.name ?? (model.id as string),
			supportedParameters: model.supported_parameters ?? [],
			pricing: {
				prompt: model.pricing?.prompt ?? "0",
				completion: model.pricing?.completion ?? "0",
			},
		}))
		.toSorted((a, b) => a.name.localeCompare(b.name));
}

async function fetchOpenRouterAccountStatus(apiKey: string): Promise<OpenRouterAccountStatus> {
	const headers = { Authorization: `Bearer ${apiKey}` };
	const [creditsResponse, keyResponse] = await Promise.all([
		fetch("https://openrouter.ai/api/v1/credits", { headers }),
		fetch("https://openrouter.ai/api/v1/key", { headers }),
	]);
	const creditsBody = (await creditsResponse.json()) as {
		data?: { total_credits?: number; total_usage?: number };
		error?: { message?: string };
	};
	const keyBody = (await keyResponse.json()) as {
		data?: { limit_remaining?: number | null };
		error?: { message?: string };
	};
	if (!creditsResponse.ok || creditsBody.error) {
		throw new Error(creditsBody.error?.message ?? "Unable to read OpenRouter credits.");
	}
	if (!keyResponse.ok || keyBody.error) {
		throw new Error(keyBody.error?.message ?? "Unable to read OpenRouter key limits.");
	}
	return {
		creditRemaining: Math.max(
			0,
			(creditsBody.data?.total_credits ?? 0) - (creditsBody.data?.total_usage ?? 0),
		),
		dailyKeyLimitRemaining: keyBody.data?.limit_remaining ?? null,
	};
}

export function assertModelRequestIsAffordable(
	model: OpenRouterModel,
	account: OpenRouterAccountStatus,
): void {
	const completionPrice = Number(model.pricing.completion);
	if (!Number.isFinite(completionPrice) || completionPrice <= 0) return;
	const minimumReservation = completionPrice * OTD_OPENROUTER_MAX_TOKENS;
	const available = Math.min(
		account.creditRemaining,
		account.dailyKeyLimitRemaining ?? Number.POSITIVE_INFINITY,
	);
	if (available >= minimumReservation) return;
	throw new Error(
		`Insufficient OpenRouter balance for ${model.name}. It needs at least $${minimumReservation.toFixed(4)} for one ${OTD_OPENROUTER_MAX_TOKENS}-token reservation, but only $${available.toFixed(4)} is available. Add OpenRouter credits or choose a free model.`,
	);
}

async function generateReport(
	organizationId: number,
	reportPath: string,
	args: string[],
	modelId: string,
): Promise<void> {
	const selectedModel = normalizeOpenRouterModel(modelId);
	console.log(`Generating organization ${organizationId} with ${selectedModel}...`);
	const strictArgs = args.includes("--strict-llm") ? args : [...args, "--strict-llm"];
	const child = Bun.spawn(buildReportAgentCommand(organizationId, reportPath, strictArgs), {
		cwd: resolve(import.meta.dir, ".."),
		env: { ...process.env, OPENROUTER_MODEL: selectedModel },
		stdout: "pipe",
		stderr: "pipe",
	});
	const relay = async (
		stream: ReadableStream<Uint8Array>,
		destination: { write(chunk: Uint8Array): boolean },
	): Promise<string> => {
		const reader = stream.getReader();
		const decoder = new TextDecoder();
		let captured = "";
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			destination.write(value);
			captured += decoder.decode(value, { stream: true });
		}
		return captured + decoder.decode();
	};
	const [exitCode, stdout, stderr] = await Promise.all([
		child.exited,
		relay(child.stdout, process.stdout),
		relay(child.stderr, process.stderr),
	]);
	if (exitCode !== 0) {
		throw new Error(formatAgentFailure(exitCode, `${stdout}\n${stderr}`));
	}
}

export function renderModelSelectorPage(
	organizationId: number,
	filename: string,
	configuredModel: string,
): string {
	const safeConfiguredModel = JSON.stringify(configuredModel.replace(/^openrouter\//, ""));
	const safeReportUrl = JSON.stringify(`/${filename}`);
	const requestMaxTokens = OTD_OPENROUTER_MAX_TOKENS;
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OTD Report Generator — Organization ${organizationId}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; color: #172033; background: #eef2f7; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .shell { min-height: 100vh; display: grid; grid-template-rows: auto 1fr; }
    .control { background: #fff; border-bottom: 1px solid #d8e0ea; box-shadow: 0 2px 12px rgba(15, 23, 42, 0.06); padding: 1.1rem 1.4rem; position: sticky; top: 0; z-index: 10; }
    .control-inner { max-width: 1500px; margin: 0 auto; display: grid; grid-template-columns: minmax(220px, 1fr) minmax(320px, 2fr) auto; gap: 1rem; align-items: end; }
    h1 { font-size: 1.15rem; margin: 0 0 0.25rem; }
    .eyebrow { color: #667085; font-size: 0.78rem; margin: 0; }
    label { color: #344054; display: block; font-size: 0.78rem; font-weight: 700; margin-bottom: 0.35rem; }
    select, button { border-radius: 8px; font: inherit; min-height: 42px; }
    select { width: 100%; background: #fff; border: 1px solid #b8c2d1; color: #172033; padding: 0.55rem 0.75rem; }
    button { background: #155eef; border: 1px solid #155eef; color: #fff; cursor: pointer; font-weight: 700; padding: 0.55rem 1.1rem; white-space: nowrap; }
    button:hover { background: #004eeb; }
    button:disabled { background: #98a2b3; border-color: #98a2b3; cursor: wait; }
    .actions { display: flex; gap: 0.65rem; }
    .print-button { background: #fff; border-color: #155eef; color: #155eef; }
    .print-button:hover { background: #eff4ff; }
    .status { max-width: 1500px; margin: 0.7rem auto 0; min-height: 1.25rem; color: #475467; font-size: 0.84rem; white-space: pre-wrap; }
    .status.error { color: #b42318; }
    .status.success { color: #067647; }
    .report-frame { border: 0; display: block; height: calc(100vh - 126px); min-height: 650px; width: 100%; }
    .empty { align-items: center; color: #667085; display: flex; justify-content: center; min-height: 60vh; padding: 2rem; text-align: center; }
    @media (max-width: 800px) { .control-inner { grid-template-columns: 1fr; } .actions { flex-direction: column; } button { width: 100%; } .report-frame { height: 75vh; } }
  </style>
</head>
<body>
  <main class="shell">
    <section class="control">
      <div class="control-inner">
        <div><h1>OTD Report Generator</h1><p class="eyebrow">Organization ${organizationId} · OpenRouter + Flue</p></div>
        <div><label for="model">Select an available model</label><select id="model" disabled><option>Loading OpenRouter models…</option></select></div>
        <div class="actions">
          <button id="generate" type="button" disabled>Generate report</button>
          <button id="print-report" class="print-button" type="button" disabled>Print / Save PDF</button>
        </div>
      </div>
      <p id="status" class="status">Loading the models available to your API key…</p>
    </section>
    <div id="report-container" class="empty">Select a model and generate a fresh OTD report.</div>
  </main>
  <script>
    const configuredModel = ${safeConfiguredModel};
    const reportUrl = ${safeReportUrl};
    const requestMaxTokens = ${requestMaxTokens};
    const modelSelect = document.querySelector("#model");
    const generateButton = document.querySelector("#generate");
    const printButton = document.querySelector("#print-report");
    const status = document.querySelector("#status");
    const reportContainer = document.querySelector("#report-container");

    function setStatus(message, kind = "") {
      status.textContent = message;
      status.className = "status" + (kind ? " " + kind : "");
    }

    function priceLabel(model) {
      const prompt = Number(model.pricing.prompt);
      const completion = Number(model.pricing.completion);
      if (prompt === 0 && completion === 0) return "Free";
      return "$" + (prompt * 1000000).toFixed(2) + " / $" + (completion * 1000000).toFixed(2) + " per 1M tokens";
    }

    async function loadModels() {
      try {
        const response = await fetch("/api/models");
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Unable to load models.");
        modelSelect.replaceChildren();
        const account = body.account;
        const availableBalance = account ? Math.min(account.creditRemaining, account.dailyKeyLimitRemaining === null ? Infinity : account.dailyKeyLimitRemaining) : Infinity;
        for (const model of body.models) {
          const option = document.createElement("option");
          option.value = model.id;
          const minimumReservation = Number(model.pricing.completion) * requestMaxTokens;
          const insufficientCredits = minimumReservation > 0 && availableBalance < minimumReservation;
          option.disabled = insufficientCredits;
          option.textContent = model.name + " — " + priceLabel(model) + (insufficientCredits ? " — Unavailable: insufficient credits" : "");
          option.selected = model.id === configuredModel && !insufficientCredits;
          modelSelect.append(option);
        }
        const options = Array.from(modelSelect.options);
        const availableOption = options.find((option) => !option.disabled);
        const configuredOption = options.find((option) => option.value === configuredModel && !option.disabled);
        const freeRouterOption = options.find((option) => option.value === "openrouter/free" && !option.disabled);
        const preferredOption = configuredOption || freeRouterOption || availableOption;
        if (preferredOption) preferredOption.selected = true;
        modelSelect.disabled = !availableOption;
        generateButton.disabled = !availableOption;
        const balance = account ? "$" + account.creditRemaining.toFixed(4) + " account credit; " + (account.dailyKeyLimitRemaining === null ? "no daily key cap" : "$" + account.dailyKeyLimitRemaining.toFixed(4) + " daily key allowance") : "balance unavailable";
        setStatus(body.models.length + " compatible models available. " + balance + ". Models that cannot afford one request are disabled. Current selection: " + (availableOption ? modelSelect.value : "none"), availableOption ? "" : "error");
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error), "error");
      }
    }

    generateButton.addEventListener("click", async () => {
      generateButton.disabled = true;
      modelSelect.disabled = true;
      setStatus("Generating the report with " + modelSelect.value + ". This may take a few moments…");
      try {
        const response = await fetch("/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: modelSelect.value }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Report generation failed.");
        reportContainer.className = "";
        reportContainer.innerHTML = "";
        const frame = document.createElement("iframe");
        frame.className = "report-frame";
        frame.title = "OTD risk report";
        frame.src = reportUrl + "?generated=" + Date.now();
        frame.addEventListener("load", () => { printButton.disabled = false; }, { once: true });
        reportContainer.append(frame);
        setStatus("Report generated successfully with " + body.model + ".", "success");
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error), "error");
      } finally {
        generateButton.disabled = false;
        modelSelect.disabled = false;
      }
    });

    printButton.addEventListener("click", () => {
      const frame = reportContainer.querySelector("iframe");
      if (!frame || !frame.contentWindow) {
        setStatus("Generate a report before printing it.", "error");
        return;
      }
      frame.contentWindow.focus();
      frame.contentWindow.print();
    });

    loadModels();
  </script>
</body>
</html>`;
}

function jsonResponse(value: unknown, status = 200): Response {
	return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export async function serveOtdRiskReport(args = process.argv.slice(2)): Promise<void> {
	const organizationId = Number(readOption(args, "--organization-id", "3"));
	const port = Number(readOption(args, "--port", "8000"));
	if (!Number.isInteger(organizationId) || organizationId < 1) {
		throw new Error("--organization-id must be a positive integer.");
	}
	if (!Number.isInteger(port) || port < 1 || port > 65535) {
		throw new Error("--port must be an integer between 1 and 65535.");
	}

	const filename = `otd-risk-org-${organizationId}.html`;
	const reportPath = resolve(import.meta.dir, "..", "output", filename);
	const hostname = "127.0.0.1";
	const dashboardUrl = `http://${hostname}:${port}/`;
	const healthUrl = `http://${hostname}:${port}/__otd-control-health`;
	try {
		const response = await fetch(healthUrl);
		if (response.ok && (await response.text()) === "ultron-otd-control") {
			console.log(`OTD model selector is already running: ${dashboardUrl}`);
			return;
		}
		throw new Error(`Port ${port} is occupied by another application.`);
	} catch (error) {
		if (error instanceof Error && error.message.startsWith("Port ")) throw error;
	}

	if (args.includes("--static")) {
		const report = Bun.file(reportPath);
		if (!(await report.exists())) throw new Error(`Report does not exist: ${reportPath}.`);
	}

	let generationInProgress = false;
	const server = Bun.serve({
		hostname,
		port,
		async fetch(request) {
			const url = new URL(request.url);
			if (url.pathname === "/__otd-control-health") {
				return new Response("ultron-otd-control");
			}
			if (url.pathname === `/${filename}`) {
				const report = Bun.file(reportPath);
				return (await report.exists())
					? new Response(report, {
							headers: {
								"Cache-Control": "no-store",
								"Content-Type": "text/html; charset=utf-8",
							},
						})
					: new Response("Generate a report first.", { status: 404 });
			}
			if (args.includes("--static")) {
				return url.pathname === "/"
					? Response.redirect(`http://${hostname}:${port}/${filename}`)
					: new Response("Not found", { status: 404 });
			}
			if (url.pathname === "/" && request.method === "GET") {
				return new Response(
					renderModelSelectorPage(organizationId, filename, process.env.OPENROUTER_MODEL ?? ""),
					{ headers: { "Content-Type": "text/html; charset=utf-8" } },
				);
			}
			if (url.pathname === "/api/models" && request.method === "GET") {
				try {
					const apiKey = process.env.OPENROUTER_API_KEY ?? "";
					const [models, account] = await Promise.all([
						fetchAvailableModels(apiKey),
						fetchOpenRouterAccountStatus(apiKey),
					]);
					return jsonResponse({ models, account });
				} catch (error) {
					return jsonResponse(
						{ error: error instanceof Error ? error.message : String(error) },
						502,
					);
				}
			}
			if (url.pathname === "/api/generate" && request.method === "POST") {
				if (generationInProgress)
					return jsonResponse({ error: "A report is already running." }, 409);
				generationInProgress = true;
				try {
					const body = (await request.json()) as { model?: unknown };
					if (typeof body.model !== "string" || !body.model.trim()) {
						return jsonResponse({ error: "Select a model first." }, 400);
					}
					const apiKey = process.env.OPENROUTER_API_KEY ?? "";
					const [models, account] = await Promise.all([
						fetchAvailableModels(apiKey),
						fetchOpenRouterAccountStatus(apiKey),
					]);
					const selectedModel = models.find((model) => model.id === body.model);
					if (!selectedModel) {
						return jsonResponse({ error: "The selected model is not available to this key." }, 400);
					}
					assertModelRequestIsAffordable(selectedModel, account);
					await generateReport(organizationId, reportPath, args, body.model);
					return jsonResponse({
						model: normalizeOpenRouterModel(body.model),
						report: `/${filename}`,
					});
				} catch (error) {
					return jsonResponse(
						{ error: error instanceof Error ? error.message : String(error) },
						500,
					);
				} finally {
					generationInProgress = false;
				}
			}
			return new Response("Not found", { status: 404 });
		},
	});

	console.log(`OTD model selector: ${dashboardUrl}`);
	console.log("Choose a model in the browser, then click Generate report.");
	console.log("Press Ctrl+C to stop.");
	process.on("SIGINT", () => {
		server.stop();
		process.exit(0);
	});
}

if (import.meta.main) await serveOtdRiskReport();
