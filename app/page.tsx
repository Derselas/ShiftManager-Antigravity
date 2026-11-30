import { getMonthBundle } from "@/lib/db";
import { ShiftManagerClient } from "./components/ShiftManagerClient";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const now = new Date();
  const initialBundle = getMonthBundle(now.getFullYear(), now.getMonth());
  return <ShiftManagerClient initialBundle={initialBundle} />;
}
