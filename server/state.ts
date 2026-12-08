import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { recordSchema } from "./policy";

const stateSchema = z.object({
	tab: z.record(z.string(), recordSchema).default({}),
	workspace: z.record(z.string(), recordSchema).default({}),
});
export type NamingState = z.output<typeof stateSchema>;

export const paseoHome =
	process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
export const paseoExecutable = process.env.PASEO_CLI?.trim() || "paseo";

export function openState(home: string = paseoHome) {
	const directory = join(home, "plugin-data", "paseo-context-titles");
	const path = join(directory, "state.json");
	let loaded: NamingState | undefined;

	return {
		async read(): Promise<NamingState> {
			if (loaded) return loaded;
			let raw: string;
			try {
				raw = await readFile(path, "utf8");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
				loaded = stateSchema.parse({});
				return loaded;
			}
			loaded = stateSchema.parse(JSON.parse(raw));
			return loaded;
		},
		async save(state: NamingState): Promise<void> {
			await mkdir(directory, { recursive: true, mode: 0o700 });
			const temporary = `${path}.tmp`;
			await writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
			await rename(temporary, path);
		},
	};
}
