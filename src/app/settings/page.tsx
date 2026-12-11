import type { Metadata } from "next";
import { requireLogin } from "@/lib/auth";
import { getBedtimeSettings } from "@/lib/bedtime";
import { SettingsForm } from "./SettingsForm";

export const metadata: Metadata = { title: "Bedtime" };

export default async function SettingsPage() {
  await requireLogin();
  return <SettingsForm initial={await getBedtimeSettings()} />;
}
