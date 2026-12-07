export function Logo() {
    return (
        <div className="flex items-center gap-3">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="size-9 shrink-0 rounded-md" />
            <div className="flex flex-col gap-1">
                <div className="text-lg leading-none font-semibold tracking-tight">Магистраль</div>
                <div className="text-xs leading-none text-muted-foreground">анализ логистической сети</div>
            </div>
        </div>
    )
}
