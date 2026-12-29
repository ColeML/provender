import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTestDb } from "@server/db/testing";
import type { Database } from "@server/db";
import { SETTINGS } from "@server/lib/settings";

import {
  deleteConfigValue,
  getConfig,
  InvalidSettingError,
  setConfigValue,
  setConfigValues,
} from "./config";

let db: Database;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await createTestDb());
});

afterEach(async () => {
  await close();
});

describe("the known settings", () => {
  it("are fifteen rows plus the Kroger store name, which has none", () => {
    expect(SETTINGS.filter((setting) => !setting.hidden)).toHaveLength(15);
    expect(SETTINGS.find((setting) => setting.key === "kroger_location_name")).toMatchObject({
      hidden: true,
    });
  });
});

describe("setConfigValue", () => {
  it.each([
    ["people", "4"],
    ["default_meals", "7"],
    ["new_mains_per_week", "0"],
    ["new_mains_per_week", "7"],
    ["default_budget", "120"],
    ["default_budget", "89.50"],
    ["no_repeat_days", "365"],
    ["dislikes", ""],
    ["no_repeat_days", ""],
    ["render_dir", "anything at all"],
    ["timezone", "America/Chicago"],
    ["timezone", "UTC"],
    ["timezone", ""],
  ])("accepts %s = %j", async (key, value) => {
    await setConfigValue("loewer", key, value, db);

    await expect(getConfig("loewer", db)).resolves.toEqual({ [key]: value });
  });

  it.each([
    ["people", "0"],
    ["people", "2.5"],
    ["people", "four"],
    ["default_meals", "8"],
    ["new_mains_per_week", "00"],
    ["default_budget", "$120"],
    ["default_budget", "0"],
    ["default_budget", "12.345"],
    ["no_repeat_days", "-1"],
    ["timezone", "Central"],
    ["timezone", "America/Nowhere"],
  ])("refuses %s = %j", async (key, value) => {
    await expect(setConfigValue("loewer", key, value, db)).rejects.toBeInstanceOf(
      InvalidSettingError,
    );
    await expect(getConfig("loewer", db)).resolves.toEqual({});
  });

  it("names the setting and its range in the message", async () => {
    await expect(setConfigValue("loewer", "default_meals", "9", db)).rejects.toThrow(
      "Dinners per week must be a whole number from 1 to 7.",
    );
  });

  it("names zero as the low end where a setting allows it", async () => {
    await expect(setConfigValue("loewer", "new_mains_per_week", "8", db)).rejects.toThrow(
      "New mains per week must be a whole number from 0 to 7.",
    );
  });

  it("names the time zone setting and an example", async () => {
    await expect(setConfigValue("loewer", "timezone", "Central", db)).rejects.toThrow(
      "Time zone must be a zone name like America/Chicago.",
    );
  });
});

describe("setConfigValues", () => {
  it("writes none of the values when one is refused", async () => {
    await expect(
      setConfigValues("loewer", { location: "Edmond, OK", people: "lots" }, db),
    ).rejects.toBeInstanceOf(InvalidSettingError);
    await expect(getConfig("loewer", db)).resolves.toEqual({});
  });

  it("overwrites existing keys and keeps the rest", async () => {
    await setConfigValues("loewer", { people: "4", location: "Edmond, OK" }, db);
    await setConfigValues("loewer", { people: "6" }, db);

    await expect(getConfig("loewer", db)).resolves.toEqual({
      people: "6",
      location: "Edmond, OK",
    });
  });
});

describe("deleteConfigValue", () => {
  it("removes the one key and keeps the rest", async () => {
    await setConfigValues("loewer", { no_repeat_days: "14", people: "4" }, db);
    await deleteConfigValue("loewer", "no_repeat_days", db);

    await expect(getConfig("loewer", db)).resolves.toEqual({ people: "4" });
  });

  it("succeeds for a key that is not set", async () => {
    await expect(deleteConfigValue("loewer", "stores", db)).resolves.toBeUndefined();
  });
});
