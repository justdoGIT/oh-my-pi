import type { Subprocess } from "bun";
import { $which, logger } from "@oh-my-pi/pi-utils";
import { ToolError } from "@oh-my-pi/pi-tui/tools/tool-errors";
import type { Browser } from "puppeteer-core";
import { ToolAbortError } from "../tool-errors";
import { findFreeCdpPort, gracefulKillTreeOnce, waitForCdp } from "./attach";
import {
	BROWSER_PROTOCOL_TIMEOUT_MS,
	connectPuppeteer,
	DEFAULT_VIEWPORT,
	loadPuppeteer,
	applyStealthPatches,
} from "./launch";
import type { CDPSession } from "puppeteer-core";
import type { UserAgentOverride } from "./launch";

export interface LightpandaKind {
	kind: "lightpanda";
	path: string;
}

export class LightpandaUnavailableError extends ToolError {
	constructor(message: string) {
		super(message);
		this.name = "LightpandaUnavailableError";
	}
}

interface LightpandaLaunchOptions {
	cwd: string;
	viewport?: { width: number; height: number; deviceScaleFactor?: number };
	signal?: AbortSignal;
}

interface LightpandaLaunchResult {
	browser: Browser;
	wsEndpoint: string;
	cdpUrl: string;
	pid: number;
	subprocess: Subprocess;
}

/** Resolve an installed executable, unless only automatic selection is disabled. */
export function resolveLightpandaKind(
	env: Record<string, string | undefined> = process.env,
	explicit = false,
): LightpandaKind | null {
	if (!explicit && env.PI_BROWSER_LIGHTPANDA === "0") return null;
	const executable = $which("lightpanda", { PATH: env.PATH ?? "", requireAbsolutePaths: true });
	return executable ? { kind: "lightpanda", path: executable } : null;
}

/** Start OMP-owned Lightpanda on a loopback CDP port and connect Puppeteer. */
export async function launchLightpanda(
	kind: LightpandaKind,
	options: LightpandaLaunchOptions,
): Promise<LightpandaLaunchResult> {
	if (options.signal?.aborted) throw new ToolAbortError("Browser open aborted");
	const puppeteer = await loadPuppeteer();
	const port = await findFreeCdpPort();
	if (options.signal?.aborted) throw new ToolAbortError("Browser open aborted");
	const cdpUrl = `http://127.0.0.1:${port}`;
	let subprocess: Subprocess;
	try {
		subprocess = Bun.spawn(
			[
				kind.path,
				"serve",
				"--host",
				"127.0.0.1",
				"--port",
				String(port),
				"--log-level",
				"warn",
				"--log-format",
				"logfmt",
				"--disable-metrics",
			],
			{
				cwd: options.cwd,
				stdin: "ignore",
				stdout: "ignore",
				stderr: "ignore",
				env: lightpandaEnvironment(),
			},
		);
	} catch {
		throw new LightpandaUnavailableError("Lightpanda could not be launched.");
	}
	subprocess.unref();
	try {
		await Promise.race([
			waitForCdp(cdpUrl, 30_000, options.signal, { allow404: true }),
			subprocess.exited.then(code => {
				throw new LightpandaUnavailableError(`Lightpanda exited before CDP became ready (exit ${code}).`);
			}),
		]);
		if (options.signal?.aborted) throw new ToolAbortError("Browser open aborted");
		const browser = await connectPuppeteer(puppeteer, {
			browserURL: cdpUrl,
			defaultViewport: options.viewport ?? DEFAULT_VIEWPORT,
			protocolTimeout: BROWSER_PROTOCOL_TIMEOUT_MS,
		});
		// Apply stealth patches and UA override like Chromium does
		const stealthState = { browserSession: null as CDPSession | null, override: null as UserAgentOverride | null };
		const pages = await browser.pages();
		const page = pages[0] ?? (await browser.newPage());
		await applyStealthPatches(browser, page, stealthState);
		// Enable CDP auto-attach for target tracking (frames, workers)
		if (stealthState.browserSession) {
			await stealthState.browserSession.send("Target.setAutoAttach", {
				autoAttach: true,
				waitForDebuggerOnStart: false,
				flatten: true,
			});
		}
		return { browser, wsEndpoint: browser.wsEndpoint(), cdpUrl, pid: subprocess.pid, subprocess };
	} catch (error) {
		await stopLightpanda(subprocess).catch(stopError => {
			logger.warn("Failed to stop Lightpanda after startup failure", {
				error: stopError instanceof Error ? stopError.message : String(stopError),
			});
		});
		if (error instanceof ToolAbortError || (error instanceof Error && error.name === "AbortError")) throw error;
		if (options.signal?.aborted) throw new ToolAbortError("Browser open aborted");
		if (error instanceof LightpandaUnavailableError) throw error;
		throw new LightpandaUnavailableError("Lightpanda's local CDP endpoint did not become ready.");
	}
}

/** Stop the Lightpanda process tree owned by one browser handle. */
export async function stopLightpanda(subprocess: Subprocess | undefined): Promise<void> {
	if (!subprocess || subprocess.exitCode !== null) return;
	await gracefulKillTreeOnce(subprocess.pid);
}

/** Keep unrelated session credentials and proxy settings out of the browser process. */
function lightpandaEnvironment(): Record<string, string> {
	const env: Record<string, string> = {};
	for (const key of ["HOME", "TMPDIR", "SSL_CERT_FILE", "SSL_CERT_DIR"]) {
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	// Strip proxy settings to prevent Lightpanda from routing CDP traffic through a proxy
	for (const key of [
		"HTTP_PROXY",
		"HTTPS_PROXY",
		"NO_PROXY",
		"ALL_PROXY",
		"http_proxy",
		"https_proxy",
		"no_proxy",
		"all_proxy",
	]) {
		delete env[key];
	}
	env.LIGHTPANDA_DISABLE_TELEMETRY = "true";
	return env;
}
