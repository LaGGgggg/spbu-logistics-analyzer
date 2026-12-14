import { Export } from '@/components/export/Export'
import { Logo } from './Logo'
import type { AuthUser } from '@/api/auth'
import { UserMenu } from './UserMenu'
import { Map } from 'lucide-react'

type HeaderProps = {
    graphId?: string;
    regionName?: string;
    user: AuthUser | null;
    onLogin: () => void;
    onLogout: () => void;
};

export function Header({ graphId, regionName, user, onLogin, onLogout }: HeaderProps) {
    return (
        <div className="relative flex w-full min-w-0 items-center gap-3 sm:gap-5">
            <Logo compact />
            <h1
                className="workspace-context hidden min-w-0 max-w-[42vw] items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium md:flex"
                title={regionName}
            >
                <Map size={14} className="hidden shrink-0 sm:block" aria-hidden="true" />
                <span className="truncate">{regionName ?? 'Карта сети'}</span>
            </h1>
            <div className="ml-auto flex items-center justify-end gap-1.5 sm:gap-2">
                <Export graphId={graphId} />
                <UserMenu user={user} onLogin={onLogin} onLogout={onLogout} />
            </div>
        </div>
    )
}
