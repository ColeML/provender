// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShoppingList, type ShopItem, type ShopStore } from "./shopping-list";

/**
 * The mutation is stubbed at the tRPC hook, not the network.
 *
 * What matters here is what the shopper sees when a write succeeds or fails — the endpoint itself
 * is covered by the service and route tests.
 */
const mutate = vi.fn();
const addItemFn = vi.fn();
const deleteItemFn = vi.fn();
const setQuantityFn = vi.fn();
const needItemFn = vi.fn();
type Variables = { itemId: string; purchased: boolean };

let onErrorHandler: ((error: unknown, variables: Variables) => void) | undefined;
let onSuccessHandler: ((data: unknown, variables: Variables) => void) | undefined;

/** A row as the server returns it: numerics arrive as strings from Postgres. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "dish-soap",
    name: "dish soap",
    quantity: null,
    unit: null,
    category: "other",
    estCost: null,
    purchased: false,
    haveAlready: false,
    feedsRecipes: [],
    source: "manual",
    storeId: null,
    ...overrides,
  };
}

vi.mock("@/lib/trpc/client", () => ({
  useTRPC: () => ({
    shoppingList: {
      setPurchased: {
        mutationOptions: (options: {
          onError?: (error: unknown, variables: { itemId: string; purchased: boolean }) => void;
          onSuccess?: (data: unknown, variables: { itemId: string; purchased: boolean }) => void;
        }) => {
          onErrorHandler = options.onError;
          onSuccessHandler = options.onSuccess;

          return { mutationFn: mutate };
        },
      },
      // These run their real onSuccess, so the tests assert what the screen does with the
      // row the server sends back rather than what the component hoped it would be.
      addItem: {
        mutationOptions: (options: object) => ({ ...options, mutationFn: addItemFn }),
      },
      deleteItem: {
        mutationOptions: (options: object) => ({ ...options, mutationFn: deleteItemFn }),
      },
      setQuantity: {
        mutationOptions: (options: object) => ({ ...options, mutationFn: setQuantityFn }),
      },
      needItem: {
        mutationOptions: (options: object) => ({ ...options, mutationFn: needItemFn }),
      },
    },
  }),
}));

function item(overrides: Partial<ShopItem> & { id: string; name: string }): ShopItem {
  return {
    quantity: 1,
    unit: "ea",
    category: "produce",
    estCost: 1,
    purchased: false,
    haveAlready: false,
    feedsRecipes: [],
    source: "plan",
    storeId: null,
    ...overrides,
  };
}

function renderList(
  items: ShopItem[],
  budgetTarget: number | null = 120,
  week: { planId?: string; atDefault?: boolean; planned?: boolean } = {},
  stores: ShopStore[] = [],
) {
  const user = userEvent.setup();

  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
      <ShoppingList
        planId={week.planId ?? "2026-W36"}
        atDefault={week.atDefault ?? true}
        planned={week.planned ?? true}
        budgetTarget={budgetTarget}
        initialItems={items}
        stores={stores}
      />
    </QueryClientProvider>,
  );

  return user;
}

describe("hiding what is already purchased", () => {
  beforeEach(() => window.localStorage.clear());

  function twoItemsOneBought() {
    return renderList([
      item({ id: "onion", name: "onion", estCost: 4 }),
      item({ id: "beef", name: "beef", category: "meat", estCost: 6, purchased: true }),
    ]);
  }

  it("offers the toggle only once something is purchased", () => {
    renderList([item({ id: "onion", name: "onion" })]);

    expect(screen.queryByRole("checkbox", { name: /Hide the \d+ purchased/ })).toBeNull();
  });

  it("takes bought items out of the aisles", async () => {
    const user = twoItemsOneBought();

    expect(screen.getByRole("checkbox", { name: /beef/ })).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));

    expect(screen.queryByRole("checkbox", { name: /beef/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /onion/ })).toBeInTheDocument();
  });

  it("keeps a mis-tap recoverable, without turning hiding off", async () => {
    const user = twoItemsOneBought();

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));
    await user.click(screen.getByRole("button", { name: /Show the 1 purchased/ }));

    const beef = screen.getByRole("checkbox", { name: /beef/ });

    expect(beef).toBeChecked();

    await user.click(beef);

    // Back in its aisle, and out of the purchased list.
    expect(screen.getByRole("checkbox", { name: /beef/ })).not.toBeChecked();
  });

  it("does not change the total or the count", async () => {
    const user = twoItemsOneBought();

    expect(screen.getByLabelText("Still to buy: $4.00")).toBeInTheDocument();
    expect(screen.getByText(/1 left of 2/)).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));

    expect(screen.getByLabelText("Still to buy: $4.00")).toBeInTheDocument();
    expect(screen.getByText(/1 left of 2/)).toBeInTheDocument();
  });

  it("remembers the choice, so it is not re-set mid-aisle", async () => {
    const user = twoItemsOneBought();

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));

    expect(window.localStorage.getItem("provender.shop.hideBought")).toBe("true");

    cleanup();
    twoItemsOneBought();

    expect(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ })).toBeChecked();
    expect(screen.queryByRole("checkbox", { name: /beef/ })).toBeNull();
  });
});

describe("locking the list", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mutate.mockClear();
    deleteItemFn.mockClear();
  });
  // The later suites never clear storage, and would inherit a locked list.
  afterEach(() => window.localStorage.clear());

  const lock = () => screen.getByRole("button", { name: "Lock list" });

  it("starts unlocked", () => {
    renderList([item({ id: "onion", name: "onion" })]);

    expect(lock()).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Unlock list" })).toBeNull();
  });

  it("ignores a tap on a row while locked, and sends nothing", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);

    await user.click(lock());
    await user.click(screen.getByText("onion"));
    await user.click(screen.getByRole("checkbox", { name: /onion/ }));

    expect(screen.getByRole("checkbox", { name: /onion/ })).not.toBeChecked();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("still shows what is ticked, and drops the row's tap highlight", async () => {
    const user = renderList([
      item({ id: "onion", name: "onion" }),
      item({ id: "beef", name: "beef", category: "meat", purchased: true }),
    ]);

    expect(screen.getByText("onion").closest("label")).toHaveClass("active:bg-muted");

    await user.click(lock());

    expect(screen.getByRole("checkbox", { name: /beef/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /onion/ })).not.toBeChecked();
    expect(screen.getByText("onion").closest("label")).not.toHaveClass("active:bg-muted");
  });

  it("ignores a tap in the purchased list too", async () => {
    const user = renderList([
      item({ id: "onion", name: "onion" }),
      item({ id: "beef", name: "beef", category: "meat", purchased: true }),
    ]);

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));
    await user.click(screen.getByRole("button", { name: /Show the 1 purchased/ }));
    await user.click(lock());
    await user.click(screen.getByRole("checkbox", { name: /beef/ }));

    expect(screen.getByRole("checkbox", { name: /beef/ })).toBeChecked();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("leaves hiding, the store filter, adding and deleting working", async () => {
    deleteItemFn.mockResolvedValue(undefined);
    addItemFn.mockResolvedValue(row({ id: "foil", name: "foil" }));

    const user = renderList(
      [
        item({ id: "onion", name: "onion", storeId: "aldi" }),
        item({ id: "milk", name: "milk", category: "dairy", storeId: "braums", purchased: true }),
        item({ id: "dish-soap", name: "dish soap", category: "other", source: "manual" }),
      ],
      120,
      {},
      [
        { id: "aldi", name: "Aldi" },
        { id: "braums", name: "Braum's" },
      ],
    );

    await user.click(lock());

    await user.click(screen.getByRole("checkbox", { name: /Hide the \d+ purchased/ }));
    expect(screen.queryByRole("checkbox", { name: /milk/ })).toBeNull();

    await user.selectOptions(screen.getByRole("combobox", { name: "Show items from" }), "aldi");
    expect(screen.getByRole("combobox", { name: "Show items from" })).toHaveValue("aldi");

    await user.click(screen.getByRole("button", { name: "Delete dish soap" }));
    await waitFor(() => expect(screen.queryByText("dish soap")).toBeNull());

    await user.click(screen.getByRole("button", { name: "+ Add item" }));
    await user.type(screen.getByLabelText("Item"), "foil");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("foil")).toBeInTheDocument();
  });

  it("unlocks again, and the next tap ticks", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);

    await user.click(lock());
    await user.click(screen.getByRole("button", { name: "Unlock list" }));
    await user.click(screen.getByRole("checkbox", { name: /onion/ }));

    expect(screen.getByRole("checkbox", { name: /onion/ })).toBeChecked();
    expect(mutate).toHaveBeenCalled();
  });

  it("stays locked through a reload on this phone", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);

    await user.click(lock());
    cleanup();
    renderList([item({ id: "onion", name: "onion" })]);

    expect(screen.getByRole("button", { name: "Unlock list" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /onion/ })).toBeDisabled();
  });
});

describe("the shopping list", () => {
  it("groups items by aisle, in the order the shop is walked", () => {
    renderList([
      item({ id: "flour", name: "flour", category: "pantry" }),
      item({ id: "onion", name: "onion", category: "produce" }),
      item({ id: "beef", name: "beef", category: "meat" }),
    ]);

    const aisles = screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent);

    expect(aisles).toEqual(["Produce", "Meat", "Pantry"]);
  });

  it("shows the week and how much is left", () => {
    renderList([item({ id: "a", name: "a" }), item({ id: "b", name: "b", purchased: true })]);

    expect(screen.getByText(/2026-W36/)).toBeInTheDocument();
    expect(screen.getByText(/1 left of 2/)).toBeInTheDocument();
  });

  it("lists what the household already has separately, and does not count it", () => {
    renderList([
      item({ id: "onion", name: "onion", estCost: 5 }),
      item({ id: "salt", name: "salt", haveAlready: true, estCost: 99 }),
    ]);

    expect(screen.getByText(/Already have \(1\)/)).toBeInTheDocument();
    // The $99 pantry item must not reach the total.
    expect(screen.getByLabelText("Still to buy: $5.00")).toBeInTheDocument();
  });

  it("ticks an item off on tap, before the request finishes", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);
    const row = screen.getByRole("checkbox", { name: /onion/ });

    expect(row).not.toBeChecked();

    await user.click(row);

    expect(row).toBeChecked();
    expect(mutate).toHaveBeenCalled();
  });

  it("drops a ticked item out of the remaining total", async () => {
    const user = renderList([
      item({ id: "onion", name: "onion", estCost: 4 }),
      item({ id: "beef", name: "beef", category: "meat", estCost: 6 }),
    ]);

    expect(screen.getByLabelText("Still to buy: $10.00")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /onion/ }));

    expect(screen.getByLabelText("Still to buy: $6.00")).toBeInTheDocument();
  });

  it("puts the tick back and says so when the write fails", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);
    const row = screen.getByRole("checkbox", { name: /onion/ });

    await user.click(row);
    expect(row).toBeChecked();

    // What the mutation's onError does when the request is rejected.
    onErrorHandler?.(new Error("offline"), { itemId: "onion", purchased: true });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/One item did not save/i);
    });
    expect(screen.getByRole("checkbox", { name: /onion/ })).not.toBeChecked();
  });

  it("keeps one item's failure warning when another tick succeeds", async () => {
    const user = renderList([
      item({ id: "milk", name: "milk", category: "dairy" }),
      item({ id: "bread", name: "bread", category: "bakery" }),
    ]);

    await user.click(screen.getByRole("checkbox", { name: /milk/ }));
    onErrorHandler?.(new Error("offline"), { itemId: "milk", purchased: true });

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());

    // bread saves fine; milk is still unsaved and must still say so.
    await user.click(screen.getByRole("checkbox", { name: /bread/ }));
    onSuccessHandler?.(undefined, { itemId: "bread", purchased: true });

    expect(screen.getByRole("alert")).toHaveTextContent(/One item did not save/i);
    expect(screen.getByRole("checkbox", { name: /milk/ })).not.toBeChecked();
  });

  it("paints the tick in the color that sits on primary, not a fixed white", async () => {
    // Load-bearing: after the tap the item is bought, and a hide-bought preference left in
    // storage by another test would unmount the row before the assertions run.
    window.localStorage.clear();

    const user = renderList([item({ id: "onion", name: "onion" })]);
    const box = screen.getByRole("checkbox", { name: /onion/ });
    const tick = box.parentElement?.querySelector("svg");

    // The glyph inherits its color rather than carrying one, so it flips with the theme —
    // white was 2.47:1 on dark mode's pale-teal `primary`.
    expect(tick).toBeInTheDocument();
    expect(tick).toHaveClass("text-primary-foreground");
    expect(tick?.getAttribute("stroke")).toBe("currentColor");

    // Hidden until the box is ticked, and shown by the box's own checked state.
    expect(tick).toHaveClass("opacity-0", "peer-checked:opacity-100");
    expect(box).toHaveClass("peer");

    // `peer-checked:` compiles to a `~` sibling selector, so the classes above only do anything
    // while the glyph is a *later* sibling of the input under the same parent. jsdom applies no
    // CSS, so the order is what has to be asserted.
    const siblings = Array.from(box.parentElement?.children ?? []);
    expect(siblings.indexOf(box)).toBeGreaterThanOrEqual(0);
    expect(siblings.indexOf(tick as Element)).toBeGreaterThan(siblings.indexOf(box));

    await user.click(box);

    expect(screen.getByRole("checkbox", { name: /onion/ })).toBeChecked();
  });

  it("gives every checkbox a focus ring, since they all suppress the browser's outline", async () => {
    window.localStorage.clear();

    const user = renderList([
      item({ id: "onion", name: "onion" }),
      item({ id: "milk", name: "milk", purchased: true }),
    ]);

    // Reveal the bought list too, so all three call sites are on screen at once.
    await user.click(screen.getByRole("checkbox", { name: /purchased/ }));
    await user.click(screen.getByRole("button", { name: /Show the 1 purchased/ }));

    const boxes = screen.getAllByRole("checkbox");

    expect(boxes).toHaveLength(3);

    for (const box of boxes) {
      // Suppressing the user-agent outline without putting something back leaves a keyboard
      // shopper with no idea which box focus is on.
      expect(box).toHaveClass("focus-visible:outline-none");
      expect(box).toHaveClass("focus-visible:ring-ring", "focus-visible:ring-3");
    }

    // The ring lives on the input, so a label must not draw a second one around the whole row.
    for (const label of Array.from(document.querySelectorAll("label"))) {
      expect(label.className).not.toContain("has-[:focus-visible]:ring");
    }
  });

  it("renders quantities as fractions, the way a recipe reads", () => {
    renderList([
      item({ id: "salt", name: "salt", quantity: 0.5, unit: "tsp", category: "pantry" }),
      item({ id: "flour", name: "flour", quantity: 2.25, unit: "cup", category: "pantry" }),
    ]);

    expect(screen.getByText("½ tsp")).toBeInTheDocument();
    expect(screen.getByText("2¼ cup")).toBeInTheDocument();
  });

  it("says why an item is on the list", () => {
    renderList([item({ id: "onion", name: "onion", feedsRecipes: ["fajitas", "sloppy-joes"] })]);

    expect(screen.getByText("fajitas, sloppy-joes")).toBeInTheDocument();
  });

  it("flags going over budget", () => {
    renderList([item({ id: "beef", name: "beef", estCost: 200 })], 120);

    expect(screen.getByText("of $120.00")).toHaveClass("text-destructive");
  });

  it("explains itself when the week on screen is not planned", () => {
    renderList([], null, { planned: false });

    expect(screen.getByText(/not planned yet/i)).toBeInTheDocument();
    expect(screen.getByText("Philippians 4:19 · CSB")).toBeInTheDocument();
  });

  it("takes an item for a week that is not planned", async () => {
    addItemFn.mockResolvedValue(row({ id: "paprika", name: "paprika", category: "pantry" }));
    const user = renderList([], null, { planId: "2026-W44", planned: false });

    await user.click(screen.getByRole("button", { name: "+ Add item" }));
    await user.type(screen.getByLabelText("Item"), "paprika{Enter}");

    expect(await screen.findByRole("checkbox", { name: /paprika/ })).toBeInTheDocument();
    expect(screen.queryByText(/not planned yet/i)).toBeNull();
    expect(addItemFn.mock.calls[0]?.[0]).toMatchObject({ planId: "2026-W44" });
  });
});

describe("the verse at the foot of a finished list", () => {
  beforeEach(() => window.localStorage.clear());

  const verse = () => screen.queryByText("Genesis 22:14 · CSB");

  it("stays off the list while there is still shopping to do", () => {
    renderList([
      item({ id: "onion", name: "onion" }),
      item({ id: "beef", name: "beef", category: "meat", purchased: true }),
    ]);

    expect(verse()).toBeNull();
  });

  it("appears once the last item is ticked", async () => {
    mutate.mockResolvedValue(undefined);
    const user = renderList([
      item({ id: "onion", name: "onion" }),
      item({ id: "beef", name: "beef", category: "meat", purchased: true }),
    ]);

    await user.click(screen.getByRole("checkbox", { name: /onion/ }));

    expect(verse()).toBeInTheDocument();
  });

  it("does not count what the household already has as shopping left", () => {
    renderList([
      item({ id: "beef", name: "beef", category: "meat", purchased: true }),
      item({ id: "salt", name: "salt", category: "pantry", haveAlready: true }),
    ]);

    expect(verse()).toBeInTheDocument();
  });

  it("waits for every store, not just the one on screen", async () => {
    const user = renderList(
      [
        item({ id: "onion", name: "onion", storeId: "aldi", purchased: true }),
        item({ id: "milk", name: "milk", category: "dairy", storeId: "braums" }),
      ],
      120,
      {},
      [
        { id: "aldi", name: "Aldi" },
        { id: "braums", name: "Braum's" },
      ],
    );

    await user.selectOptions(screen.getByRole("combobox", { name: "Show items from" }), "aldi");

    expect(screen.getByText(/0 left of 1 at Aldi/)).toBeInTheDocument();
    expect(verse()).toBeNull();
  });

  it("is not shown for a planned week with nothing on its list", () => {
    renderList([]);

    expect(verse()).toBeNull();
  });
});

describe("week navigation", () => {
  it("steps to the weeks either side of the list", () => {
    renderList([], 120, { planId: "2026-W39" });

    expect(screen.getByRole("link", { name: /next week/i })).toHaveAttribute(
      "href",
      "/shop?week=2026-W40",
    );
    expect(screen.getByRole("link", { name: /previous week/i })).toHaveAttribute(
      "href",
      "/shop?week=2026-W38",
    );
  });

  // Without this the reader who steps onto an unplanned week has no way back but the URL bar.
  it("keeps the navigation on a week that has no plan", () => {
    renderList([], null, { planId: "2026-W44", atDefault: false, planned: false });

    expect(screen.getByText(/not planned yet/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /previous week/i })).toHaveAttribute(
      "href",
      "/shop?week=2026-W43",
    );
    expect(screen.getByRole("link", { name: /this week/i })).toHaveAttribute("href", "/shop");
  });

  // A planned week whose list is empty is a different state from an unplanned one.
  it("tells an empty list apart from an unplanned week", () => {
    renderList([], 120, { planId: "2026-W39" });

    expect(screen.queryByText(/not planned yet/i)).toBeNull();
  });
});

describe("switching weeks", () => {
  function renderWeek(planId: string, items: ShopItem[]) {
    return render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
      >
        <ShoppingList
          planId={planId}
          atDefault={false}
          planned
          budgetTarget={120}
          initialItems={items}
          stores={[]}
        />
      </QueryClientProvider>,
    );
  }

  /**
   * A soft navigation between two weeks re-renders the same `List` instance, so state seeded from
   * props at mount goes stale.
   */
  it("replaces the items when the week changes", () => {
    const { rerender } = renderWeek("2026-W39", [item({ id: "a", name: "Tuna" })]);

    expect(screen.getByText("Tuna")).toBeInTheDocument();

    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
      >
        <ShoppingList
          planId="2026-W40"
          atDefault={false}
          planned
          budgetTarget={120}
          initialItems={[item({ id: "b", name: "Bacon" })]}
          stores={[]}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText("Bacon")).toBeInTheDocument();
    expect(screen.queryByText("Tuna")).toBeNull();
  });
});

