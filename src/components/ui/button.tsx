/** Provides the shared button component, visual variants and size options. */
import type { ButtonHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

type ButtonVariant = 'default' | 'outline' | 'ghost' | 'secondary'
type ButtonSize = 'default' | 'sm' | 'icon'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

const variants: Record<ButtonVariant, string> = {
  default: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-[0.97]',
  outline: 'border border-border/80 bg-card/60 shadow-sm hover:border-primary/50 hover:bg-muted/60 active:scale-[0.97]',
  ghost: 'hover:bg-muted/60 active:bg-muted active:scale-[0.96]',
  secondary: 'bg-muted/80 text-foreground shadow-sm hover:bg-muted active:scale-[0.97]',
}

const sizes: Record<ButtonSize, string> = {
  default: 'h-11 px-4 py-2',
  sm: 'h-9 rounded-xl px-3',
  icon: 'h-10 w-10',
}

export function Button({ className, variant = 'default', size = 'default', type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center rounded-[14px] text-sm font-semibold transition-[background-color,border-color,box-shadow,transform] duration-150 disabled:pointer-events-none disabled:opacity-45',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  )
}
