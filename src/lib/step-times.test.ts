import { describe, expect, it } from "vitest";

import { splitTimes } from "./step-times";

function times(text: string) {
  return splitTimes(text).filter((part) => typeof part !== "string");
}

describe("splitTimes", () => {
  it("keeps the text around a time", () => {
    expect(splitTimes("Bake 20 minutes until golden.")).toEqual([
      "Bake ",
      { text: "20 minutes", seconds: 1200 },
      " until golden.",
    ]);
  });

  it.each([
    ["Bake 20–25 minutes.", "20–25 minutes", 1200],
    ["Simmer 5-7 min.", "5-7 min", 300],
    ["Bake 10 to 12 minutes.", "10 to 12 minutes", 600],
    ["Rest 1 to 1 1/2 hours.", "1 to 1 1/2 hours", 3600],
    ["Proof 45 minutes to 1 hour.", "45 minutes to 1 hour", 2700],
    ["Bake 45 minutes to 1 hour 15 minutes.", "45 minutes to 1 hour 15 minutes", 2700],
    ["Bake 1 hour 30 minutes to 2 hours.", "1 hour 30 minutes to 2 hours", 5400],
    ["Bake between 45 minutes and 1 hour.", "45 minutes and 1 hour", 2700],
    ["Bake between 1 1/2 and 2 hours.", "1 1/2 and 2 hours", 5400],
    ["Give it a 5-to-10-minute rest.", "5-to-10-minute", 300],
    ["Give it an 8- to 10-minute rest.", "8- to 10-minute", 480],
    ["Bake between 20 and 25 minutes.", "20 and 25 minutes", 1200],
  ])("starts a range at its low end: %s", (step, text, seconds) => {
    expect(times(step)).toEqual([{ text, seconds }]);
  });

  it.each([
    ["Cook 2 1/2 minutes.", "2 1/2 minutes", 150],
    ["Cook 1.5 hours.", "1.5 hours", 5400],
    ["Cook 2½ minutes.", "2½ minutes", 150],
    ["Cook ½ hour.", "½ hour", 1800],
    ["Roast 1 hour 30 minutes.", "1 hour 30 minutes", 5400],
    ["Roast 1 hour and 15 minutes.", "1 hour and 15 minutes", 4500],
    ["Bake 1-1/2 hours.", "1-1/2 hours", 5400],
    ["Bake 1 and 1/2 hours.", "1 and 1/2 hours", 5400],
    ["Bake 1 and ½ hours.", "1 and ½ hours", 5400],
    ["Bake 1-½ hours.", "1-½ hours", 5400],
    ["Bake 1⅓ hours.", "1⅓ hours", 4800],
    ["Boil 1 minute 30 seconds.", "1 minute 30 seconds", 90],
    ["Roast 1 hour, 15 minutes.", "1 hour, 15 minutes", 4500],
    ["Roast 1 hr. 15 min.", "1 hr. 15 min", 4500],
    ["Cook about two minutes.", "two minutes", 120],
    ["Cook 2 more minutes.", "2 more minutes", 120],
    ["Marinate for a 30-minute soak.", "30-minute", 1800],
    ["Saute 30 seconds.", "30 seconds", 30],
    ["Do twenty 30-second folds.", "30-second", 30],
    ["Slow cook 4-5 hours.", "4-5 hours", 14400],
  ])("reads %s", (step, text, seconds) => {
    expect(times(step)).toEqual([{ text, seconds }]);
  });

  it("finds each time in a step that has several", () => {
    expect(times("Sear 3 minutes, flip, then 2 minutes.")).toEqual([
      { text: "3 minutes", seconds: 180 },
      { text: "2 minutes", seconds: 120 },
    ]);
  });

  it("keeps two sentences as two times", () => {
    expect(times("Bake 1 hour. 10 minutes before the end, add cheese.")).toEqual([
      { text: "1 hour", seconds: 3600 },
      { text: "10 minutes", seconds: 600 },
    ]);
  });

  it.each([
    "Marinate for 8–24 hours.",
    "Pulse 5 seconds.",
    "Cook twenty-five minutes.",
    "Cook twenty five minutes.",
    "Cook ten to twenty five minutes.",
    "Rest a few minutes.",
    "In a second bowl, whisk the eggs.",
    "Layer one second sheet on top.",
    "Heat to 375F in a 10 inch pan with 2 minced shallots.",
  ])("leaves %s as plain text", (step) => {
    expect(splitTimes(step)).toEqual([step]);
  });
});
