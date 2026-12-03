import { UsersGroupRoundedIcon } from "@solar-icons/react/linear";

import { ModulePlaceholder } from "@/components/layout/module-placeholder";
import { PageHeader } from "@/components/layout/page-header";

export default function DistributorsPage() {
  return (
    <div>
      <PageHeader
        title="Distributors & B2B"
        description="Monthly margin claims and the 30-day reorder tracker for distributor and wholesale retailer accounts."
      />
      <ModulePlaceholder
        icon={UsersGroupRoundedIcon}
        title="Claims and reorder tracking are not connected yet"
        description="Margin variance, net monthly settlements and next reorder dates arrive with the CRM server actions."
      />
    </div>
  );
}
