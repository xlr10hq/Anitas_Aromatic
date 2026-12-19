import type { Metadata } from "next";

import { FieldSalesDemoScreen } from "@/components/rupyz-demo/field-sales-demo-screen";

export const metadata: Metadata = {
  title: "Field Sales & Distribution",
};

export default function FieldSalesPage() {
  return <FieldSalesDemoScreen />;
}