describe("adding something the plan did not call for", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  async function openForm(items: ShopItem[]) {
    const user = renderList(items);

    await user.click(screen.getByRole("button", { name: "+ Add item" }));

    return user;
  }

  it("puts the item in the aisle the shopper chose, and counts it", async () => {
    addItemFn.mockResolvedValue(row({ id: "dish-soap", name: "dish soap", category: "other" }));

    const user = await openForm([item({ id: "onion", name: "onion" })]);

    await user.type(screen.getByLabelText("Item"), "dish soap");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("dish soap")).toBeInTheDocument();
    // react-query hands the mutation function a context object after the variables.
    expect(addItemFn).toHaveBeenCalledWith(
      {
        planId: "2026-W36",
        itemName: "dish soap",
        quantity: null,
        category: "other",
        storeId: null,
      },
      expect.anything(),
    );
    expect(screen.getByText(/2 left of 2/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Other" })).toBeInTheDocument();
  });

  it("sends the typed quantity and the chosen aisle", async () => {
    addItemFn.mockResolvedValue(row({ id: "banana", name: "banana", category: "produce" }));

    const user = await openForm([]);

    await user.type(screen.getByLabelText("Item"), "banana");
    await user.type(screen.getByLabelText("Qty"), "6");
    await user.selectOptions(screen.getByLabelText("Aisle"), "produce");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(addItemFn).toHaveBeenCalledWith(
        {
          planId: "2026-W36",
          itemName: "banana",
          quantity: 6,
          category: "produce",
          storeId: null,
        },
        expect.anything(),
      ),
    );
  });

  it("refuses a name already on the list and says how much is there", async () => {
    const user = await openForm([
      item({ id: "butter_lb", name: "butter", quantity: 2, unit: "lb", category: "dairy" }),
    ]);

    await user.type(screen.getByLabelText("Item"), "Butter");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Already on your list: 2 lb");
    expect(addItemFn).not.toHaveBeenCalled();
  });

  it("buys more of a plan item on its own manual row, which a rebuild keeps", async () => {
    addItemFn.mockResolvedValue(
      row({
        id: "butter-extra_lb",
        name: "butter, extra",
        quantity: "1",
        unit: "lb",
        category: "dairy",
      }),
    );

    const user = await openForm([
      item({
        id: "butter_lb",
        name: "butter",
        quantity: 2,
        unit: "lb",
        category: "dairy",
        estCost: 8,
      }),
    ]);

    await user.type(screen.getByLabelText("Item"), "butter");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("button", { name: "Add 1 lb" }));

    await waitFor(() =>
      expect(addItemFn).toHaveBeenCalledWith(
        {
          planId: "2026-W36",
          itemName: "butter, extra",
          quantity: 1,
          unit: "lb",
          category: "dairy",
          estCost: 4,
          storeId: null,
        },
        expect.anything(),
      ),
    );
    expect(setQuantityFn).not.toHaveBeenCalled();
    expect(await screen.findByText("butter, extra")).toBeInTheDocument();
    expect(screen.getByText("2 lb")).toBeInTheDocument();
  });

  it("adds to the extra row rather than resetting it on a second bump", async () => {
    const user = await openForm([
      item({ id: "butter_lb", name: "butter", quantity: 2, unit: "lb", category: "dairy" }),
      item({
        id: "butter-extra_lb",
        name: "butter, extra",
        quantity: 1,
        unit: "lb",
        category: "dairy",
        source: "manual",
      }),
    ]);

    await user.type(screen.getByLabelText("Item"), "butter");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("button", { name: "Add 1 lb" }));

    await waitFor(() =>
      expect(addItemFn).toHaveBeenCalledWith(
        expect.objectContaining({ itemName: "butter, extra", quantity: 2, unit: "lb" }),
        expect.anything(),
      ),
    );
  });

  it("raises a manual item in place, since a rebuild leaves it alone", async () => {
    setQuantityFn.mockResolvedValue(
      row({ id: "milk_gal", name: "milk", quantity: "2", unit: "gal", category: "dairy" }),
    );

    const user = await openForm([
      item({
        id: "milk_gal",
        name: "milk",
        quantity: 1,
        unit: "gal",
        category: "dairy",
        source: "manual",
      }),
    ]);

    await user.type(screen.getByLabelText("Item"), "milk");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.click(screen.getByRole("button", { name: "Add 1 gal" }));

    await waitFor(() =>
      expect(setQuantityFn).toHaveBeenCalledWith(
        { planId: "2026-W36", itemId: "milk_gal", quantity: 2 },
        expect.anything(),
      ),
    );
    expect(addItemFn).not.toHaveBeenCalled();
    expect(await screen.findByText("2 gal")).toBeInTheDocument();
  });

  it("says where a match is when it is not among the rows still to buy", async () => {
    const user = await openForm([
      item({ id: "butter_lb", name: "butter", quantity: 2, unit: "lb", haveAlready: true }),
    ]);

    await user.type(screen.getByLabelText("Item"), "butter");
    await user.click(screen.getByRole("button", { name: "Add" }));

    // Raising its quantity would move a number the shopper cannot see, so no bump is offered.
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Already on your list: 2 lb, under Already have",
    );
    expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
  });

  it("does not read a unit as the amount when the match has no quantity", async () => {
    const user = await openForm([
      item({ id: "salt_tsp", name: "salt", quantity: null, unit: "tsp", category: "pantry" }),
    ]);

    await user.type(screen.getByLabelText("Item"), "salt");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/^Already on your list$/);
  });

  it("replaces the row when the server upserts one another phone already added", async () => {
    addItemFn.mockResolvedValue(row({ id: "onion", name: "onion", category: "produce" }));

    const user = await openForm([]);

    // The list loaded empty, so the name check passes; the household's other phone added it
    // first, and `addItem` upserts and returns the row that is already there.
    await user.type(screen.getByLabelText("Item"), "onion");
    await user.selectOptions(screen.getByLabelText("Aisle"), "produce");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Item"), "onion");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getAllByText("onion")).toHaveLength(1);
  });

  it("marks the bin rather than telling the shopper to tap a row that does not delete", async () => {
    deleteItemFn.mockRejectedValueOnce(new Error("offline"));

    const user = renderList([item({ id: "dish-soap", name: "dish soap", source: "manual" })]);

    await user.click(screen.getByRole("button", { name: "Delete dish soap" }));

    expect(
      await screen.findByRole("button", { name: "Delete dish soap — not deleted, try again" }),
    ).toBeInTheDocument();
    // The tick's banner is for ticks: tapping the row toggles purchased, it does not retry.
    expect(screen.queryByText(/did not save/i)).toBeNull();

    deleteItemFn.mockResolvedValue(undefined);

    await user.click(screen.getByRole("button", { name: /^Delete dish soap/ }));

    await waitFor(() => expect(screen.queryByText("dish soap")).toBeNull());
  });

  it("offers no bump for something bought by feel", async () => {
    const user = await openForm([
      item({ id: "salt", name: "salt", quantity: null, unit: null, category: "pantry" }),
    ]);

    await user.type(screen.getByLabelText("Item"), "salt");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Already on your list");
    expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
  });

  it("deletes a manual item, and offers no bin for one the plan called for", async () => {
    deleteItemFn.mockResolvedValue(undefined);

    const user = renderList([
      item({ id: "onion", name: "onion", feedsRecipes: ["chili"] }),
      item({ id: "dish-soap", name: "dish soap", category: "other", source: "manual" }),
    ]);

    expect(screen.queryByRole("button", { name: "Delete onion" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Delete dish soap" }));

    await waitFor(() => expect(screen.queryByText("dish soap")).toBeNull());
    expect(deleteItemFn).toHaveBeenCalledWith(
      { planId: "2026-W36", itemId: "dish-soap" },
      expect.anything(),
    );
  });
});

describe("filtering the list by store", () => {
  beforeEach(() => window.localStorage.clear());

  const stores: ShopStore[] = [
    { id: "aldi", name: "Aldi" },
    { id: "braums", name: "Braum's" },
    { id: "walmart", name: "Walmart" },
  ];

  const routed = [
    item({ id: "milk_gal", name: "milk", category: "dairy", storeId: "braums", estCost: 4 }),
    item({ id: "onion", name: "onion", storeId: "aldi", estCost: 1 }),
    item({ id: "cheese", name: "cheese", category: "dairy", storeId: "aldi", estCost: 3 }),
    item({ id: "foil", name: "foil", category: "other", storeId: null, estCost: 2 }),
  ];

  const picker = () => screen.getByRole("combobox", { name: "Show items from" });

  it("reads aisle by aisle as one list until a store is picked", () => {
    renderList(routed, 120, {}, stores);

    expect(picker()).toHaveValue("");
    expect(screen.getAllByRole("heading", { level: 2 }).map((node) => node.textContent)).toEqual([
      "Produce",
      "Dairy",
      "Other",
    ]);
    expect(screen.getByText(/4 left of 4/)).toBeInTheDocument();
  });

  it("offers only the stores with something on the list", () => {
    renderList(routed, 120, {}, stores);

    expect(
      within(picker())
        .getAllByRole("option")
        .map((node) => node.textContent),
    ).toEqual(["All stores", "Aldi", "Braum's"]);
  });

  it("narrows the rows and the count to the store picked, leaving the total whole", async () => {
    const user = renderList(routed, 120, {}, stores);

    await user.selectOptions(picker(), "aldi");

    expect(screen.getByText("onion")).toBeInTheDocument();
    expect(screen.getByText("cheese")).toBeInTheDocument();
    expect(screen.queryByText("milk")).not.toBeInTheDocument();
    expect(screen.getByText(/3 left of 3 at Aldi/)).toBeInTheDocument();
    expect(screen.getByLabelText("Still to buy: $10.00")).toBeInTheDocument();
  });

  // Hidden behind a store, it would be walked past by a shopper who narrowed the list in that shop.
  it("shows an item with no store, or a deleted one, under every store", async () => {
    const user = renderList(
      [...routed, item({ id: "eggs", name: "eggs", category: "dairy", storeId: "costco" })],
      120,
      {},
      stores,
    );

    await user.selectOptions(picker(), "braums");

    expect(screen.getByText("foil")).toBeInTheDocument();
    expect(screen.getByText("eggs")).toBeInTheDocument();
    expect(screen.queryByText("onion")).not.toBeInTheDocument();
  });

  it("says where a hand-added item went when it is not the store on screen", async () => {
    // What an `only` rule does to milk added while the list is narrowed to Aldi.
    addItemFn.mockResolvedValue(
      row({ id: "buttermilk", name: "buttermilk", category: "dairy", storeId: "braums" }),
    );

    const user = renderList(routed, 120, {}, stores);

    await user.selectOptions(picker(), "aldi");
    await user.click(screen.getByRole("button", { name: "+ Add item" }));
    await user.type(screen.getByLabelText("Item"), "buttermilk");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "buttermilk is on the list for Braum's.",
    );
    expect(screen.queryByText("buttermilk", { selector: "span" })).not.toBeInTheDocument();
  });

  it("remembers the store picked, through a reload", async () => {
    const user = renderList(routed, 120, {}, stores);

    await user.selectOptions(picker(), "braums");
    cleanup();
    renderList(routed, 120, {}, stores);

    expect(picker()).toHaveValue("braums");
    expect(screen.queryByText("onion")).not.toBeInTheDocument();
  });

  it("shows All when the remembered store has nothing on this list", () => {
    window.localStorage.setItem("provender.shop.store", "walmart");

    renderList(routed, 120, {}, stores);

    expect(picker()).toHaveValue("");
    expect(window.localStorage.getItem("provender.shop.store")).toBe("walmart");
  });

  it("offers no filter to a household without stores", () => {
    renderList([item({ id: "onion", name: "onion" })]);

    expect(screen.queryByRole("combobox", { name: "Show items from" })).not.toBeInTheDocument();
  });

  it("adds an item to the store the list is narrowed to", async () => {
    addItemFn.mockResolvedValue(
      row({ id: "buns", name: "buns", category: "bakery", storeId: "braums" }),
    );

    const user = renderList(routed, 120, {}, stores);

    await user.selectOptions(screen.getByRole("combobox", { name: "Show items from" }), "braums");
    await user.click(screen.getByRole("button", { name: "+ Add item" }));

    expect(screen.getByLabelText("Store")).toHaveValue("braums");

    await user.type(screen.getByLabelText("Item"), "buns");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("buns")).toBeInTheDocument();
    expect(addItemFn).toHaveBeenCalledWith(
      expect.objectContaining({ itemName: "buns", storeId: "braums" }),
      expect.anything(),
    );
  });

  it("offers no store choice when adding to a household without stores", async () => {
    const user = renderList([item({ id: "onion", name: "onion" })]);

    await user.click(screen.getByRole("button", { name: "+ Add item" }));

    expect(screen.queryByLabelText("Store")).not.toBeInTheDocument();
  });
});

