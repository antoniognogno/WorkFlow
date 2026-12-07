/** Renders the primary mobile navigation and communicates the active app section. */
import { BriefcaseBusiness, CalendarDays, ClipboardList, WalletCards } from 'lucide-react'

export type TabType = 'reg' | 'rep' | 'payments' | 'jobs' | 'profile'

interface BottomNavProps {
  currentTab: TabType
  onTabChange: (tab: TabType) => void
}

const tabs: Array<{ id: TabType; label: string; icon: typeof CalendarDays }> = [
  { id: 'reg', label: 'Registra', icon: CalendarDays },
  { id: 'rep', label: 'Report', icon: ClipboardList },
  { id: 'payments', label: 'Pagamenti', icon: WalletCards },
  { id: 'jobs', label: 'Lavori', icon: BriefcaseBusiness },
]

/**
 * Mobile tab navigation for the register, reports, payments and jobs pages.
 * The profile remains available from the app header.
 */
export function BottomNav({ currentTab, onTabChange }: BottomNavProps) {
  return (
    <nav className="sticky bottom-0 z-40 border-t border-border/50 bg-background/80 backdrop-blur-2xl">
      <div className="mx-auto flex max-w-md justify-around px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5">
        {tabs.map(({ id, label, icon: Icon }) => {
          const active = currentTab === id
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`relative flex min-w-14 flex-col items-center gap-0.5 rounded-2xl px-2 py-1 text-[10px] transition-all duration-150 active:scale-95 ${
                active ? 'font-semibold text-primary' : 'font-medium text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className={`h-[22px] w-[22px] transition-transform duration-150 ${active ? 'scale-105 stroke-[2.3]' : 'stroke-[1.75]'}`} />
              {label}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
