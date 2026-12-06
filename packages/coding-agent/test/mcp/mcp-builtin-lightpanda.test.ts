import { describe, expect, it } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { builtinLightpandaMcpServer, type LoadMCPConfigsOptions } from "@oh-my-pi/pi-coding-agent/mcp/config";
import type { McpServerOverrideLists } from "@oh-my-pi/pi-coding-agent/mcp/config";

// A temporary bin dir holding a real `lightpanda` executable on PATH.
const root = await fs.mkdtemp(path.join(os.tmpdir(), "lp-mcp-"));
const binDir = path.join(root, "bin");
await fs.mkdir(binDir);
const executable = path.join(binDir, "lightpanda");
await Bun.write(executable, "#!/bin/sh\n");
await fs.chmod(executable, 0o755);
const LP_PATH = binDir;

const EMPTY_LISTS: McpServerOverrideLists = { disabledServers: new Set(), enabledServers: new Set() };
const options = (overrides: Partial<LoadMCPConfigsOptions> = {}): LoadMCPConfigsOptions => overrides;

describe("builtinLightpandaMcpServer", () => {
	it("returns null when the executable is not on PATH", () => {
		expect(builtinLightpandaMcpServer(options(), EMPTY_LISTS, "/nonexistent")).toBeNull();
	});

	it("contributes a stdio config for `mcp --tools goto,tree,click` when installed", () => {
		const server = builtinLightpandaMcpServer(options(), EMPTY_LISTS, LP_PATH);
		expect(server).toMatchObject({
			type: "stdio",
			command: executable,
			args: ["mcp", "--tools", "goto,tree,click"],
		});
		// The child gets a scrubbed env, never session credentials or proxy settings.
		expect(server?.env).toMatchObject({ LIGHTPANDA_DISABLE_TELEMETRY: "true" });
		expect(server?.env?.HTTP_PROXY).toBeUndefined();
		expect(server?.env?.OPENAI_API_KEY).toBeUndefined();
	});

	it("respects the user's disabledServers list", () => {
		const lists: McpServerOverrideLists = {
			disabledServers: new Set(["lightpanda"]),
			enabledServers: new Set(),
		};
		expect(builtinLightpandaMcpServer(options(), lists, LP_PATH)).toBeNull();
	});

	it("honors the session allow-list unless the server is explicitly activated", () => {
		expect(builtinLightpandaMcpServer(options({ allowedServers: ["other"] }), EMPTY_LISTS, LP_PATH)).toBeNull();
		expect(
			builtinLightpandaMcpServer(
				options({ allowedServers: ["other"], activate: "lightpanda" }),
				EMPTY_LISTS,
				LP_PATH,
			),
		).not.toBeNull();
	});

	it("does not consider the server disabled when lists are empty", () => {
		expect(builtinLightpandaMcpServer(options(), EMPTY_LISTS, LP_PATH)).not.toBeNull();
	});
});
