import { requireLogin } from "@/lib/auth";
import { getHistory } from "@/lib/history";
import { getState } from "@/lib/live";
import { Dashboard } from "./Dashboard";

export default async function Home() {
  await requireLogin();
  const [state, history] = await Promise.all([getState(), getHistory()]);
  return <Dashboard initialState={state} initialHistory={history} />;
}
