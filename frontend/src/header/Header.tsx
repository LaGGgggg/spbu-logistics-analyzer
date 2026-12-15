import { Export } from '@/components/export/Export'
import { Logo } from './Logo'
import type { AuthUser } from '@/api/auth'
import { UserMenu } from './UserMenu'

type HeaderProps = {
    graphId?: string;
    regionName?: string;
    example: boolean;
    user: AuthUser | null;
    onLogin: () => void;
    onLogout: () => void;
};

export function Header({ graphId, regionName, example, user, onLogin, onLogout }: HeaderProps) {
    return (
        <div className="relative flex w-full min-w-0 items-center gap-3 sm:gap-5">
            <Logo compact />
            {!example && (
                <h1
                    className="workspace-context hidden min-w-0 max-w-[42vw] items-center gap-2 text-xs md:flex"
                    data-context={regionName ? 'selected' : undefined}
                    title={regionName}
                >
                    <span className="truncate">{regionName ?? 'Карта сети'}</span>
                </h1>
            )}
            <div className="ml-auto flex items-center justify-end gap-1.5 sm:gap-2">
                {!example && <Export graphId={graphId} />}
                <UserMenu user={user} onLogin={onLogin} onLogout={onLogout} />
            </div>
        </div>
    )
}
