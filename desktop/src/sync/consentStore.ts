import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const CONSENT_DIR = "consent";
const CONSENT_FILE = "consent-state.json";

export type ConsentStatus = "granted" | "declined";
export type AgeRange = "under_50" | "50_59" | "60_69" | "70_79" | "80_plus" | "prefer_not_to_say";

export interface CaregiverSetupProfile {
  display_name: string;
  email: string;
  relationship?: string;
  sharing_consent: boolean;
}

export interface ConsentSetupProfile {
  display_name: string;
  age_range: AgeRange;
  caregiver?: CaregiverSetupProfile;
}

export interface ConsentState {
  status: ConsentStatus;
  decided_at: string;
  setup_profile?: ConsentSetupProfile;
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
  async write(status: ConsentStatus, setupProfile?: ConsentSetupProfile): Promise<ConsentState> {
    const state: ConsentState = {
      status,
      decided_at: this.now().toISOString(),
      ...(setupProfile ? { setup_profile: normalizeSetupProfile(setupProfile) } : {}),
    };
    await mkdir(path.join(this.userDataPath, CONSENT_DIR), { recursive: true });
    await writeFile(this.getConsentPath(), `${JSON.stringify(state, null, 2)}\n`);
    return state;
  }

  /** Clears the local consent gate so the next launch starts as a new user. */
  async clear(): Promise<void> {
    await rm(path.join(this.userDataPath, CONSENT_DIR), { recursive: true, force: true });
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
  const setupProfile = normalizeSetupProfile(record.setup_profile);
  return {
    status,
    decided_at: decidedAt,
    ...(setupProfile ? { setup_profile: setupProfile } : {}),
  };
}

function normalizeSetupProfile(parsed: unknown): ConsentSetupProfile | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const displayName = normalizeText(record.display_name, 80);
  const ageRange = normalizeAgeRange(record.age_range);
  if (!displayName || !ageRange) {
    return undefined;
  }

  const caregiver = normalizeCaregiverProfile(record.caregiver);
  return {
    display_name: displayName,
    age_range: ageRange,
    ...(caregiver ? { caregiver } : {}),
  };
}

function normalizeCaregiverProfile(parsed: unknown): CaregiverSetupProfile | undefined {
  if (typeof parsed !== "object" || parsed === null) {
    return undefined;
  }
  const record = parsed as Record<string, unknown>;
  const displayName = normalizeText(record.display_name, 80);
  const email = normalizeText(record.email, 120);
  const relationship = normalizeText(record.relationship, 40);
  const sharingConsent = record.sharing_consent === true;
  if (!displayName || !email || !sharingConsent) {
    return undefined;
  }
  return {
    display_name: displayName,
    email,
    sharing_consent: sharingConsent,
    ...(relationship ? { relationship } : {}),
  };
}

function normalizeAgeRange(value: unknown): AgeRange | undefined {
  if (
    value === "under_50" ||
    value === "50_59" ||
    value === "60_69" ||
    value === "70_79" ||
    value === "80_plus" ||
    value === "prefer_not_to_say"
  ) {
    return value;
  }
  return undefined;
}

function normalizeText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().slice(0, maxLength);
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as NodeJS.ErrnoException).code === "ENOENT"
  );
}
