import { describe, expect, it } from "vitest";

import {
  type DailyFeatureHistoryReadback,
  type DailyFeatureVector,
  type DashboardModel,
  createCannedDailyFeatureVector,
  createDailyFeatureClient,
  hasProhibitedRawFields,
} from "../src/sync/dailyFeatureClient";

describe("daily feature client", () => {
  it("builds a canned aggregate vector without prohibited raw fields", () => {
    const vector = createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"));

    expect(vector.user_id).toBe("usr_demo_001");
    expect(vector.device_id).toBe("dev_demo_001");
    expect(vector.date).toBe("2026-07-04");
    expect(vector.feature_groups.keystroke.typing_speed_keys_per_min).toBe(180);
    expect(vector.feature_groups.usage.routine_variability).toBe(0.18);
    expect(hasProhibitedRawFields(vector)).toBe(false);
  });

  it("posts the canned vector with bearer auth", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(
        Response.json(
          {
            status: "accepted",
            user_id: "usr_demo_001",
            date: "2026-07-04",
          },
          { status: 202 },
        ),
      );
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000/",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
      now: () => new Date("2026-07-04T12:00:00.000Z"),
    });

    const response = await client.sendCannedDailyFeature();

    expect(response).toEqual({
      status: "accepted",
      user_id: "usr_demo_001",
      date: "2026-07-04",
    });
    expect(calls).toHaveLength(1);

    const call = calls[0];
    if (!call) {
      throw new Error("Expected one POST request.");
    }

    expect(call.input).toBe("http://localhost:8000/v1/ingest/daily-features");
    expect(call.init?.method).toBe("POST");
    expect(call.init?.headers).toEqual({
      Authorization: "Bearer local-dev-secret",
      "Content-Type": "application/json",
    });

    const requestBody = call.init?.body;
    if (typeof requestBody !== "string") {
      throw new Error("Expected a JSON string request body.");
    }

    const body = JSON.parse(requestBody) as {
      feature_groups: {
        mouse: {
          click_rate_per_min: number;
          movement_speed_mean: number;
          path_efficiency: number;
          pause_duration_mean_ms: number;
        };
      };
    };
    expect(body.feature_groups.mouse.movement_speed_mean).toBe(420);
    expect(body.feature_groups.mouse.path_efficiency).toBe(0.74);
    expect(body.feature_groups.mouse.pause_duration_mean_ms).toBe(850);
    expect(body.feature_groups.mouse.click_rate_per_min).toBe(3.2);
    expect(hasProhibitedRawFields(body)).toBe(false);
  });

  it("posts a supplied captured daily vector with bearer auth", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(
        Response.json(
          {
            status: "accepted",
            user_id: "usr_demo_001",
            date: "2026-07-04",
          },
          { status: 202 },
        ),
      );
    };
    const vector: DailyFeatureVector = {
      user_id: "usr_demo_001",
      device_id: "dev_real_001",
      date: "2026-07-04",
      schema_version: "2026-07-04",
      feature_groups: {
        keystroke: {
          flight_time_median_ms: 150,
          flight_time_iqr_ms: 135,
          hold_time_median_ms: 110,
          hold_time_iqr_ms: 45,
          typing_speed_keys_per_min: 2.5,
          backspace_rate_per_100_keys: 20,
          pause_rate_per_100_keys: 40,
        },
        mouse: {
          movement_speed_mean: 20,
          movement_speed_variability: 66.666,
          path_efficiency: 0.75,
          pause_count: 3,
          pause_duration_mean_ms: 1_200,
          click_rate_per_min: 3,
          movement_count: 9,
        },
        usage: {
          active_minutes: 2,
          session_count: 2,
          session_length_mean_minutes: 1,
        },
      },
      quality: {
        usable_day: true,
        session_count: 2,
        source: "captured_local",
      },
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000/",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
    });

    await client.sendDailyFeature(vector);

    const call = calls[0];
    if (!call || typeof call.init?.body !== "string") {
      throw new Error("Expected one JSON POST request.");
    }

    expect(call.input).toBe("http://localhost:8000/v1/ingest/daily-features");
    expect(call.init.method).toBe("POST");
    expect(call.init.headers).toEqual({
      Authorization: "Bearer local-dev-secret",
      "Content-Type": "application/json",
    });

    const body = JSON.parse(call.init.body) as DailyFeatureVector;
    expect(body.device_id).toBe("dev_real_001");
    expect(body.quality.source).toBe("captured_local");
    expect(hasProhibitedRawFields(body)).toBe(false);
  });

  it("includes API error details when a request is rejected", async () => {
    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "wrong-secret",
      fetchImpl: () =>
        Promise.resolve(
          Response.json(
            {
              message: "Invalid ingestion secret.",
            },
            { status: 401 },
          ),
        ),
    });

    await expect(
      client.sendDailyFeature(createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"))),
    ).rejects.toThrow("API request failed with status 401. Invalid ingestion secret.");
  });

  it("explains connection failures with the target API URL", async () => {
    const client = createDailyFeatureClient({
      apiBaseUrl: "http://127.0.0.1:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl: () => Promise.reject(new Error("fetch failed")),
    });

    await expect(
      client.sendDailyFeature(createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"))),
    ).rejects.toThrow(
      "API request failed. Check that the API is running and reachable at http://127.0.0.1:8000/v1/ingest/daily-features. fetch failed",
    );
  });

  it("fetches the latest stored vector for the demo user", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const vector = createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"));
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(
        Response.json({
          user_id: "usr_demo_001",
          daily_feature: vector,
        }),
      );
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
    });

    const readback = await client.fetchLatestDailyFeature();

    expect(readback.daily_feature).toEqual(vector);
    expect(calls).toHaveLength(1);

    const call = calls[0];
    if (!call) {
      throw new Error("Expected one GET request.");
    }

    expect(call.input).toBe("http://localhost:8000/v1/users/usr_demo_001/daily-features/latest");
    expect(call.init?.method).toBe("GET");
  });

  it("fetches stored vector history for the demo user", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const vector = createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"));
    const history: DailyFeatureHistoryReadback = {
      user_id: "usr_demo_001",
      daily_features: [vector],
    };
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(Response.json(history));
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
    });

    const readback = await client.fetchDailyFeatureHistory();

    expect(readback).toEqual(history);
    expect(calls).toHaveLength(1);

    const call = calls[0];
    if (!call) {
      throw new Error("Expected one GET request.");
    }

    expect(call.input).toBe("http://localhost:8000/v1/users/usr_demo_001/daily-features");
    expect(call.init?.method).toBe("GET");
  });

  it("fetches the shared dashboard model for the demo user", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const dashboard: DashboardModel = {
      user_id: "usr_demo_001",
      calibrating: false,
      usable_day_count: 116,
      baseline_usable_days: 42,
      tier: "tier_2",
      status: {
        headline: "A sustained change across a few signals.",
        detail: "Several patterns have stayed different from your usual baseline for a while.",
      },
      groups: [
        { key: "keystroke", label: "Typing rhythm", drifting: true },
        { key: "mouse", label: "Mouse steadiness", drifting: true },
        { key: "linguistic", label: "Writing clarity", drifting: false },
        { key: "usage", label: "Routine shape", drifting: false },
      ],
      overall_steadiness: [
        { date: "2026-03-09", composite_z: null, tier: 0 },
        { date: "2026-03-10", composite_z: 0.4, tier: 0 },
        { date: "2026-03-11", composite_z: 3.1, tier: 2 },
      ],
      monthly_trend_proxy: {
        label: "Monthly trend proxy",
        window_start: "2026-06-11",
        window_end: "2026-07-11",
        scored_day_count: 21,
        proxy_z: 1.42,
        groups: [
          { key: "keystroke", label: "Typing rhythm", mean_z: 1.6, direction: "above usual" },
          { key: "mouse", label: "Mouse steadiness", mean_z: 1.2, direction: "above usual" },
          { key: "linguistic", label: "Writing clarity", mean_z: 1.46, direction: "above usual" },
        ],
        formula: "monthly_proxy_z = mean(monthly mean group_z for multisignal groups)",
        interpretation:
          "A mild shared movement is visible this month; treat it as context for trend review.",
        usage_note:
          "Routine shape is used as context/common-mode data, not as independent change evidence.",
      },
      caregiver_disclosure: { shared: false, display_name: null },
    };
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(Response.json(dashboard));
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
    });

    const model = await client.fetchDashboard();

    expect(model).toEqual(dashboard);
    expect(calls).toHaveLength(1);

    const call = calls[0];
    if (!call) {
      throw new Error("Expected one GET request.");
    }

    expect(call.input).toBe("http://localhost:8000/v1/users/usr_demo_001/dashboard");
    expect(call.init?.method).toBe("GET");
  });

  it("posts caregiver invite requests to the demo invite endpoint", async () => {
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetchImpl = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      calls.push({ input, init });
      return Promise.resolve(
        Response.json({
          user_id: "usr_demo_001",
          magic_link_url: "http://localhost:8000/caregiver/token",
          accepted: true,
        }),
      );
    };

    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl,
    });

    const response = await client.inviteCaregiver({
      caregiver_email: "caregiver@example.test",
      display_name: "Alice",
      caregiver_name: "Bob",
    });

    expect(response.accepted).toBe(true);
    const call = calls[0];
    if (!call || typeof call.init?.body !== "string") {
      throw new Error("Expected one JSON POST request.");
    }
    expect(call.input).toBe("http://localhost:8000/v1/demo/invite-caregiver");
    expect(call.init.method).toBe("POST");
    expect(call.init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(call.init.body)).toEqual({
      user_id: "usr_demo_001",
      caregiver_email: "caregiver@example.test",
      display_name: "Alice",
      caregiver_name: "Bob",
    });
  });
});
