import type { CSSProperties } from 'react'

type SegmentedOption<T extends string> = {
    value: T
    label: string
    hint?: string
}

type SegmentedControlProps<T extends string> = {
    options: SegmentedOption<T>[]
    value: T
    onChange: (value: T) => void
    columns?: number
    label: string
}

export function SegmentedControl<T extends string>({ options, value, onChange, columns = options.length, label }: SegmentedControlProps<T>) {
    return (
        <div role="group" aria-label={label}
            className="grid grid-cols-[repeat(var(--segments-compact),minmax(0,1fr))] gap-1 rounded-lg bg-muted p-1 sm:grid-cols-[repeat(var(--segments),minmax(0,1fr))]"
            style={{ '--segments': columns, '--segments-compact': columns === 4 ? 2 : columns } as CSSProperties}>
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    title={option.hint}
                    aria-pressed={option.value === value}
                    className="min-h-8 rounded-md border border-transparent px-1 py-1 text-xs leading-4 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-border aria-pressed:bg-card aria-pressed:font-medium aria-pressed:text-foreground sm:text-sm"
                    onClick={() => onChange(option.value)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    )
}
