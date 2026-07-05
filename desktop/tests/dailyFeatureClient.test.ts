import { describe, expect, it } from "vitest";

import {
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
      feature_groups: { mouse: { movement_speed_mean: number } };
    };
    expect(body.feature_groups.mouse.movement_speed_mean).toBe(420);
    expect(hasProhibitedRawFields(body)).toBe(false);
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
});
