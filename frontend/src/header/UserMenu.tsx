import { LogOut, User } from 'lucide-react'
import type { AuthUser } from '@/api/auth'
import { Button } from '@/components/ui/button'

type UserMenuProps = {
    user: AuthUser | null
    onLogin: () => void
    onLogout: () => void
}

function initials(email: string) {
    const name = email.split('@')[0]
    const parts = name.split(/[._-]+/).filter(Boolean)
    const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)
    return letters.toUpperCase()
}

export function UserMenu({ user, onLogin, onLogout }: UserMenuProps) {
    if (!user) {
        return (
            <Button className="workspace-header-action workspace-account-action h-8" variant="outline" onClick={onLogin}>
                <User />
                Войти
            </Button>
        )
    }

    return (
        <div className="animate-in fade-in duration-200 flex items-center gap-1.5 sm:gap-2">
            <span
                className="workspace-account flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium"
                aria-hidden
            >
                {initials(user.email)}
            </span>
            <span className="hidden max-w-40 truncate text-xs lg:inline" title={user.email}>
                {user.email}
            </span>
            <Button variant="outline" size="icon" className="workspace-header-action workspace-account-action size-8" aria-label="Выйти" title="Выйти" onClick={onLogout}>
                <LogOut />
            </Button>
        </div>
    )
}
