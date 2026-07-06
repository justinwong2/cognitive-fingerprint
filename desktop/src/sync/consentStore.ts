import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const CONSENT_DIR = "consent";
const CONSENT_FILE = "consent-state.json";

export type ConsentStatus = "granted" | "declined";

export interface ConsentState {
  status: ConsentStatus;
  decided_at: string;
}

export interface JsonConsentStoreOptions {
  userDataPath: string;
  now?: () => Date;
}

/**
 * Persists the monitored person's consent-to-capture decision as local JSON in the
 * Electron `userData` directory. This state is the gate for the whole capture pipeline
 * and is **never uploaded** — it is a device decision. Caregiver-notification consent is
 * a separate concern (the API's `caregiver_mappings.consent`).
 */
export class JsonConsentStore {
  private readonly userDataPath: string;
  private readonly now: () => Date;

  constructor(options: JsonConsentStoreOptions) {
    this.userDataPath = options.userDataPath;
    this.now = options.now ?? (() => new Date());
  }

  /** Returns the stored decision, or `undefined` when the user has not decided yet. */
  async read(): Promise<ConsentState | undefined> {
    try {
      const contents = await readFile(this.getConsentPath(), "utf8");
      return normalizeConsentState(JSON.parse(contents) as unknown);
    } catch (error) {
      if (isMissingFileError(error)) {
        return undefined;
      }
      throw error;
    }
  }

  /** Records a decision, overwriting any previous one, and returns what was stored. */
  async write(status: ConsentStatus): Promise<ConsentState> {
    const state: ConsentState = {
      status,
      decided_at: this.now().toISOString(),
    };
    await mkdir(path.join(this.userDataPath, CONSENT_DIR), { recursive: true });
    await writeFile(this.getConsentPath(), `${JSON.stringify(state, null, 2)}\n`);
    return state;
  }

  private getConsentPath(): string {
    return path.join(this.userDataPath, CONSENT_DIR, CONSENT_FILE);
  }
}

function normalizeConsentState(parsed: unknown): ConsentState | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const status = record.status;
  if (status !== "granted" && status !== "declined") {
    return undefined;
  }
  const decidedAt = typeof record.decided_at === "string" ? record.decided_at : "";
  return { status, decided_at: decidedAt };
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}
