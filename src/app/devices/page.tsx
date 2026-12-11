import type { Metadata } from "next";
import { requireLogin } from "@/lib/auth";
import { DevicesClient } from "./DevicesClient";

export const metadata: Metadata = { title: "Devices" };

export default async function DevicesPage() {
  await requireLogin();
  return <DevicesClient />;
}
