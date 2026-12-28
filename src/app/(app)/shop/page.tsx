import { findPlan } from "@server/services/plans";
import { listItems, shoppingWeek } from "@server/services/shopping";
import { listStores } from "@server/services/stores";

import { ShoppingList } from "@/components/shop/shopping-list";

import { askedWeek, requireHousehold } from "../request";

export const dynamic = "force-dynamic";

export const metadata = { title: "Shopping list — Provender" };

export default async function Shop({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const householdId = await requireHousehold();
  const asked = await askedWeek(searchParams);
  const { planId, plan } =
    asked === undefined
      ? await shoppingWeek(householdId)
      : { planId: asked, plan: await findPlan(householdId, asked) };
  const [items, stores] = await Promise.all([
    listItems(householdId, planId),
    listStores(householdId),
  ]);

  return (
    <ShoppingList
      planId={planId}
      atDefault={asked === undefined}
      planned={plan !== undefined}
      budgetTarget={plan?.budgetTarget ? Number(plan.budgetTarget) : null}
      initialItems={items.map((item) => ({
        id: item.id,
        name: item.name,
        quantity: item.quantity === null ? null : Number(item.quantity),
        unit: item.unit,
        category: item.category,
        estCost: item.estCost === null ? null : Number(item.estCost),
        purchased: item.purchased,
        haveAlready: item.haveAlready,
        feedsRecipes: item.feedsRecipes,
        source: item.source,
        storeId: item.storeId,
      }))}
      stores={stores.map((store) => ({ id: store.id, name: store.name }))}
    />
  );
}
