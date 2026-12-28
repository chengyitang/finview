import { notFound } from "next/navigation";
import RetirementView, { type AccountKey } from "@/components/retirement/RetirementView";

const ACCOUNTS: AccountKey[] = ["401k", "hsa", "ira"];

export function generateStaticParams() {
  return ACCOUNTS.map((account) => ({ account }));
}

export default async function RetirementAccountPage({ params }: { params: Promise<{ account: string }> }) {
  const { account } = await params;
  if (!ACCOUNTS.includes(account as AccountKey)) notFound();
  return <RetirementView initialTab={account as AccountKey} />;
}
