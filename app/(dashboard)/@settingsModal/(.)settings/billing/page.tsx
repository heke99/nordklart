import BillingSettingsPage from '@/app/(dashboard)/settings/billing/page'
import { SettingsModal } from '@/components/settings/SettingsModal'

// Keep the full billing page and its checkout return parameters inside the dialog.
export default function BillingModal({
  searchParams,
}: {
  searchParams: Parameters<typeof BillingSettingsPage>[0]['searchParams']
}) {
  return <SettingsModal><BillingSettingsPage searchParams={searchParams} /></SettingsModal>
}
