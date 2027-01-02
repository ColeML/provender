export type HomeView = "day" | "week";

export const HOME_VIEW_COOKIE = "home-view";

export function parseHomeView(value: string | undefined): HomeView {
  return value === "day" ? "day" : "week";
}
