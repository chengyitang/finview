// Expense auto-categorization. Runs entirely in the browser — nothing is sent anywhere.
//
// Order of precedence for a piece of statement text (e.g. "COSTCO WHSE #0123 SEATTLE WA"):
//   1. the user's rules ("text contains X → category")
//   2. how the user categorized the same merchant before (learned from saved expenses)
//   3. built-in keywords for common merchants
//   4. the bank's own category (Chase CSVs include one)
//   5. nothing matched → "Other", flagged for review

import { ExpenseCategory, ExpenseEntry, ExpenseRule } from "@/types";
import { SUBCATEGORIES } from "@/lib/expenseCategories";

export type CategorySource = "rule" | "history" | "keyword" | "bank" | "none";

export interface Suggestion {
  category: ExpenseCategory;
  subCategory: string;
  source: CategorySource;
}

// ── Merchant normalization ───────────────────────────────────────────────────

const PREFIXES = /^(SQ|TST|SP|PY|PAYPAL|IC|DD|POS|BT|FS|AplPay|APLPAY|GOOGLE|PP)\s*\*\s*/i;
const US_STATES = new Set((
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY " +
  "NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC"
).split(" "));

/**
 * A stable key for "the same merchant" across statement lines:
 * "COSTCO WHSE #0123 SEATTLE WA" → "COSTCO WHSE", "SQ *BLUE BOTTLE 1234" → "BLUE BOTTLE",
 * "UBER *EATS" → "UBER EATS". Not pretty, but consistent, which is what learning needs.
 */
