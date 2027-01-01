import { describe, expect, it } from "vitest";
import { learnHistory, merchantKey, merchantName, suggestCategory } from "@/lib/categorize";
import { ExpenseEntry, ExpenseRule } from "@/types";

const exp = (description: string, category: ExpenseEntry["category"], subCategory: string, month = 1, rawDescription?: string): ExpenseEntry =>
  ({ id: description + month, year: 2026, month, category, subCategory, description, amountUSD: 10, rawDescription });

const none = { rules: [], history: learnHistory([]) };

describe("merchantKey", () => {
  it.each([
    ["COSTCO WHSE #0123 SEATTLE WA", "COSTCO WHSE"],
    ["SQ *BLUE BOTTLE COFFEE 1234", "BLUE BOTTLE COFFEE"],
    ["UBER *EATS", "UBER EATS"],
    ["TST* DIN TAI FUNG - BELLEV", "DIN TAI FUNG"],
    ["Netflix.com", "NETFLIX.COM"],
    ["AMAZON MKTPL*AB12C3", "AMAZON MKTPL"],
    ["Costco", "COSTCO"],
  ])("%s → %s", (raw, key) => expect(merchantKey(raw)).toBe(key));

  it("drops a trailing state code", () => {
    expect(merchantKey("TRADER JOE S WA")).toBe("TRADER JOE S");
  });

  it("gives a readable name", () => {
    expect(merchantName("SQ *BLUE BOTTLE COFFEE 1234")).toBe("Blue Bottle Coffee");
  });
});

describe("suggestCategory", () => {
  it("uses built-in keywords for common merchants", () => {
    expect(suggestCategory("COSTCO WHSE #0123", none)).toMatchObject({ category: "Food", subCategory: "Grocery", source: "keyword" });
    expect(suggestCategory("UBER *EATS PENDING", none)).toMatchObject({ category: "Food", subCategory: "Dining Out" });
    expect(suggestCategory("UBER *TRIP", none)).toMatchObject({ category: "Travel", subCategory: "Rides (Lyft / Uber)" });
    expect(suggestCategory("NETFLIX.COM", none)).toMatchObject({ category: "Subscriptions", subCategory: "Streaming" });
    expect(suggestCategory("SHELL OIL 57444", none)).toMatchObject({ category: "Transport", subCategory: "Gas" });
  });

  it("falls back to the bank's category, then Other", () => {
    expect(suggestCategory("ZZQ LLC", none, "Food & Drink")).toMatchObject({ category: "Food", subCategory: "Dining Out", source: "bank" });
    expect(suggestCategory("ZZQ LLC", none)).toMatchObject({ category: "Other", source: "none" });
  });

  it("learns from how you categorized the same merchant before", () => {
    const history = learnHistory([
      exp("Costco", "Shopping", "Household", 1),
      exp("Costco", "Shopping", "Household", 2),
      exp("Costco", "Food", "Grocery", 3),
    ]);
    // Majority wins over the keyword ("Costco → Grocery")
    expect(suggestCategory("COSTCO WHSE #0123", { rules: [], history })).toMatchObject({ category: "Shopping", subCategory: "Household", source: "history" });
  });

  it("learns from the statement text of imported entries", () => {
    const history = learnHistory([exp("My gym", "Healthcare", "Gym / Fitness", 1, "ZZQ LLC 5551234")]);
    expect(suggestCategory("ZZQ LLC 5559999", { rules: [], history })).toMatchObject({ category: "Healthcare", subCategory: "Gym / Fitness" });
  });

  it("matches a shorter or longer form of a known merchant", () => {
    const history = learnHistory([exp("Zzq", "Entertainment", "Games", 1, "ZZQ HOLDINGS LLC")]);
    expect(suggestCategory("zzq holdings", { rules: [], history })).toMatchObject({ category: "Entertainment", source: "history" });
  });

  it("drops Chase's PENDING marker", () => {
    expect(merchantKey("UBER *EATS PENDING")).toBe("UBER EATS");
  });

  it("breaks ties toward the most recent choice", () => {
    const history = learnHistory([exp("Target", "Shopping", "Household", 1), exp("Target", "Food", "Grocery", 5)]);
    expect(suggestCategory("Target", { rules: [], history }).category).toBe("Food");
  });

  it("ignores uncategorized history", () => {
    const history = learnHistory([exp("Costco", "Other", "Other")]);
    expect(suggestCategory("Costco", { rules: [], history }).source).toBe("keyword");
  });

  it("rules beat history, and the most specific rule wins", () => {
    const rules: ExpenseRule[] = [
      { id: "1", match: "amazon", category: "Shopping", subCategory: "Household" },
      { id: "2", match: "amazon prime", category: "Subscriptions", subCategory: "Membership" },
    ];
    const history = learnHistory([exp("AMAZON PRIME", "Shopping", "Electronics")]);
    expect(suggestCategory("Amazon Prime*AB12", { rules, history })).toMatchObject({ category: "Subscriptions", subCategory: "Membership", source: "rule" });
    expect(suggestCategory("AMAZON MKTPL*AB12", { rules, history })).toMatchObject({ category: "Shopping", source: "rule" });
  });

  it("replaces an invalid rule subcategory with Other", () => {
    const rules: ExpenseRule[] = [{ id: "1", match: "acme", category: "Food", subCategory: "Nope" }];
    expect(suggestCategory("ACME", { rules, history: learnHistory([]) }).subCategory).toBe("Other");
  });
});
