import type { Metadata } from "next";
import { requireLogin } from "@/lib/auth";
import { getCity } from "@/lib/city";
import { CityBuilder } from "./CityBuilder";

export const metadata: Metadata = { title: "City" };

export default async function CityPage() {
  await requireLogin();
  return <CityBuilder initial={await getCity()} />;
}