export function merchantKey(text: string): string {
  let s = text.trim().replace(PREFIXES, "").toUpperCase();
  s = s.replace(/\*/g, " ").replace(/[^A-Z0-9&'.\s-]/g, " ");
  const out: string[] = [];
  for (const tok of s.split(/\s+/).filter(Boolean)) {
    if (/\d/.test(tok) || tok.startsWith("#")) break; // store numbers, dates, reference codes
    out.push(tok);
    if (out.length === 3) break;
  }
  if (out.length > 1 && out[out.length - 1] === "PENDING") out.pop();
  if (out.length > 1 && US_STATES.has(out[out.length - 1])) out.pop();
  return out.join(" ");
}

/** Readable merchant name for the description field: "COSTCO WHSE" → "Costco Whse". */
export function merchantName(text: string): string {
  const key = merchantKey(text) || text.trim();
  return key.toLowerCase().replace(/(^|[\s&'-])([a-z])/g, (_, p, c) => p + c.toUpperCase());
}

// ── Learning from history ────────────────────────────────────────────────────

type Pick = { category: ExpenseCategory; subCategory: string };
export interface History {
  byKey: Map<string, Pick>;
  byFirstWord: Map<string, Pick>;
}

function majority(votes: Map<string, { pick: Pick; n: number; last: number }>): Pick | null {
  let best: { pick: Pick; n: number; last: number } | null = null;
  for (const v of votes.values()) if (!best || v.n > best.n || (v.n === best.n && v.last > best.last)) best = v;
  return best?.pick ?? null;
}

/** Most common category per merchant (ties go to the most recent). */
export function learnHistory(entries: ExpenseEntry[]): History {
  const keyVotes = new Map<string, Map<string, { pick: Pick; n: number; last: number }>>();
  const wordVotes = new Map<string, Map<string, { pick: Pick; n: number; last: number }>>();
  const vote = (m: typeof keyVotes, k: string, pick: Pick, when: number) => {
    if (!k) return;
    const inner = m.get(k) ?? new Map();
    const id = `${pick.category}/${pick.subCategory}`;
    const cur = inner.get(id) ?? { pick, n: 0, last: 0 };
    inner.set(id, { pick, n: cur.n + 1, last: Math.max(cur.last, when) });
    m.set(k, inner);
  };
  for (const e of entries) {
    if (e.category === "Other" && (!e.subCategory || e.subCategory === "Other")) continue; // not informative
    const key = merchantKey(e.rawDescription || e.description);
    const pick = { category: e.category, subCategory: e.subCategory ?? "Other" };
    const when = e.year * 12 + e.month;
    vote(keyVotes, key, pick, when);
    const first = key.split(" ")[0];
    if (first.length >= 4) vote(wordVotes, first, pick, when);
  }
  const collapse = (m: typeof keyVotes) => new Map([...m].map(([k, v]) => [k, majority(v)!]));
  return { byKey: collapse(keyVotes), byFirstWord: collapse(wordVotes) };
}

// ── Built-in knowledge ───────────────────────────────────────────────────────

const KEYWORDS: [RegExp, ExpenseCategory, string][] = [
  [/UBER\s*EATS|DOORDASH|GRUBHUB|POSTMATES|CAVIAR/, "Food", "Dining Out"],
  [/COSTCO|WHOLE\s*FOODS|WHOLEFDS|TRADER\s*JOE|SAFEWAY|KROGER|QFC|FRED[\s-]*MEYER|ALBERTSONS|H\s*MART|99\s*RANCH|UWAJIMAYA|ALDI|PUBLIX|WEGMANS|SPROUTS|INSTACART|AMAZON\s*FRESH|GROCERY|MARKET/, "Food", "Grocery"],
  [/STARBUCKS|PEET|BLUE\s*BOTTLE|DUTCH\s*BROS|COFFEE|CAFE|ESPRESSO/, "Food", "Coffee"],
  [/BOBA|TEA\s*HOUSE|TP\s*TEA|KUNG\s*FU\s*TEA|GONG\s*CHA|SHARETEA|BAR\b|BREWING|PUB\b|TAVERN/, "Food", "Drinks"],
  [/RESTAURANT|PIZZA|SUSHI|RAMEN|GRILL|KITCHEN|DINER|TACO|BURGER|MCDONALD|CHIPOTLE|SUBWAY|PANERA|CHICK-FIL-A|SHAKE\s*SHACK|IN-N-OUT|DIN\s*TAI\s*FUNG|PHO\b|BBQ|BISTRO|EATERY/, "Food", "Dining Out"],
  [/UBER|LYFT/, "Travel", "Rides (Lyft / Uber)"],
  [/SHELL|CHEVRON|ARCO|EXXON|MOBIL|76\b|TEXACO|VALERO|SUNOCO|BP\b|COSTCO\s*GAS|FUEL|GAS\s*STATION/, "Transport", "Gas"],
  [/PARKING|PARKMOBILE|SPOTHERO|PAYBYPHONE|IMPARK|DIAMOND\s*PARKING/, "Transport", "Parking"],
  [/SOUND\s*TRANSIT|ORCA|KING\s*COUNTY\s*METRO|BART|CLIPPER|MTA\b|CALTRAIN|AMTRAK|TRANSIT/, "Transport", "Public Transit"],
  [/GEICO|PROGRESSIVE|STATE\s*FARM|ALLSTATE/, "Transport", "Car Insurance"],
  [/NETFLIX|SPOTIFY|HULU|DISNEY\s*PLUS|DISNEYPLUS|HBO|MAX\.COM|YOUTUBE|PARAMOUNT|PEACOCK|APPLE\s*TV|CRUNCHYROLL/, "Subscriptions", "Streaming"],
  [/ICLOUD|GOOGLE\s*STORAGE|GOOGLE\s*ONE|DROPBOX/, "Subscriptions", "Cloud Storage"],
  [/OPENAI|CHATGPT|ANTHROPIC|CLAUDE\.AI|GITHUB|ADOBE|MICROSOFT|NOTION|1PASSWORD|JETBRAINS|CURSOR/, "Subscriptions", "Software"],
  [/NYTIMES|NY\s*TIMES|WSJ|MEDIUM|SUBSTACK|ECONOMIST/, "Subscriptions", "News / Media"],
  [/AMAZON\s*PRIME|COSTCO\s*MEMBER|PRIME\s*MEMBERSHIP/, "Subscriptions", "Membership"],
  [/UNITED\s*AIR|DELTA\s*AIR|AMERICAN\s*AIR|ALASKA\s*AIR|SOUTHWEST|JETBLUE|EVA\s*AIR|CHINA\s*AIRLINES|STARLUX|JAL\b|ANA\b|AIRLINE|AIRWAYS/, "Travel", "Flight"],
  [/MARRIOTT|HILTON|HYATT|IHG|AIRBNB|BOOKING\.COM|EXPEDIA|HOTEL|INN\b|RESORT/, "Travel", "Hotel / Lodging"],
  [/HERTZ|ENTERPRISE\s*RENT|AVIS|BUDGET\s*RENT|TURO|NATIONAL\s*CAR/, "Travel", "Car Rental"],
  [/CVS|WALGREENS|RITE\s*AID|PHARMACY/, "Healthcare", "Pharmacy"],
  [/DENTAL|DENTIST|ORTHODONT/, "Healthcare", "Dental"],
  [/OPTOMETR|EYE\s*CARE|WARBY/, "Healthcare", "Vision"],
  [/GYM|FITNESS|CLIMB|YOGA|PELOTON|CLASSPASS|24\s*HOUR/, "Healthcare", "Gym / Fitness"],
  [/SALON|BARBER|HAIR|GREAT\s*CLIPS|SUPERCUTS/, "Healthcare", "Haircut / Salon"],
  [/SEPHORA|ULTA/, "Healthcare", "Beauty / Skincare"],
  [/CLINIC|MEDICAL|HOSPITAL|PHYSICIAN|URGENT\s*CARE|ONE\s*MEDICAL|KAISER/, "Healthcare", "Doctor Visit"],
  [/COMCAST|XFINITY|PUGET\s*SOUND\s*ENERGY|PSE\b|PG&E|SEATTLE\s*CITY\s*LIGHT|WATER|ELECTRIC|T-MOBILE|VERIZON|AT&T|INTERNET|UTILITIES/, "Housing", "Utilities"],
  [/RENT\b|APARTMENT|PROPERTY\s*MGMT|LEASING/, "Housing", "Rent"],
  [/LEMONADE|RENTERS\s*INS|HOMEOWNERS/, "Housing", "Insurance"],
  [/HOME\s*DEPOT|LOWE'?S|ACE\s*HARDWARE/, "Housing", "Maintenance"],
  [/STEAM|NINTENDO|PLAYSTATION|XBOX|EPIC\s*GAMES/, "Entertainment", "Games"],
  [/AMC\b|REGAL|CINEMA|THEATER|THEATRE|FANDANGO/, "Entertainment", "Movies / Shows"],
  [/TICKETMASTER|STUBHUB|SEATGEEK|EVENTBRITE|LIVE\s*NATION/, "Entertainment", "Events / Concerts"],
  [/UDEMY|COURSERA|MASTERCLASS|EDX/, "Education", "Online Course"],
  [/BARNES|KINDLE|AUDIBLE|BOOKS?\b/, "Education", "Books / Materials"],
  [/APPLE\s*STORE|BEST\s*BUY|B&H|MICRO\s*CENTER/, "Shopping", "Electronics"],
  [/IKEA|WAYFAIR|CRATE|POTTERY\s*BARN|WEST\s*ELM/, "Shopping", "Furniture"],
  [/UNIQLO|ZARA|H&M|NORDSTROM|GAP\b|OLD\s*NAVY|NIKE|ADIDAS|LULULEMON|MACY|PATAGONIA|REI\b/, "Shopping", "Clothing"],
  [/TARGET|WALMART|AMAZON|AMZN|BED\s*BATH|DOLLAR|DAISO|MUJI/, "Shopping", "Household"],
];

/** Chase's own transaction categories → ours. */
const BANK_CATEGORIES: Record<string, [ExpenseCategory, string]> = {
  "groceries": ["Food", "Grocery"],
  "food & drink": ["Food", "Dining Out"],
  "gas": ["Transport", "Gas"],
  "automotive": ["Transport", "Other"],
  "travel": ["Travel", "Other"],
  "entertainment": ["Entertainment", "Other"],
  "shopping": ["Shopping", "Other"],
  "home": ["Shopping", "Household"],
  "bills & utilities": ["Housing", "Utilities"],
  "health & wellness": ["Healthcare", "Other"],
  "personal": ["Healthcare", "Other"],
  "education": ["Education", "Other"],
};

const valid = (category: ExpenseCategory, sub: string) =>
  SUBCATEGORIES[category].includes(sub) ? sub : "Other";

// ── Suggest ──────────────────────────────────────────────────────────────────

export interface Context {
  rules: ExpenseRule[];
  history: History;
}

export function suggestCategory(text: string, ctx: Context, bankCategory?: string): Suggestion {
  // "UBER *EATS" and "UBER  EATS" should both match "uber eats".
  const norm = (s: string) => s.toUpperCase().replace(/\*/g, " ").replace(/\s+/g, " ").trim();
  const upper = norm(text);
  if (!upper) return { category: "Other", subCategory: "Other", source: "none" };

  // 1. Rules — the longest matching rule wins, so specific rules beat broad ones.
  const rule = ctx.rules
    .filter((r) => norm(r.match) && upper.includes(norm(r.match)))
    .sort((a, b) => norm(b.match).length - norm(a.match).length)[0];
  if (rule) return { category: rule.category, subCategory: valid(rule.category, rule.subCategory ?? "Other"), source: "rule" };

  // 2. History — same merchant, then same first word (e.g. a manual "Costco" teaches "COSTCO WHSE").
  const key = merchantKey(text);
  const first = key.split(" ")[0];
  // Also matches a shorter or longer form of a known name ("zzq holdings" ↔ "ZZQ HOLDINGS LLC").
  const prefix = () => {
    if (key.length < 4) return undefined;
    for (const [k, pick] of ctx.history.byKey) if (k.startsWith(key + " ") || key.startsWith(k + " ")) return pick;
  };
  const seen = ctx.history.byKey.get(key) ?? prefix() ?? (first.length >= 4 ? ctx.history.byFirstWord.get(first) : undefined);
  if (seen) return { ...seen, source: "history" };

  // 3. Keywords
  for (const [re, category, sub] of KEYWORDS) {
    if (re.test(upper)) return { category, subCategory: valid(category, sub), source: "keyword" };
  }

  // 4. Bank category
  const bank = bankCategory ? BANK_CATEGORIES[bankCategory.trim().toLowerCase()] : undefined;
  if (bank) return { category: bank[0], subCategory: valid(bank[0], bank[1]), source: "bank" };

  return { category: "Other", subCategory: "Other", source: "none" };
}
