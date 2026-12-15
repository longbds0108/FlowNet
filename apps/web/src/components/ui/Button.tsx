import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { ArrowRight, ArrowUpRight } from 'lucide-react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'mint' | 'dark-outline'
type Icon = 'arrow' | 'external' | 'none'

interface CommonProps {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  icon?: Icon
  leading?: ReactNode
  children: ReactNode
  className?: string
}

type AnchorRest = Omit<ComponentPropsWithoutRef<'a'>, keyof CommonProps | 'href'>
type ButtonRest = Omit<ComponentPropsWithoutRef<'button'>, keyof CommonProps>
type LinkProps = CommonProps & AnchorRest & { href: string }
type ButtonProps = CommonProps & ButtonRest & { href?: undefined }

/** Renders an <a> when given href, otherwise a <button>. External links open in a new tab. */
export function Button({ variant = 'primary', size = 'md', icon = 'none', leading, children, className, ...rest }: LinkProps | ButtonProps) {
  const cls = ['btn', `btn--${variant}`, `btn--${size}`, className].filter(Boolean).join(' ')
  const Glyph = icon === 'external' ? ArrowUpRight : ArrowRight
  const content = (
    <>
      {leading}
      <span>{children}</span>
      {icon !== 'none' && <Glyph className="btn__icon" size={18} strokeWidth={1.9} aria-hidden="true" />}
    </>
  )

  if (typeof rest.href === 'string') {
    const anchor = rest as AnchorRest & { href: string }
    const external = /^https?:\/\//.test(anchor.href)
    return (
      <a className={cls} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...anchor}>
        {content}
      </a>
    )
  }

  const button = rest as ButtonRest
  return (
    <button className={cls} {...button} type={button.type ?? 'button'}>
      {content}
    </button>
  )
}