describe("picking from what the household already has", () => {
  const salt = { id: "salt", name: "salt", category: "pantry", estCost: 2 };
  const cumin = { id: "cumin", name: "cumin", category: "pantry", estCost: 3 };
  const flour = { id: "flour", name: "flour", category: "pantry", estCost: 4 };
  const owned = [salt, cumin, flour].map((fields) => item({ ...fields, haveAlready: true }));

  beforeEach(() => {
    window.localStorage.clear();
    needItemFn.mockReset();
  });
  afterEach(() => window.localStorage.clear());

  const openSheet = (user: ReturnType<typeof renderList>) =>
    user.click(screen.getByRole("button", { name: /Already have/ }));

  it("keeps them out of the way until asked", () => {
    renderList(owned);

    expect(screen.getByRole("button", { name: "Already have (3)" })).toBeInTheDocument();
    expect(screen.queryByText("salt")).toBeNull();
  });

  it("moves every picked item onto the list in one go, and counts its cost", async () => {
    needItemFn.mockImplementation(async ({ itemId }: { itemId: string }) =>
      row({ ...(itemId === "salt" ? salt : cumin), estCost: itemId === "salt" ? "2.00" : "3.00" }),
    );
    const user = renderList(owned);

    await openSheet(user);
    await user.click(screen.getByRole("checkbox", { name: /salt/ }));
    await user.click(screen.getByRole("checkbox", { name: /cumin/ }));
    expect(needItemFn).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Add 2 to the list" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Already have (1)" })).toBeInTheDocument();
    expect(screen.getByText(/2 left of 2/)).toBeInTheDocument();
    expect(screen.getByLabelText("Still to buy: $5.00")).toBeInTheDocument();
    expect(needItemFn.mock.calls.map(([variables]) => variables)).toEqual([
      { planId: "2026-W36", itemId: "salt" },
      { planId: "2026-W36", itemId: "cumin" },
    ]);
  });

  it("stays open with an item that did not save still picked, and says so", async () => {
    needItemFn.mockImplementation(async ({ itemId }: { itemId: string }) => {
      if (itemId === "salt") {
        throw new Error("offline");
      }

      return row(cumin);
    });
    const user = renderList(owned);

    await openSheet(user);
    await user.click(screen.getByRole("checkbox", { name: /salt/ }));
    await user.click(screen.getByRole("checkbox", { name: /cumin/ }));
    await user.click(screen.getByRole("button", { name: "Add 2 to the list" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/did not save/);
    expect(screen.getByText("Already have (2)")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /salt/ })).toBeChecked();
    expect(await screen.findByRole("button", { name: "Add 1 to the list" })).toBeEnabled();
  });

  it("takes no more ticks mid-save, and reopens if the save fails after it was closed", async () => {
    const { promise, reject } = Promise.withResolvers();

    needItemFn.mockReturnValue(promise);
    const user = renderList(owned);

    await openSheet(user);
    await user.click(screen.getByRole("checkbox", { name: /salt/ }));
    await user.click(screen.getByRole("button", { name: "Add 1 to the list" }));
    expect(screen.getByRole("checkbox", { name: /cumin/ })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    reject(new Error("offline"));

    expect(await screen.findByRole("alert")).toHaveTextContent(/did not save/);
    expect(screen.getByRole("checkbox", { name: /salt/ })).toBeChecked();
  });

  it("names the store of each item that lands outside the store on screen", async () => {
    needItemFn.mockImplementation(async ({ itemId }: { itemId: string }) =>
      row({ ...(itemId === "salt" ? salt : cumin), estCost: null, storeId: "braums" }),
    );
    const user = renderList(
      [
        item({ id: "onion", name: "onion", storeId: "aldi" }),
        ...owned.map((entry) => ({ ...entry, storeId: "braums" })),
      ],
      120,
      {},
      [
        { id: "aldi", name: "Aldi" },
        { id: "braums", name: "Braum's" },
      ],
    );

    await user.selectOptions(screen.getByRole("combobox", { name: "Show items from" }), "aldi");
    await openSheet(user);
    await user.click(screen.getByRole("checkbox", { name: /salt/ }));
    await user.click(screen.getByRole("checkbox", { name: /cumin/ }));
    await user.click(screen.getByRole("button", { name: "Add 2 to the list" }));

    expect(await screen.findByText("salt is on the list for Braum's.")).toBeInTheDocument();
    expect(screen.getByText("cumin is on the list for Braum's.")).toBeInTheDocument();
  });
});
