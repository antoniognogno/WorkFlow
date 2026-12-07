/** Provides a consistently styled shared text and form input component. */
import type { InputHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Input({ className, type = 'text', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type={type}
      className={cn(
        'flex h-11 w-full rounded-[13px] border border-border/80 bg-surface-raised/55 px-3.5 py-2 text-sm outline-none transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-muted-foreground hover:border-primary/45 focus:border-primary/70 focus:bg-background focus:ring-0',
        className,
      )}
      {...props}
    />
  )
}
