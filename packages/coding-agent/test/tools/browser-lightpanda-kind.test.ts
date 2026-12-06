import { describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { Settings } from "@oh-my-pi/pi-coding-agent/config/settings";
import { resolveBrowserKind } from "@oh-my-pi/pi-coding-agent/tools/browser";
import type { BrowserParams } from "@oh-my-pi/pi-coding-agent/tools/browser/actions";
import type { ToolSession } from "@oh-my-pi/pi-coding-agent/tools/index";

// A temporary bin dir holding a real `lightpanda` executable on PATH.
const root = await fs.mkdtemp(path.join(os.tmpdir(), "lp-kind-"));
const binDir = path.join(root, "bin");
await fs.mkdir(binDir);
const executable = path.join(binDir, "lightpanda");
await Bun.write(executable, "#!/bin/sh\n");
await fs.chmod(executable, 0o755);
const LP_PATH = binDir;

const EMPTY = { PATH: "/nonexistent" };
const LP = { PATH: `${LP_PATH}:${process.env.PATH ?? ""}` };

function session(settings: Record<string, unknown> = {}): ToolSession {
	return {
		cwd: "/tmp",
		hasUI: false,
		getSessionFile: () => null,
		getSessionSpawns: () => null,
		settings: Settings.isolated({ "browser.relay": false, ...settings }),
	};
}

const OPEN = { action: "open" } as const;
const PANE = { TERN_PANE_SOCKET: "/tmp/tern.sock", TERN_PANE: "42" };
const CMUX = { CMUX_SOCKET_PATH: "/tmp/cmux.sock" };
const CDP = { "browser.cdpUrl": "http://127.0.0.1:9333" };
const kind = (params: BrowserParams, settings: Record<string, unknown>, env: Record<string, string>) =>
	resolveBrowserKind(params, session(settings), env);

describe("resolveBrowserKind with Lightpanda", () => {
	it.each<[string, BrowserParams, Record<string, unknown>, Record<string, string>]>([
		// Explicit `app: "lightpanda"` resolves from PATH and wins over every setting.
		["app: lightpanda resolves from PATH", { ...OPEN, app: "lightpanda" }, {}, LP],
		[
			"app: lightpanda beats a CDP URL, Tern and cmux",
			{ ...OPEN, app: "lightpanda" },
			CDP,
			{ ...LP, ...PANE, ...CMUX },
		],
		[
			"app: lightpanda beats the relay and webkit settings",
			{ ...OPEN, app: "lightpanda" },
			{ "browser.relay": true, "browser.webkit": true },
			LP,
		],
		// Explicit wins even when automatic selection is disabled by the kill-switch.
		[
			"PI_BROWSER_LIGHTPANDA=0 does not block an explicit app",
			{ ...OPEN, app: "lightpanda" },
			{},
			{ ...LP, PI_BROWSER_LIGHTPANDA: "0" },
		],
	])("%s → lightpanda", async (_name, params, settings, env) => {
		expect((await kind(params, settings, env)).kind).toBe("lightpanda");
	});

	it("app: lightpanda without a binary throws, never a quiet Chromium", async () => {
		expect(kind({ ...OPEN, app: "lightpanda" }, {}, EMPTY)).rejects.toThrow(
			'app: "lightpanda" requires the Lightpanda executable',
		);
	});

	it.each<[string, BrowserParams]>([
		["headless no-app default selects lightpanda", OPEN],
		['headless app: "own" selects lightpanda', { ...OPEN, app: "own" }],
		['headless app: "auto" selects lightpanda', { ...OPEN, app: "auto" }],
	])("%s", async (_name, params) => {
		expect((await kind(params, {}, LP)).kind).toBe("lightpanda");
	});

	it.each<[string, BrowserParams, Record<string, unknown>, Record<string, string>]>([
		// A visible window never takes Lightpanda (it has no viewer): WebKit/Chromium keep it.
		["headed open does not select lightpanda", { ...OPEN, headed: true }, {}, LP],
		["browser.headless=false does not select lightpanda", OPEN, { "browser.headless": false }, LP],
		// The kill-switch disables automatic selection (explicit app still works, tested above).
		["PI_BROWSER_LIGHTPANDA=0 blocks automatic selection", OPEN, {}, { ...LP, PI_BROWSER_LIGHTPANDA: "0" }],
	])("%s", async (_name, params, settings, env) => {
		expect((await kind(params, settings, env)).kind).not.toBe("lightpanda");
	});
});
