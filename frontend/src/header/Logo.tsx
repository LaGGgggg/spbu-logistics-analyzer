export function Logo({ compact = false }: { compact?: boolean }) {
    return (
        <div className={compact ? 'flex shrink-0 items-center gap-2.5' : 'flex items-center gap-3'}>
            <img
                src={`${import.meta.env.BASE_URL}favicon.svg`}
                alt=""
                className={compact ? 'size-7 shrink-0 rounded-lg' : 'size-9 shrink-0 rounded-md'}
            />
            <div className="text-sm leading-none font-semibold tracking-tight">
                <span className={compact ? undefined : 'text-lg'}>Магистраль</span>
                {!compact && <div className="mt-1 text-xs font-normal text-muted-foreground">анализ логистической сети</div>}
            </div>
        </div>
    )
}
