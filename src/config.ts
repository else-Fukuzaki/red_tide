import { readFile } from "node:fs/promises";
import { z } from "zod";

const levelPairSchema = z
  .object({ advisory: z.number().positive(), warning: z.number().positive() })
  .refine((pair) => pair.advisory <= pair.warning, { message: "advisory は warning 以下にする" });

const thresholdsSchema = z.object({
  unit: z.literal("cells/mL"),
  species: z.object({ chattonella: levelPairSchema, karenia: levelPairSchema, cochlodinium: levelPairSchema }),
  unknownSpeciesAs: z.enum(["chattonella", "karenia", "cochlodinium"]),
  judgedDepths: z.array(z.union([z.number().min(0), z.literal("bottom")])).min(1), // 判定する層（それ以外は表示のみ）
});

const stationsSchema = z.object({
  replacements: z.array(z.tuple([z.string().min(1), z.string()])),
  stations: z.array(z.unknown()), // 座標などの形は計画③で決める
});

export type Thresholds = z.infer<typeof thresholdsSchema>;
export type StationsConfig = z.infer<typeof stationsSchema>;

export function parseThresholds(input: unknown): Thresholds {
  return thresholdsSchema.parse(input);
}

export function parseStationsConfig(input: unknown): StationsConfig {
  return stationsSchema.parse(input);
}

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error: unknown) {
    throw new Error(`${path} を読めない: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function loadThresholds(path: string): Promise<Thresholds> {
  return parseThresholds(await readJson(path));
}

export async function loadStationsConfig(path: string): Promise<StationsConfig> {
  return parseStationsConfig(await readJson(path));
}
